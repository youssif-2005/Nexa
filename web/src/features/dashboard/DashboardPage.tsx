import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { formatDate, formatHijri, type Lang } from '@/lib/format';
import { useBusiness, useCredits, useDashboard, useMe, useOccasions, usePosts } from '@/api/hooks';
import type { Occasion } from '@/api/types';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton, SkeletonCard, SkeletonList } from '@/components/ui/Skeleton';
import { RoadmapSection } from './Roadmap';
import { InsightCard, OccasionCard, PendingApprovals, QuickActions, SetupChecklist, StatsRow, SuggestionsCard } from './widgets';

function greetingKey(hour: number) {
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

/** Nearest occasion from today that fits the business type. */
function nextOccasion(list: Occasion[] | undefined, type: string | undefined) {
  if (!list) return undefined;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return list
    .filter((o) => new Date(`${o.date}T00:00:00`) >= today && (o.businessTypes === 'all' || (type && o.businessTypes.includes(type as never))))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}

function DashboardSkeleton() {
  return (
    <LoadingRegion className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 @xl:gap-4 @5xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
      <div className="grid gap-6 @4xl:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-6 @4xl:col-span-2">
          <Skeleton className="mb-6 h-5 w-1/3" />
          <SkeletonList rows={3} />
        </div>
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </LoadingRegion>
  );
}

/** Home screen: the owner's picture of the business in seconds. */
export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const me = useMe();
  const business = useBusiness();
  const summary = useDashboard();
  const posts = usePosts();
  const credits = useCredits();
  const occasions = useOccasions();
  const occasion = useMemo(() => nextOccasion(occasions.data, business.data?.type), [occasions.data, business.data?.type]);
  const now = new Date();
  const name = me.data?.name ?? '';

  return (
    <div className="@container flex flex-col gap-6">
      <header className="flex flex-col gap-4">
        <div>
          <p className="text-sm text-muted-foreground">
            {formatDate(now, lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            <span aria-hidden> · </span>
            {formatHijri(now, lang)}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-foreground sm:text-3xl">
            <Trans i18nKey={`dashboard.greeting.${greetingKey(now.getHours())}`} values={{ name }} components={{ name: <bdi /> }} />
          </h1>
          <p className="mt-1 text-muted-foreground">{t('dashboard.subtitle')}</p>
        </div>
        <QuickActions />
      </header>

      {summary.isError ? (
        <div className="rounded-lg border border-border bg-surface">
          <ErrorState onRetry={() => void summary.refetch()} />
        </div>
      ) : !summary.data || !posts.data ? (
        <DashboardSkeleton />
      ) : (
        <>
          <StatsRow summary={summary.data} credits={credits.data} />

          <div className="grid gap-6 @4xl:grid-cols-3">
            {summary.data.isNewAccount ? (
              <SetupChecklist setup={summary.data.setup} className="@4xl:col-span-2" />
            ) : (
              <PendingApprovals posts={posts.data} className="@4xl:col-span-2" />
            )}
            {occasions.isLoading ? <Skeleton className="h-72 rounded-lg" /> : <OccasionCard occasion={occasion} />}
          </div>

          <div className="grid gap-6 @4xl:grid-cols-3">
            <InsightCard insight={summary.data.insight} className="@4xl:col-span-2" />
            <SuggestionsCard suggestions={summary.data.suggestions} />
          </div>

          <RoadmapSection />
        </>
      )}
    </div>
  );
}
