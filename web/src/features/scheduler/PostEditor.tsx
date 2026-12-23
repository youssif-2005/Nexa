import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { queryKeys, useBestTime, useFacebook, useImages } from '@/api/hooks';
import type { ContentPlatform, ScheduledPost } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { toast } from '@/stores/toast';
import { useWhen } from '@/features/dashboard/widgets';
import { PostThumb, queueStatuses, useClock, useDayName } from './parts';

const pad = (n: number) => String(n).padStart(2, '0');
const toDateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeValue = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Next date that falls on `day` (0 = Sunday), never today. */
function nextDay(day: number) {
  const d = new Date();
  d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7));
  return d;
}

export function useInvalidatePosts() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.posts });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
}

/**
 * Create or edit a post: text, image, platform and time, with the best time for the audience
 * and suggested hashtags. A post that already happened opens read-only.
 */
/** initialCaption fills a new post (for example a caption drafted by the assistant). */
export function PostEditor({ open, onOpenChange, post: given, initialCaption }: { open: boolean; onOpenChange: (o: boolean) => void; post?: ScheduledPost; initialCaption?: string }) {
  const { t } = useTranslation();
  const when = useWhen();
  const dayName = useDayName();
  const clock = useClock();
  const invalidate = useInvalidatePosts();
  const images = useImages();
  const best = useBestTime();
  // "Post it again": a published post becomes a new post with the same text and image (another platform or time).
  const [copy, setCopy] = useState(false);
  const post = copy ? undefined : given;
  const readOnly = !!post && post.status === 'published';

  const [caption, setCaption] = useState('');
  const [image, setImage] = useState('none');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('19:00');
  const [platform, setPlatform] = useState<ContentPlatform>('telegram');
  const facebook = useFacebook();
  const facebookReady = !!facebook.data?.ready;
  const [errors, setErrors] = useState<{ caption?: string; when?: string }>({});
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null);
  const [tagsBusy, setTagsBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setCopy(false);
    if (given) {
      const d = new Date(given.scheduledAt);
      setCaption(given.caption);
      setImage(given.imageUrl ?? 'none');
      setDate(toDateValue(d));
      setTime(toTimeValue(d));
      setPlatform(given.platform === 'facebook' ? 'facebook' : 'telegram');
    } else {
      setCaption(initialCaption ?? '');
      setImage('none');
      setDate(toDateValue(nextDay(best.data?.day ?? 4)));
      setTime(best.data?.time ?? '19:00');
      setPlatform('telegram');
    }
  }, [open, given, best.data, initialCaption]);

  const postAgain = () => {
    const soon = new Date(Date.now() + 10 * 60000);
    setCopy(true);
    setPlatform(platform === 'telegram' && facebookReady ? 'facebook' : 'telegram');
    setDate(toDateValue(soon));
    setTime(toTimeValue(soon));
  };

  const applyBest = () => {
    if (!best.data) return;
    setDate(toDateValue(nextDay(best.data.day)));
    setTime(best.data.time);
    setErrors((e) => ({ ...e, when: undefined }));
  };

  const addHashtags = async () => {
    setTagsBusy(true);
    try {
      const tags = await api.content.suggestHashtags(caption);
      const fresh = tags.map((tag) => `#${tag}`).filter((tag) => !caption.includes(tag));
      setCaption((c) => `${c.trimEnd()}${c.trim() ? '\n\n' : ''}${fresh.join(' ')}`);
      toast({ tone: 'success', title: t('scheduler.editor.hashtagsAdded') });
    } catch {
      toast({ tone: 'error', title: t('scheduler.editor.hashtagsFailed') });
    } finally {
      setTagsBusy(false);
    }
  };

  const submit = async (e: FormEvent, mode: 'draft' | 'save') => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!caption.trim()) next.caption = t('scheduler.editor.captionRequired');
    const at = new Date(`${date}T${time}`);
    if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) next.when = t('scheduler.editor.pastError');
    setErrors(next);
    if (next.caption || next.when) return;
    setBusy(mode);
    try {
      const imageUrl = image === 'none' ? undefined : image;
      if (post) {
        // A missed or failed post moved to a new time goes back into the queue, approved.
        const status = queueStatuses.includes(post.status) ? post.status : 'scheduled';
        await api.posts.update(post.id, { caption: caption.trim(), imageUrl, scheduledAt: at.toISOString(), status, platform });
        toast({ tone: 'success', title: t('scheduler.editor.updated') });
      } else {
        const created = await api.posts.create({ caption: caption.trim(), imageUrl, platform, scheduledAt: at.toISOString(), draft: mode === 'draft' });
        toast({ tone: 'success', title: mode === 'draft' ? t('scheduler.editor.draftSaved') : t('scheduler.editor.created', { when: when(created.scheduledAt) }) });
      }
      invalidate();
      onOpenChange(false);
    } finally {
      setBusy(null);
    }
  };

  const imageOptions = [
    { value: 'none', label: t('scheduler.editor.noImage') },
    ...(images.data ?? []).map((i) => ({ value: `image:${i.id}`, label: t('scheduler.editor.imageOption', { prompt: i.prompt }) })),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={post ? t('scheduler.editor.editTitle') : t('scheduler.editor.newTitle')} className="max-w-xl">
      <form onSubmit={(e) => void submit(e, 'save')} noValidate className="flex flex-col gap-4">
        <Field label={t('scheduler.editor.caption')} error={errors.caption}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={5}
              readOnly={readOnly}
              placeholder={t('scheduler.editor.captionPlaceholder')}
              value={caption}
              onChange={(e) => {
                setCaption(e.target.value);
                setErrors((x) => ({ ...x, caption: undefined }));
              }}
            />
          )}
        </Field>
        {!readOnly && (
          <Button type="button" variant="ghost" size="sm" className="-mt-2 self-start" loading={tagsBusy} onClick={() => void addHashtags()}>
            <Hash className="size-4" aria-hidden />
            {t('scheduler.editor.hashtags')}
          </Button>
        )}

        <div className="flex items-end gap-3">
          <Field label={t('scheduler.editor.image')} help={t('scheduler.editor.fromLibrary')} className="min-w-0 flex-1">
            {(c) => <Select {...c} options={imageOptions} value={image} onValueChange={setImage} disabled={readOnly} />}
          </Field>
          <PostThumb post={{ imageUrl: image === 'none' ? undefined : image }} className="mb-6 size-14" />
        </div>

        <ChoiceGroup
          legend={t('scheduler.editor.platform')}
          options={[{ value: 'telegram', label: t('platforms.telegram') }, ...(facebookReady || platform === 'facebook' ? [{ value: 'facebook', label: t('platforms.facebook') }] : [])]}
          value={platform}
          onChange={(v) => setPlatform(v as ContentPlatform)}
          help={facebookReady ? undefined : t('scheduler.editor.platformSoon')}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('scheduler.editor.date')} error={errors.when}>
            {(c) => (
              <Input
                {...c}
                type="date"
                value={date}
                readOnly={readOnly}
                min={toDateValue(new Date())}
                onChange={(e) => {
                  setDate(e.target.value);
                  setErrors((x) => ({ ...x, when: undefined }));
                }}
              />
            )}
          </Field>
          <Field label={t('scheduler.editor.time')}>
            {(c) => (
              <Input
                {...c}
                type="time"
                value={time}
                readOnly={readOnly}
                onChange={(e) => {
                  setTime(e.target.value);
                  setErrors((x) => ({ ...x, when: undefined }));
                }}
              />
            )}
          </Field>
        </div>
        {best.data && !readOnly && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-accent-text">
            <Clock className="size-4" aria-hidden />
            {t(best.data.source === 'measured' ? 'scheduler.editor.bestTimeMeasured' : 'scheduler.editor.bestTime', { day: dayName(best.data.day), time: clock(best.data.time) })}
            <button type="button" className="font-semibold underline underline-offset-2 hover:no-underline" onClick={applyBest}>
              {t('scheduler.editor.useBestTime')}
            </button>
          </p>
        )}

        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {readOnly ? t('common.close') : t('common.cancel')}
          </Button>
          {readOnly && (
            <Button type="button" onClick={postAgain}>
              {t('scheduler.editor.postAgain')}
            </Button>
          )}
          {!readOnly && !post && (
            <Button type="button" variant="secondary" loading={busy === 'draft'} disabled={!!busy} onClick={(e) => void submit(e, 'draft')}>
              {t('scheduler.editor.saveDraft')}
            </Button>
          )}
          {!readOnly && (
            <Button type="submit" loading={busy === 'save'} disabled={!!busy}>
              {post ? t('scheduler.editor.save') : t('scheduler.editor.schedule')}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
