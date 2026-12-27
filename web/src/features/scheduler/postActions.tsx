import { useState, type ReactNode } from 'react';
import { Check, MoreHorizontal, Pencil, RotateCcw, Send, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { ScheduledPost } from '@/api/types';
import { errorText } from '@/app/apiErrors';
import { Button } from '@/components/ui/Button';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { toast } from '@/stores/toast';
import { PostEditor, useInvalidatePosts } from './PostEditor';
import { useWhenLabel } from '@/features/compose/parts';

/** What the owner can do to a post, with the same words and the same undo in every version. */
export function usePostActions() {
  const { t } = useTranslation();
  const label = useWhenLabel();
  const invalidate = useInvalidatePosts();
  const [busy, setBusy] = useState<string>();
  const [editing, setEditing] = useState<ScheduledPost>();

  const run = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await work();
      return true;
    } catch (e) {
      toast({ tone: 'error', title: errorText(e) });
      return false;
    } finally {
      invalidate();
      setBusy(undefined);
    }
  };

  const approve = (p: ScheduledPost) => run(p.id, () => api.posts.approve(p.id).then(() => toast({ tone: 'success', title: t('main.posts.approved', { when: label(p.scheduledAt) }) })));
  const remove = (p: ScheduledPost) =>
    run(p.id, () =>
      api.posts.reject(p.id).then(() =>
        toast({
          tone: 'info',
          title: t(p.status === 'pending' ? 'main.posts.rejected' : 'main.posts.removed'),
          actionLabel: t('common.undo'),
          onAction: () => void run(p.id, () => api.posts.restore(p)),
        }),
      ),
    );
  /** Failed goes out again now; missed gets the next good time. */
  const again = (p: ScheduledPost) =>
    run(p.id, async () => {
      if (p.status === 'failed') {
        await api.posts.retry(p.id);
        toast({ tone: 'success', title: t('main.posts.retried') });
      } else {
        const r = await api.posts.reschedule(p.id);
        toast({ tone: 'success', title: t('main.posts.rescheduled', { when: label(r.scheduledAt) }) });
      }
    });
  /** A draft becomes a scheduled post at its own time, or opens the editor when that time has passed. */
  const schedule = (p: ScheduledPost) => {
    if (new Date(p.scheduledAt).getTime() <= Date.now()) {
      setEditing(p);
      return Promise.resolve(false);
    }
    return run(p.id, () => api.posts.update(p.id, { status: 'scheduled' }).then(() => toast({ tone: 'success', title: t('main.posts.approved', { when: label(p.scheduledAt) }) })));
  };

  return {
    busy,
    approve,
    remove,
    again,
    schedule,
    edit: setEditing,
    editor: <PostEditor open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)} post={editing} />,
  };
}
export type PostActions = ReturnType<typeof usePostActions>;

/** The one main action a post needs in its state (approve, schedule, try again), or nothing. */
export function MainAction({ post: p, actions: a, size = 'sm', block }: { post: ScheduledPost; actions: PostActions; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  const { t } = useTranslation();
  const props = { size, block, loading: a.busy === p.id };
  if (p.status === 'pending')
    return (
      <Button {...props} onClick={() => void a.approve(p)}>
        <Check className="size-4" aria-hidden />
        {t('main.posts.approve')}
      </Button>
    );
  if (p.status === 'draft')
    return (
      <Button {...props} variant="secondary" onClick={() => void a.schedule(p)}>
        <Send className="rtl-flip size-4" aria-hidden />
        {t('main.posts.schedule')}
      </Button>
    );
  if (p.status === 'failed' || p.status === 'missed')
    return (
      <Button {...props} onClick={() => void a.again(p)}>
        <RotateCcw className="size-4" aria-hidden />
        {t(p.status === 'failed' ? 'main.posts.retry' : 'main.posts.newTime')}
      </Button>
    );
  return null;
}

export function PostMenu({ post: p, actions: a, className, trigger }: { post: ScheduledPost; actions: PostActions; className?: string; trigger?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        {trigger ?? (
          <Button variant="ghost" size="icon-sm" className={className} aria-label={t('main.posts.more')}>
            <MoreHorizontal className="size-5" aria-hidden />
          </Button>
        )}
      </DropdownTrigger>
      <DropdownContent>
        <DropdownItem onSelect={() => a.edit(p)}>
          <Pencil className="size-4" aria-hidden />
          {t(p.status === 'published' ? 'main.posts.open' : 'main.posts.edit')}
        </DropdownItem>
        {p.status !== 'published' && (
          <>
            <DropdownSeparator />
            <DropdownItem destructive onSelect={() => void a.remove(p)}>
              <Trash2 className="size-4" aria-hidden />
              {t(p.status === 'pending' ? 'main.posts.reject' : 'main.posts.remove')}
            </DropdownItem>
          </>
        )}
      </DropdownContent>
    </DropdownMenu>
  );
}

export function whyKey(p: ScheduledPost) {
  if (p.failReason && ['paused', 'unknown_outcome', 'not_connected'].includes(p.failReason)) return `scheduler.queue.reasonHints.${p.failReason}`;
  return p.status === 'missed' ? 'scheduler.queue.missedHint' : 'scheduler.queue.failedHint';
}
