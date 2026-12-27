import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Clapperboard, Download, Info, RefreshCw, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format';
import { ApiError, api } from '@/api/client';
import { queryKeys, useCredits, useProducts, useVideoOptions, useVideos } from '@/api/hooks';
import type { ContentVariant, ReelVideo as Video } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';

const NO_PRODUCT = 'none';
const isActive = (v?: Video) => v?.status === 'queued' || v?.status === 'generating';

interface Props {
  reel: ContentVariant;
  /** What the owner asked for: it usually names the product, even when the idea itself does not. */
  topic?: string;
  /** The saved idea this card shows, if it was saved. Videos belong to the saved idea, so they are never lost. */
  contentId?: string;
  /** Saves the idea as it reads now (or updates the saved one) and gives its id. */
  ensureSaved: () => Promise<string>;
  disabled?: boolean;
}

function VideoDialog({ open, onOpenChange, reel, topic, ensureSaved }: { open: boolean; onOpenChange: (o: boolean) => void } & Pick<Props, 'reel' | 'topic' | 'ensureSaved'>) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const options = useVideoOptions(open);
  const products = useProducts();
  const credits = useCredits();
  const [picked, setPicked] = useState<number>();
  const [pickedProduct, setPickedProduct] = useState<string>();
  const [busy, setBusy] = useState(false);

  const lengths = options.data?.lengths ?? [];
  // Start from the length nearest to the one the idea asked for.
  const wanted = reel.durationSec ?? 10;
  const nearest = lengths.reduce<number | undefined>((best, l) => (best === undefined || Math.abs(l.seconds - wanted) < Math.abs(best - wanted) ? l.seconds : best), undefined);
  const seconds = picked ?? nearest;
  const cost = lengths.find((l) => l.seconds === seconds)?.credits ?? 0;
  const left = credits.data ? credits.data.total - credits.data.used : undefined;
  const notEnough = left !== undefined && left < cost;
  const withPhotos = (products.data ?? []).filter((p) => p.photos.length > 0);

  // The product the idea talks about, or the only one there is: a video with the real product is the better default.
  const idea = [topic, reel.headline, reel.hook, reel.text].join(' ');
  const suggested = withPhotos.find((p) => idea.includes(p.name)) ?? (withPhotos.length === 1 ? withPhotos[0] : undefined);
  const productId = pickedProduct ?? suggested?.id ?? NO_PRODUCT;

  const submit = async () => {
    if (!seconds) return;
    setBusy(true);
    try {
      const contentId = await ensureSaved();
      const video = await api.videos.start({ contentId, seconds, productId: productId === NO_PRODUCT ? undefined : productId });
      queryClient.setQueryData<Video[]>(queryKeys.videos, (old) => [video, ...(old ?? [])]);
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
      onOpenChange(false);
    } catch (e) {
      const explained = e instanceof ApiError && e.code !== 'network' && e.message !== e.code;
      toast({ tone: 'error', title: explained ? e.message : t('content.video.startFailed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('content.video.dialogTitle')} description={t(options.data?.standard ? 'content.video.standardBody' : 'content.video.dialogBody')}>
      {options.isError ? (
        <ErrorState onRetry={() => void options.refetch()} />
      ) : !options.data ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="flex flex-col gap-5">
          <p dir="auto" className="rounded-md bg-surface-2 p-3 font-semibold text-foreground">
            {reel.headline}
          </p>
          <ChoiceGroup
            legend={t('content.video.length')}
            options={lengths.map((l) => ({ value: String(l.seconds), label: t('content.results.duration', { n: formatNumber(l.seconds, lang) }) }))}
            value={String(seconds)}
            onChange={(v) => setPicked(Number(v))}
          />
          {withPhotos.length > 0 ? (
            <Field label={t('content.video.product')} help={t('content.video.productHelp')}>
              {(c) => (
                <Select
                  {...c}
                  value={productId}
                  onValueChange={setPickedProduct}
                  options={[{ value: NO_PRODUCT, label: t('content.video.noProduct') }, ...withPhotos.map((p) => ({ value: p.id, label: p.name }))]}
                />
              )}
            </Field>
          ) : (
            products.data && (
              <p className="text-sm text-muted-foreground">
                {t('content.video.addProduct')}{' '}
                <Link to="/app/products" className="font-semibold text-primary-text underline">
                  {t('content.video.addProductLink')}
                </Link>
              </p>
            )
          )}
          {options.data.standard && productId === NO_PRODUCT && (
            <p className="flex items-start gap-2 rounded-md bg-info-soft p-3 text-sm text-on-info-soft">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('content.video.wordsOnly')}
            </p>
          )}
          {options.data.demo && (
            <p className="flex items-start gap-2 rounded-md bg-info-soft p-3 text-sm text-on-info-soft">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('content.video.demoNote')}
            </p>
          )}
          {notEnough && (
            <p className="flex flex-wrap items-center gap-x-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
              {t('content.video.notEnough')}
              <Link to="/app/settings?tab=billing" className="font-semibold underline">
                {t('content.upgrade')}
              </Link>
            </p>
          )}
          <Button variant="ai" block loading={busy} disabled={notEnough} onClick={() => void submit()}>
            <Sparkles className="size-4" aria-hidden />
            {cost > 0 ? t('content.video.startCost', { cost: t('common.creditCost', { count: cost }) }) : t('content.video.startFree')}
          </Button>
        </div>
      )}
    </Dialog>
  );
}

function Player({ video }: { video: Video }) {
  const { t } = useTranslation();
  return (
    <div className="mb-3 flex flex-col items-center gap-3">
      {/* The clip has music and no speech, so there is nothing to caption. */}
      <video src={video.url ?? undefined} controls playsInline preload="metadata" aria-label={t('content.video.playerLabel')} className="aspect-[9/16] w-full max-w-60 rounded-md border border-border bg-surface-2" />
      {video.demo && <Badge tone="info">{t('content.video.demoBadge')}</Badge>}
    </div>
  );
}

const ERRORS = ['video_blocked', 'spend_cap', 'video_not_configured', 'timeout', 'interrupted'];

/** The video of one reel idea: the button, the wait, the clip, or what went wrong. */
export function ReelVideo({ reel, topic, contentId, ensureSaved, disabled }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const videos = useVideos();
  const [open, setOpen] = useState(false);
  const mine = contentId ? (videos.data ?? []).filter((v) => v.contentId === contentId) : []; // newest first
  const latest = mine[0];
  const ready = mine.find((v) => v.status === 'ready');
  const active = isActive(latest);

  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    }
    wasActive.current = active;
  }, [active, queryClient]);

  return (
    <div>
      <div aria-live="polite">
        {active && (
          <div className="flex items-start gap-3 rounded-md bg-accent-soft p-3">
            <Sparkles className="mt-0.5 size-5 shrink-0 animate-pulse text-accent-text motion-reduce:animate-none" aria-hidden />
            <div className="min-w-0">
              <p className="font-semibold text-accent-text">{t(`content.video.${latest.status}`)}</p>
              <p className="mt-0.5 text-sm text-foreground">{t('content.video.waitBody')}</p>
            </div>
          </div>
        )}
        {latest?.status === 'failed' && (
          <div className="flex items-start gap-3 mb-3 rounded-md bg-danger-soft p-3 text-on-danger-soft">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div className="min-w-0">
              <p className="font-semibold">{t('content.video.failed')}</p>
              <p className="mt-0.5 text-sm">{t(`content.video.errors.${ERRORS.includes(latest.error ?? '') ? latest.error : 'other'}`)}</p>
            </div>
          </div>
        )}
      </div>
      {!active && ready && <Player video={ready} />}
      {!active && (
        <div className="flex flex-wrap gap-2">
          {ready?.url && (
            <Button variant="secondary" size="sm" asChild>
              <a href={ready.url} download>
                <Download className="size-4" aria-hidden />
                {t('content.video.download')}
              </a>
            </Button>
          )}
          <Button variant={mine.length ? 'ghost' : 'ai'} size="sm" disabled={disabled || videos.isPending} onClick={() => setOpen(true)}>
            {mine.length ? <RefreshCw className="size-4" aria-hidden /> : <Clapperboard className="size-4" aria-hidden />}
            {t(latest?.status === 'failed' ? 'common.retry' : ready ? 'content.video.again' : 'content.video.make')}
          </Button>
        </div>
      )}
      <VideoDialog open={open} onOpenChange={setOpen} reel={reel} topic={topic} ensureSaved={ensureSaved} />
    </div>
  );
}
