import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BookmarkX, CalendarPlus, Copy, Search, SearchX, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useSavedContent } from '@/api/hooks';
import type { ContentKind, SavedContent } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { ReelVideo } from './ReelVideo';
import { ScheduleDialog, VariantBody, useCopy, variantToText } from './parts';

const KINDS: ContentKind[] = ['post', 'ad', 'reel', 'hashtags'];

function SavedCard({ item, onRemove }: { item: SavedContent; onRemove: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const copy = useCopy();
  const [scheduling, setScheduling] = useState(false);
  const titleId = `saved-${item.id}`;
  return (
    <article aria-labelledby={titleId} className="flex flex-col rounded-lg border border-border bg-surface shadow-sm">
      <header className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <Badge tone="primary">{t(`content.kindShort.${item.kind}`)}</Badge>
        <Badge>{t(`platforms.${item.brief.platform}`)}</Badge>
        <span className="ms-auto text-sm text-muted-foreground">{t('content.library.savedOn', { date: formatDate(item.savedAt, lang, { day: 'numeric', month: 'short' }) })}</span>
      </header>
      <h3 id={titleId} dir="auto" className="px-4 pt-2 text-sm text-muted-foreground">
        {item.brief.topic}
      </h3>
      <div className="flex-1 p-4 pt-2">
        <VariantBody v={item} compact />
      </div>
      {item.kind === 'reel' && (
        <div className="px-4 pb-4">
          <ReelVideo reel={item} topic={item.brief.topic} contentId={item.id} ensureSaved={() => Promise.resolve(item.id)} />
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-1 border-t border-border px-3 py-2">
        <Button variant="ghost" size="sm" onClick={() => void copy(variantToText(item, { hook: t('content.results.hook'), scenes: t('content.results.scenes'), cta: t('content.results.ctaButton') }))}>
          <Copy className="size-4" aria-hidden />
          {t('common.copy')}
        </Button>
        {item.kind === 'post' && (
          <Button variant="ghost" size="sm" onClick={() => setScheduling(true)}>
            <CalendarPlus className="size-4" aria-hidden />
            {t('common.schedule')}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="ms-auto text-danger hover:bg-danger-soft" aria-describedby={titleId} onClick={onRemove}>
          <Trash2 className="size-4" aria-hidden />
          {t('content.library.remove')}
        </Button>
      </footer>
      {item.kind === 'post' && <ScheduleDialog open={scheduling} onOpenChange={setScheduling} caption={[item.text, item.hashtags.map((h) => `#${h}`).join(' ')].filter(Boolean).join('\n\n')} />}
    </article>
  );
}

/** Saved content with search and filters by kind and platform. */
export function LibraryView() {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const saved = useSavedContent();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | ContentKind>('all');
  const [platform, setPlatform] = useState('all');

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (saved.data ?? []).filter(
      (s) =>
        (kind === 'all' || s.kind === kind) &&
        (platform === 'all' || s.brief.platform === platform) &&
        (!q || [s.brief.topic, s.headline, s.text, ...s.hashtags].join(' ').toLowerCase().includes(q)),
    );
  }, [saved.data, query, kind, platform]);

  const remove = async (item: SavedContent) => {
    queryClient.setQueryData<SavedContent[]>(queryKeys.savedContent, (old) => (old ?? []).filter((s) => s.id !== item.id));
    await api.content.remove(item.id);
    toast({
      tone: 'info',
      title: t('content.library.removed'),
      actionLabel: t('common.undo'),
      onAction: async () => {
        await api.content.restore(item);
        void queryClient.invalidateQueries({ queryKey: queryKeys.savedContent });
      },
    });
  };

  const clear = () => {
    setQuery('');
    setKind('all');
    setPlatform('all');
  };

  if (saved.isError) return <Card><ErrorState onRetry={() => void saved.refetch()} /></Card>;
  if (saved.isLoading)
    return (
      <LoadingRegion className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </LoadingRegion>
    );
  if ((saved.data ?? []).length === 0)
    return (
      <Card>
        <EmptyState icon={<BookmarkX className="size-6" />} title={t('content.library.emptyTitle')} description={t('content.library.emptyBody')} />
      </Card>
    );

  return (
    <section aria-labelledby="library-heading" className="flex flex-col gap-4">
      <h2 id="library-heading" className="sr-only">
        {t('content.library.title')}
      </h2>
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm lg:flex-row lg:items-end">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label={t('content.library.search')} placeholder={t('content.library.search')} value={query} onChange={(e) => setQuery(e.target.value)} className="ps-11" />
        </div>
        <ChoiceGroup
          legend={t('content.title')}
          hideLegend
          value={kind}
          onChange={(v) => setKind(v as typeof kind)}
          options={[{ value: 'all', label: t('content.library.allKinds') }, ...KINDS.map((k) => ({ value: k, label: t(`content.kindShort.${k}`) }))]}
        />
        <Select
          aria-label={t('content.library.platformFilter')}
          className="lg:w-44"
          value={platform}
          onValueChange={setPlatform}
          options={[{ value: 'all', label: t('content.library.allPlatforms') }, ...(['instagram', 'facebook', 'telegram'] as const).map((p) => ({ value: p, label: t(`platforms.${p}`) }))]}
        />
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {t('content.library.count', { n: formatNumber(items.length, lang) })}
      </p>
      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<SearchX className="size-6" />}
            title={t('content.library.noResultsTitle')}
            description={t('content.library.noResultsBody')}
            action={
              <Button variant="secondary" onClick={clear}>
                {t('content.library.clearFilters')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <SavedCard key={item.id} item={item} onRemove={() => void remove(item)} />
          ))}
        </div>
      )}
    </section>
  );
}
