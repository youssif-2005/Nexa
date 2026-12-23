import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, Hash, PlugZap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useCanSchedule, useFacebook, useTelegramConnected } from '@/api/hooks';
import type { ContentPlatform, ContentVariant } from '@/api/types';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useWhen } from '@/features/dashboard/widgets';
import { useLang } from '@/features/analyst/AnalysisView';

/** Text cut at a number of lines, with "show more" only when it is really cut. */
export function ClampText({ text, lines = 6, className, id }: { text: string; lines?: 3 | 4 | 6; className?: string; id: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, text]);
  const clamp = { 3: 'line-clamp-3', 4: 'line-clamp-4', 6: 'line-clamp-6' }[lines];
  return (
    <div className={className}>
      <p ref={ref} id={id} dir="auto" className={cn('whitespace-pre-line break-words text-foreground', !expanded && clamp)}>
        {text}
      </p>
      {long && (
        <button type="button" className="mt-1 text-sm font-medium text-primary-text hover:underline" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded((e) => !e)}>
          {t(expanded ? 'common.showLess' : 'common.showMore')}
        </button>
      )}
    </div>
  );
}

/** Hashtags wrap as chips, so long Arabic tags never overflow. */
export function HashtagChips({ tags, size = 'md' }: { tags: string[]; size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  if (tags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t('content.results.hashtagsLabel')}>
      {tags.map((tag) => (
        <li key={tag} dir="auto" className={cn('max-w-full break-all rounded-full bg-info-soft font-medium text-on-info-soft', size === 'sm' ? 'px-2 py-0.5 text-sm' : 'px-2.5 py-1 text-sm')}>
          #{tag}
        </li>
      ))}
    </ul>
  );
}

/** Plain text of a result, for copying and for Image Studio. */
export function variantToText(v: ContentVariant, labels: { hook: string; scenes: string; cta: string }) {
  const tags = v.hashtags.map((h) => `#${h}`).join(' ');
  if (v.kind === 'hashtags') return tags;
  if (v.kind === 'ad') return [v.headline, v.text, `${labels.cta}: ${v.cta}`].filter(Boolean).join('\n\n');
  if (v.kind === 'reel')
    return [v.headline, `${labels.hook}: ${v.hook}`, `${labels.scenes}:\n${(v.scenes ?? []).map((s, i) => `${i + 1}. ${s}`).join('\n')}`, v.text, tags].filter(Boolean).join('\n\n');
  return [v.text, tags].filter(Boolean).join('\n\n');
}

export function useCopy() {
  const { t } = useTranslation();
  return async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'success', title: t('common.copied') });
    } catch {
      toast({ tone: 'error', title: t('states.errorTitle') });
    }
  };
}

/** Reads the body of a result by kind (post, ad, reel, hashtag set). */
export function VariantBody({ v, compact }: { v: ContentVariant; compact?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (v.kind === 'ad')
    return (
      <div className="flex flex-col gap-3">
        <p dir="auto" className="font-heading text-lg font-bold text-foreground">
          {v.headline}
        </p>
        <ClampText id={`text-${v.id}`} text={v.text} lines={compact ? 3 : 6} />
        {v.cta && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {t('content.results.ctaButton')}:
            <span dir="auto" className="rounded-md border border-border-strong bg-surface-2 px-3 py-1 font-semibold text-foreground">
              {v.cta}
            </span>
          </div>
        )}
      </div>
    );
  if (v.kind === 'reel')
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p dir="auto" className="font-heading text-lg font-bold text-foreground">
            {v.headline}
          </p>
          {v.durationSec && (
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-sm text-muted-foreground">
              <Clock className="size-3.5" aria-hidden />
              {t('content.results.duration', { n: formatNumber(v.durationSec, lang) })}
            </span>
          )}
        </div>
        <div className="rounded-md bg-accent-soft p-3">
          <p className="text-sm font-semibold text-accent-text">{t('content.results.hook')}</p>
          <p dir="auto" className="mt-0.5 text-foreground">
            {v.hook}
          </p>
        </div>
        {!compact && v.scenes && (
          <div>
            <p className="text-sm font-semibold text-muted-foreground">{t('content.results.scenes')}</p>
            <ol className="mt-1.5 flex flex-col gap-1.5">
              {v.scenes.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold text-muted-foreground" aria-hidden>
                    {formatNumber(i + 1, lang)}
                  </span>
                  <span dir="auto" className="text-foreground">
                    {s}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div>
          <p className="text-sm font-semibold text-muted-foreground">{t('content.results.caption')}</p>
          <ClampText id={`text-${v.id}`} className="mt-0.5" text={v.text} lines={3} />
        </div>
        <HashtagChips tags={v.hashtags} size="sm" />
      </div>
    );
  if (v.kind === 'hashtags')
    return (
      <div className="flex flex-col gap-3">
        <p dir="auto" className="flex items-center gap-1.5 font-semibold text-foreground">
          <Hash className="size-4 text-muted-foreground" aria-hidden />
          {v.headline}
        </p>
        <HashtagChips tags={v.hashtags} />
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <ClampText id={`text-${v.id}`} text={v.text} lines={compact ? 4 : 6} />
      <HashtagChips tags={v.hashtags} size="sm" />
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
const toDateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Next Thursday 7 PM (the audience's best time in the demo data). */
function bestSlot() {
  const d = new Date();
  d.setDate(d.getDate() + ((4 - d.getDay() + 7) % 7 || 7));
  d.setHours(19, 0, 0, 0);
  return d;
}

/**
 * Pick a day and time, then the post goes to the publishing queue on Telegram.
 * With `image`, the post carries that image and the caption is written here.
 */
export function ScheduleDialog({ open, onOpenChange, caption, image, imagePreview }: { open: boolean; onOpenChange: (o: boolean) => void; caption: string; image?: string; imagePreview?: ReactNode }) {
  const [text, setText] = useState(caption);
  const [captionError, setCaptionError] = useState<string>();
  useEffect(() => {
    if (open) setText(caption);
  }, [open, caption]);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const when = useWhen();
  const can = useCanSchedule();
  const [date, setDate] = useState(() => toDateValue(bestSlot()));
  const [time, setTime] = useState('19:00');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Where it goes: every connected platform is ticked by default (Telegram channel, Facebook Page).
  const tgReady = useTelegramConnected().data === true;
  const fbReady = !!useFacebook().data?.ready;
  const ready: ContentPlatform[] = [...(tgReady ? ['telegram' as const] : []), ...(fbReady ? ['facebook' as const] : [])];
  const [platforms, setPlatforms] = useState<ContentPlatform[]>([]);
  const [platformError, setPlatformError] = useState<string>();
  useEffect(() => {
    if (open) setPlatforms(ready);
  }, [open, tgReady, fbReady]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (image && !text.trim()) {
      setCaptionError(t('content.results.textRequired'));
      return;
    }
    const at = new Date(`${date}T${time}`);
    if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
      setError(t('content.schedule.pastError'));
      return;
    }
    if (ready.length > 1 && !platforms.length) {
      setPlatformError(t('content.schedule.platformsRequired'));
      return;
    }
    setBusy(true);
    try {
      const targets = ready.length > 1 ? platforms : ready.length ? ready : (['telegram'] as ContentPlatform[]);
      const made = await Promise.all(targets.map((platform) => api.posts.schedule({ caption: text.trim(), scheduledAt: at.toISOString(), imageUrl: image, platform })));
      const post = made[0];
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      onOpenChange(false);
      toast({ tone: 'success', title: t('content.schedule.done'), description: t('content.schedule.doneBody', { when: when(post.scheduledAt) }), actionLabel: t('content.schedule.openScheduler'), onAction: () => navigate('/app/scheduler') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('content.schedule.title')} description={can.data === false ? undefined : t('content.schedule.description')}>
      {can.isLoading ? (
        <Skeleton className="h-32" />
      ) : can.data === false ? (
        <div className="flex flex-col items-start gap-3">
          <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-muted-foreground" aria-hidden>
            <PlugZap className="size-6" />
          </span>
          <p className="font-semibold text-foreground">{t('content.schedule.notConnectedTitle')}</p>
          <p className="text-muted-foreground">{t('content.schedule.notConnectedBody')}</p>
          <Button asChild>
            <Link to="/app/integrations">{t('content.schedule.connect')}</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {image ? (
            <div className="flex gap-3">
              {imagePreview && <div className="w-24 shrink-0 overflow-hidden rounded-md border border-border">{imagePreview}</div>}
              <Field label={t('content.results.caption')} error={captionError} className="flex-1">
                {(c) => (
                  <Textarea
                    {...c}
                    dir="auto"
                    rows={4}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      setCaptionError(undefined);
                    }}
                  />
                )}
              </Field>
            </div>
          ) : (
            <p dir="auto" className="line-clamp-3 rounded-md bg-surface-2 p-3 text-sm text-foreground">
              {caption}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('content.schedule.date')} error={error}>
              {(c) => (
                <Input
                  {...c}
                  type="date"
                  value={date}
                  min={toDateValue(new Date())}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setError(undefined);
                  }}
                />
              )}
            </Field>
            <Field label={t('content.schedule.time')}>
              {(c) => (
                <Input
                  {...c}
                  type="time"
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    setError(undefined);
                  }}
                />
              )}
            </Field>
          </div>
          <p className="flex items-center gap-1.5 text-sm text-accent-text">
            <Clock className="size-4" aria-hidden />
            {t('content.schedule.bestTime')}
          </p>
          {ready.length > 1 && (
            <ChoiceGroup
              multiple
              legend={t('content.schedule.platforms')}
              options={ready.map((p) => ({ value: p, label: t(`platforms.${p}`) }))}
              value={platforms}
              onChange={(v) => {
                setPlatforms(v as ContentPlatform[]);
                setPlatformError(undefined);
              }}
              error={platformError}
            />
          )}
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={busy}>
              {t('content.schedule.confirm')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
