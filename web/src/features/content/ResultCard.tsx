import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, BookmarkCheck, CalendarPlus, Copy, ImagePlus, Pencil, RefreshCw, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import type { ContentVariant, GeneratedImage } from '@/api/types';
import { ImageThumb } from '@/features/images/ImageCard';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/stores/toast';
import { toTag } from '@/api/mock/content';
import { ReelVideo } from './ReelVideo';
import { ScheduleDialog, VariantBody, useCopy, variantToText } from './parts';

interface ResultCardProps {
  variant: ContentVariant;
  topic?: string;
  label: string;
  saved: boolean;
  regenerating: boolean;
  onChange: (v: ContentVariant) => void;
  onRegenerate: () => void;
  onSave: () => void;
  /** Image brought from Image Studio; scheduled posts carry it. */
  image?: GeneratedImage;
  /** Reels: the saved idea (its videos hang on it), and saving the card as it reads now. */
  savedId?: string;
  ensureSaved: () => Promise<string>;
}

function EditForm({ v, onDone, onCancel }: { v: ContentVariant; onDone: (v: ContentVariant) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [headline, setHeadline] = useState(v.headline ?? '');
  const [text, setText] = useState(v.text);
  const [tags, setTags] = useState(v.hashtags.map((h) => `#${h}`).join(' '));
  const [error, setError] = useState<string>();
  const editsText = v.kind !== 'hashtags';

  const save = () => {
    if (editsText && !text.trim()) {
      setError(t('content.results.textRequired'));
      return;
    }
    const hashtags = [...new Set(tags.split(/[\s,،]+/).map(toTag).filter(Boolean))];
    onDone({ ...v, headline: v.kind === 'ad' ? headline.trim() : v.headline, text: editsText ? text.trim() : v.text, hashtags });
  };

  return (
    <div className="flex flex-col gap-3">
      {v.kind === 'ad' && <Field label={t('content.results.headline')}>{(c) => <Input {...c} dir="auto" value={headline} onChange={(e) => setHeadline(e.target.value)} />}</Field>}
      {editsText && (
        <Field label={t(v.kind === 'reel' ? 'content.results.caption' : v.kind === 'ad' ? 'content.results.primaryText' : 'content.results.caption')} error={error}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={6}
              autoFocus
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
      )}
      {(v.kind === 'hashtags' || v.hashtags.length > 0) && (
        <Field label={t('content.results.hashtagsEdit')}>{(c) => <Textarea {...c} dir="auto" rows={2} autoFocus={!editsText} value={tags} onChange={(e) => setTags(e.target.value)} />}</Field>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" onClick={save}>
          {t('common.save')}
        </Button>
      </div>
    </div>
  );
}

/** AI output card: read, edit inline, copy, regenerate, save, and send on. */
export function ResultCard({ variant: v, topic, label, saved, regenerating, onChange, onRegenerate, onSave, image, savedId, ensureSaved }: ResultCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const copy = useCopy();
  const [editing, setEditing] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  const titleId = `title-${v.id}`;
  const plain = () => variantToText(v, { hook: t('content.results.hook'), scenes: t('content.results.scenes'), cta: t('content.results.ctaButton') });
  const schedulable = v.kind === 'post';
  const toImages = v.kind === 'post' || v.kind === 'ad';

  return (
    <article aria-labelledby={titleId} aria-busy={regenerating || undefined} className="flex flex-col rounded-lg border border-border bg-surface shadow-sm">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h3 id={titleId} className="font-semibold text-foreground">
          {label}
        </h3>
        <div className="flex items-center gap-0.5">
          <Tooltip content={t('common.edit')}>
            <Button variant="ghost" size="icon-sm" aria-label={t('content.results.edit', { name: label })} aria-pressed={editing} disabled={regenerating} onClick={() => setEditing((e) => !e)}>
              <Pencil className="size-4" aria-hidden />
            </Button>
          </Tooltip>
          <Tooltip content={t(v.kind === 'hashtags' ? 'content.results.copyAll' : 'common.copy')}>
            <Button variant="ghost" size="icon-sm" aria-label={t(v.kind === 'hashtags' ? 'content.results.copyAll' : 'common.copy')} disabled={regenerating} onClick={() => void copy(plain())}>
              <Copy className="size-4" aria-hidden />
            </Button>
          </Tooltip>
          <Tooltip content={t('common.regenerate')}>
            <Button variant="ghost" size="icon-sm" aria-label={t('common.regenerate')} disabled={regenerating} onClick={() => { setEditing(false); onRegenerate(); }}>
              <RefreshCw className={cn('size-4', regenerating && 'animate-spin motion-reduce:animate-none')} aria-hidden />
            </Button>
          </Tooltip>
          <Tooltip content={t(saved ? 'content.results.saved' : 'content.results.save')}>
            <Button variant="ghost" size="icon-sm" aria-label={t(saved ? 'content.results.saved' : 'content.results.save')} aria-pressed={saved} disabled={regenerating || saved} onClick={onSave} className={cn(saved && 'disabled:bg-transparent disabled:text-primary-text')}>
              {saved ? <BookmarkCheck className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
            </Button>
          </Tooltip>
        </div>
      </header>

      <div className="flex-1 p-4">
        {regenerating ? (
          <div className="flex flex-col gap-2.5" role="status">
            <span className="flex items-center gap-1.5 text-sm text-accent-text">
              <Sparkles className="size-4 animate-pulse motion-reduce:animate-none" aria-hidden />
              {t('content.results.regenerating')}
            </span>
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        ) : editing ? (
          <EditForm
            v={v}
            onCancel={() => setEditing(false)}
            onDone={(next) => {
              onChange(next);
              setEditing(false);
              toast({ tone: 'success', title: t('content.results.editSaved') });
            }}
          />
        ) : (
          <VariantBody v={v} />
        )}
      </div>

      {!editing && (
        <footer className="flex flex-col gap-3 border-t border-border px-4 py-3">
          {v.kind === 'reel' && <ReelVideo reel={v} topic={topic} contentId={savedId} ensureSaved={ensureSaved} disabled={regenerating} />}
          {(schedulable || toImages) && (
            <div className="flex flex-wrap gap-2">
              {schedulable && (
                <Button variant="secondary" size="sm" disabled={regenerating} onClick={() => setScheduling(true)}>
                  <CalendarPlus className="size-4" aria-hidden />
                  {t('common.schedule')}
                </Button>
              )}
              {toImages && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={regenerating}
                  onClick={() => {
                    navigate('/app/images', { state: { prompt: v.kind === 'ad' ? `${v.headline}\n${v.text}` : v.text } });
                    toast({ tone: 'info', title: t('content.results.sentToImages') });
                  }}
                >
                  <ImagePlus className="size-4" aria-hidden />
                  {t('content.results.sendToImages')}
                </Button>
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{t('common.aiLabel')}</span>
            <div className="flex shrink-0 gap-0.5">
              <Button variant="ghost" size="icon-sm" aria-label={t('a11y.thumbsUp')} aria-pressed={feedback === 'up'} onClick={() => setFeedback((f) => (f === 'up' ? null : 'up'))} className={cn(feedback === 'up' && 'text-primary-text')}>
                <ThumbsUp className="size-4" aria-hidden />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={t('a11y.thumbsDown')} aria-pressed={feedback === 'down'} onClick={() => setFeedback((f) => (f === 'down' ? null : 'down'))} className={cn(feedback === 'down' && 'text-primary-text')}>
                <ThumbsDown className="size-4" aria-hidden />
              </Button>
            </div>
          </div>
        </footer>
      )}
      {schedulable && (
        <ScheduleDialog
          open={scheduling}
          onOpenChange={setScheduling}
          caption={[v.text, v.hashtags.map((h) => `#${h}`).join(' ')].filter(Boolean).join('\n\n')}
          image={image ? `image:${image.id}` : undefined}
          imagePreview={image ? <ImageThumb image={image} /> : undefined}
        />
      )}
    </article>
  );
}
