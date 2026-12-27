import { ChevronLeft, Circle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format';
import { useAutopilot, useOverview } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useChannels, useLang } from '@/features/compose/parts';
import { AskCard, ChannelsCard, FunnelCard, WeekCard, WeekPanel } from './cards';
import { FlowCard } from './FlowCard';
import { StatusPill } from './Panel';
import { useToday, type Today } from './today';

/** Channels that can publish today: Telegram and Facebook. */
const CHANNELS = 2;

/** Home: the one thing to do next, then the whole business on one screen. Every number is counted from the account's own data. */
export function OverviewPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const today = useToday();
  const overview = useOverview();
  const autopilot = useAutopilot();
  const channels = useChannels();
  const n = (v: number) => formatNumber(v, lang);

  if (overview.isError) return <ErrorState onRetry={() => void overview.refetch()} />;
  if (today.loading || !overview.data) return <Loading />;
  const data = overview.data;
  const auto = autopilot.data;
  const autoOn = !!auto?.configured && !auto.paused && auto.mode !== 'manual';

  return (
    <div className="@container flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{today.greeting}</h1>
        <div className="flex flex-wrap gap-2">
          <Link to="/app/scheduler?tab=autopilot" className="inline-flex items-center rounded-full pointer-coarse:min-h-11">
            <StatusPill on={autoOn}>{t(autoOn ? 'dashboard.autoOn' : 'dashboard.autoOff')}</StatusPill>
          </Link>
          <Link to="/app/integrations" className="inline-flex items-center rounded-full pointer-coarse:min-h-11">
            <StatusPill on={channels.ready.length > 0}>{t('dashboard.channelsOn', { n: n(channels.ready.length), total: n(CHANNELS) })}</StatusPill>
          </Link>
        </div>
      </div>

      <NextStep today={today} />
      <Setup today={today} />

      <div className="grid grid-cols-1 gap-5 @5xl:grid-cols-[minmax(0,1fr)_20rem] @7xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-5 @3xl:grid-cols-2 @5xl:grid-cols-[minmax(0,4fr)_minmax(0,3.5fr)_minmax(0,3.5fr)]">
          <FlowCard data={data} className="@3xl:col-span-2 @5xl:col-span-3" />
          <AskCard today={today} className="@5xl:row-span-2" />
          <WeekCard data={data} className="@5xl:col-span-2" />
          <ChannelsCard data={data} />
          <FunnelCard data={data} />
        </div>
        <WeekPanel data={data} />
      </div>
    </div>
  );
}

/** The page's one main button: what needs the owner now. */
function NextStep({ today }: { today: Today }) {
  const { t } = useTranslation();
  const { icon: Icon, title, body, to, action } = today.next;
  return (
    <section aria-labelledby="next-title" className="flex flex-col gap-4 rounded-lg border border-secondary bg-surface p-4 shadow-glow-violet sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span className="bg-ai grid size-12 shrink-0 place-items-center rounded-md text-on-ai" aria-hidden>
          <Icon className="size-6" />
        </span>
        <div className="min-w-0">
          <h2 id="next-title" className="text-lg font-bold text-foreground">
            <span className="font-medium text-primary-text">{t('main.next.label')}: </span>
            {title}
          </h2>
          <p className="text-muted-foreground">{body}</p>
        </div>
      </div>
      <Button asChild className="max-sm:w-full">
        <Link to={to}>
          {action}
          <ChevronLeft className="size-5 ltr:rotate-180" aria-hidden />
        </Link>
      </Button>
    </section>
  );
}

/** What is left to set up, in one row. It goes away when everything is done. */
function Setup({ today }: { today: Today }) {
  const { t } = useTranslation();
  const lang = useLang();
  const left = today.setup.filter((s) => !s.done);
  if (!left.length) return null;
  const total = today.setup.length;
  return (
    <section aria-labelledby="setup-title" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-border bg-surface px-4 py-2">
      <h2 id="setup-title" className="font-semibold text-foreground">
        {t('main.setup.title', { done: formatNumber(total - left.length, lang), total: formatNumber(total, lang) })}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {left.map((s) => (
          <li key={s.key}>
            <Link to={s.to} className="transition-ui flex min-h-11 items-center gap-2 rounded-md border border-border-strong px-3 text-sm font-medium text-foreground hover:border-primary hover:text-primary-text">
              <Circle className="size-4 text-muted-foreground" aria-hidden />
              {t(`main.setup.${s.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Loading() {
  return (
    <LoadingRegion>
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-28" />
        <div className="grid gap-5 lg:grid-cols-3">
          <Skeleton className="h-64 lg:col-span-2" />
          <Skeleton className="h-64" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72 lg:col-span-2" />
        </div>
      </div>
    </LoadingRegion>
  );
}
