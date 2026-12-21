import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, CalendarClock, Check, CheckCheck, CheckCircle2, Clock, Inbox, MoreHorizontal, Pencil, PlugZap, Plus, RotateCcw, Send, Trash2, X, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber, formatTime } from '@/lib/format';
import { api } from '@/api/client';
import { ApiError } from '@/api/http';
import { useAutopilot, usePosts, useTelegramConnected } from '@/api/hooks';
import type { ScheduledPost } from '@/api/types';
import { statusMap } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CalendarView, type CalendarEvent } from '@/components/ui/CalendarView';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { useWhen } from '@/features/dashboard/widgets';
import { AutopilotPanel } from './AutopilotPanel';
import { PostEditor, useInvalidatePosts } from './PostEditor';
import { byTime, logStatuses, PlatformIcon, PostMeta, PostThumb, queueStatuses } from './parts';

type Tab = 'calendar' | 'queue' | 'approvals' | 'log';
const tabs: Tab[] = ['queue', 'calendar', 'approvals', 'log'];

export default function SchedulerPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [params, setParams] = useSearchParams();
  const tab = (tabs.includes(params.get('tab') as Tab) ? params.get('tab') : 'queue') as Tab;
  const setTab = (v: string) => setParams(v === 'queue' ? {} : { tab: v }, { replace: true });
  const posts = usePosts();
  const autopilot = useAutopilot();
  const telegram = useTelegramConnected();
  const [editing, setEditing] = useState<{ post?: ScheduledPost } | null>(null);
  const invalidate = useInvalidatePosts();

  const all = useMemo(() => [...(posts.data ?? [])].sort(byTime), [posts.data]);
  const pending = all.filter((p) => p.status === 'pending');

  // ?post=<id> (the "edit" link in the owner's Telegram approval message) opens that post in the editor once.
  const linkedPost = params.get('post');
  useEffect(() => {
    if (!linkedPost || !posts.data) return;
    const post = posts.data.find((p) => p.id === linkedPost);
    if (post) setEditing({ post });
    const next = new URLSearchParams(params);
    next.delete('post');
    setParams(next, { replace: true });
  }, [linkedPost, posts.data, params, setParams]);

  const resume = async () => {
    if (!autopilot.data) return;
    await api.autopilot.update({ ...autopilot.data, paused: false });
    void autopilot.refetch();
    invalidate();
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground md:text-3xl">{t('scheduler.title')}</h1>
          <p className="mt-1 text-muted-foreground">{t('scheduler.description')}</p>
        </div>
        <Button onClick={() => setEditing({})}>
          <Plus className="size-5" aria-hidden />
          {t('scheduler.newPost')}
        </Button>
      </header>

      {telegram.data === false && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-warning-soft p-4 text-on-warning-soft">
          <PlugZap className="size-5 shrink-0" aria-hidden />
          <p className="flex-1">{t('scheduler.notConnected')}</p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/app/integrations">{t('scheduler.connect')}</Link>
          </Button>
        </div>
      )}

      {autopilot.data?.paused && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-warning-soft p-4 text-on-warning-soft">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <p className="flex-1">{t('scheduler.autopilot.pausedBanner')}</p>
          <Button variant="secondary" size="sm" onClick={() => void resume()}>
            {t('scheduler.autopilot.resume')}
          </Button>
        </div>
      )}

      <AutopilotPanel onShowApprovals={() => setTab('approvals')} />

      <Tabs value={tab} onValueChange={setTab}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList>
            <TabsTrigger value="queue">{t('scheduler.tabs.queue')}</TabsTrigger>
            <TabsTrigger value="calendar">{t('scheduler.tabs.calendar')}</TabsTrigger>
            <TabsTrigger value="approvals" className="gap-2">
              {t('scheduler.tabs.approvals')}
              {pending.length > 0 && (
                <span className="tabular grid min-w-5 place-items-center rounded-full bg-warning-soft px-1.5 text-xs font-semibold text-on-warning-soft">{formatNumber(pending.length, lang)}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="log">{t('scheduler.tabs.log')}</TabsTrigger>
          </TabsList>
        </div>

        {posts.isLoading ? (
          <div className="mt-4">
            <SkeletonList rows={4} />
          </div>
        ) : (
          <>
            <TabsContent value="queue" className="mt-4">
              <QueueView posts={all} onEdit={(post) => setEditing({ post })} onNew={() => setEditing({})} />
            </TabsContent>
            <TabsContent value="calendar" className="mt-4">
              <CalendarTab posts={all} onOpen={(post) => setEditing({ post })} />
            </TabsContent>
            <TabsContent value="approvals" className="mt-4">
              <ApprovalsView posts={pending} onEdit={(post) => setEditing({ post })} />
            </TabsContent>
            <TabsContent value="log" className="mt-4">
              <LogView posts={all.filter((p) => logStatuses.includes(p.status)).reverse()} />
            </TabsContent>
          </>
        )}
      </Tabs>

      <PostEditor open={!!editing} onOpenChange={(o) => !o && setEditing(null)} post={editing?.post} />
    </div>
  );
}

/** Delete with an undo in the toast. */
function useRemove() {
  const { t } = useTranslation();
  const invalidate = useInvalidatePosts();
  return async (post: ScheduledPost, title = t('scheduler.queue.removed')) => {
    await api.posts.reject(post.id);
    invalidate();
    toast({
      tone: 'info',
      title,
      actionLabel: t('common.undo'),
      onAction: () => void api.posts.restore(post).then(invalidate),
    });
  };
}

function PostRow({ post, actions, lead }: { post: ScheduledPost; actions: React.ReactNode; lead?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 gap-3">
        {lead}
        <PostThumb post={post} />
        <div className="min-w-0 flex-1">
          <p dir="auto" className="line-clamp-2 text-foreground" title={post.caption}>
            {post.caption}
          </p>
          <div className="mt-2">
            <PostMeta post={post} />
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div>
    </li>
  );
}

function QueueView({ posts, onEdit, onNew }: { posts: ScheduledPost[]; onEdit: (p: ScheduledPost) => void; onNew: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const when = useWhen();
  const invalidate = useInvalidatePosts();
  const remove = useRemove();
  const [busy, setBusy] = useState<string>();

  const upcoming = posts.filter((p) => queueStatuses.includes(p.status));
  // Missed and failed posts from the last two weeks still need a decision.
  const recent = Date.now() - 14 * 86400000;
  const attention = posts.filter((p) => (p.status === 'missed' || p.status === 'failed') && new Date(p.scheduledAt).getTime() > recent);

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      invalidate();
    } catch (e) {
      // The server says why in the owner's language (paused, already published, changed meanwhile).
      if (!(e instanceof ApiError)) throw e;
      toast({ tone: 'error', title: e.message });
      invalidate();
    } finally {
      setBusy(undefined);
    }
  };

  // Group upcoming posts by day.
  const groups = upcoming.reduce<{ key: string; label: string; items: ScheduledPost[] }[]>((acc, p) => {
    const d = new Date(p.scheduledAt);
    const key = d.toDateString();
    const last = acc[acc.length - 1];
    if (last?.key === key) last.items.push(p);
    else acc.push({ key, label: formatDate(d, lang, { weekday: 'long', day: 'numeric', month: 'long' }), items: [p] });
    return acc;
  }, []);

  return (
    <div className="flex flex-col gap-6">
      {attention.length > 0 && (
        <section aria-labelledby="attention-title">
          <Card className="border-danger/40 p-0">
            <div className="flex items-center gap-2 border-b border-border p-4">
              <AlertTriangle className="size-5 text-danger" aria-hidden />
              <div>
                <h2 id="attention-title" className="font-semibold text-foreground">
                  {t('scheduler.queue.attention')}
                </h2>
                <p className="text-sm text-muted-foreground">{t('scheduler.queue.attentionBody')}</p>
              </div>
            </div>
            <ul className="divide-y divide-border">
              {attention.map((p) => (
                <PostRow
                  key={p.id}
                  post={p}
                  actions={
                    <>
                      <p className="w-full text-sm text-muted-foreground sm:w-auto sm:max-w-48">{p.failReason && ['paused', 'unknown_outcome', 'not_connected'].includes(p.failReason) ? t(`scheduler.queue.reasonHints.${p.failReason}`) : p.status === 'missed' ? t('scheduler.queue.missedHint') : t('scheduler.queue.failedHint')}</p>
                      {p.status === 'missed' ? (
                        <Button
                          size="sm"
                          loading={busy === p.id}
                          onClick={() =>
                            void run(p.id, async () => {
                              const r = await api.posts.reschedule(p.id);
                              toast({ tone: 'success', title: t('scheduler.queue.rescheduled', { when: when(r.scheduledAt) }) });
                            })
                          }
                        >
                          <RotateCcw className="size-4" aria-hidden />
                          {t('scheduler.queue.reschedule')}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          loading={busy === p.id}
                          onClick={() =>
                            void run(p.id, async () => {
                              await api.posts.retry(p.id);
                              toast({ tone: 'success', title: t('scheduler.queue.retried') });
                            })
                          }
                        >
                          <Send className="rtl-flip size-4" aria-hidden />
                          {t('scheduler.queue.retry')}
                        </Button>
                      )}
                      <Button variant="ghost" size="icon-sm" aria-label={t('scheduler.queue.edit')} onClick={() => onEdit(p)}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('scheduler.queue.remove')} onClick={() => void remove(p)}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </>
                  }
                />
              ))}
            </ul>
          </Card>
        </section>
      )}

      <section aria-labelledby="upcoming-title" className="flex flex-col gap-3">
        <h2 id="upcoming-title" className="text-lg font-semibold text-foreground">
          {t('scheduler.queue.upcoming')}
        </h2>
        {upcoming.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="size-6" />}
            title={t('scheduler.queue.emptyTitle')}
            description={t('scheduler.queue.emptyBody')}
            action={
              <Button onClick={onNew}>
                <Plus className="size-5" aria-hidden />
                {t('scheduler.newPost')}
              </Button>
            }
          />
        ) : (
          <Card className="p-0">
            {groups.map((g) => (
              <div key={g.key}>
                <h3 className="border-b border-border bg-surface-2 px-4 py-2 text-sm font-semibold text-muted-foreground">{g.label}</h3>
                <ul className="divide-y divide-border border-b border-border last:border-b-0">
                  {g.items.map((p) => {
                    const i = upcoming.indexOf(p);
                    return (
                      <PostRow
                        key={p.id}
                        post={p}
                        actions={
                          <>
                            {p.status === 'pending' && (
                              <Button
                                size="sm"
                                loading={busy === p.id}
                                onClick={() =>
                                  void run(p.id, async () => {
                                    await api.posts.approve(p.id);
                                    toast({ tone: 'success', title: t('scheduler.queue.approved') });
                                  })
                                }
                              >
                                <Check className="size-4" aria-hidden />
                                {t('scheduler.queue.approve')}
                              </Button>
                            )}
                            <Button variant="secondary" size="sm" onClick={() => onEdit(p)}>
                              <Pencil className="size-4" aria-hidden />
                              {t('scheduler.queue.edit')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('scheduler.queue.moveUp')}
                              disabled={i === 0}
                              onClick={() => void run(p.id, () => api.posts.move(p.id, -1).then(() => toast({ tone: 'info', title: t('scheduler.queue.moved') })))}
                            >
                              <ArrowUp className="size-4" aria-hidden />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('scheduler.queue.moveDown')}
                              disabled={i === upcoming.length - 1}
                              onClick={() => void run(p.id, () => api.posts.move(p.id, 1).then(() => toast({ tone: 'info', title: t('scheduler.queue.moved') })))}
                            >
                              <ArrowDown className="size-4" aria-hidden />
                            </Button>
                            <DropdownMenu>
                              <DropdownTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={t('scheduler.queue.postActions')}>
                                  <MoreHorizontal className="size-4" aria-hidden />
                                </Button>
                              </DropdownTrigger>
                              <DropdownContent>
                                <DropdownItem destructive onSelect={() => void remove(p)}>
                                  <Trash2 className="size-4" aria-hidden />
                                  {t('scheduler.queue.remove')}
                                </DropdownItem>
                              </DropdownContent>
                            </DropdownMenu>
                          </>
                        }
                      />
                    );
                  })}
                </ul>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}

function ApprovalsView({ posts, onEdit }: { posts: ScheduledPost[]; onEdit: (p: ScheduledPost) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const when = useWhen();
  const invalidate = useInvalidatePosts();
  const remove = useRemove();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<string>();
  const live = selected.filter((id) => posts.some((p) => p.id === id));

  if (!posts.length) {
    return <EmptyState icon={<Inbox className="size-6" />} title={t('scheduler.approvals.emptyTitle')} description={t('scheduler.approvals.emptyBody')} />;
  }

  const approve = async (ids: string[]) => {
    setBusy(ids.length > 1 ? 'bulk' : ids[0]);
    try {
      await api.posts.approveMany(ids);
      invalidate();
      setSelected((s) => s.filter((id) => !ids.includes(id)));
      toast({ tone: 'success', title: ids.length > 1 ? t('scheduler.approvals.approvedMany', { n: formatNumber(ids.length, lang) }) : t('scheduler.queue.approved') });
    } finally {
      setBusy(undefined);
    }
  };

  const allChecked = live.length === posts.length;

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <Checkbox label={t('scheduler.approvals.selectAll')} checked={allChecked} onCheckedChange={(v) => setSelected(v ? posts.map((p) => p.id) : [])} />
        <Button size="sm" disabled={!live.length} loading={busy === 'bulk'} onClick={() => void approve(live)}>
          <CheckCheck className="size-4" aria-hidden />
          {t('scheduler.approvals.approveSelected', { n: formatNumber(live.length, lang) })}
        </Button>
      </div>
      <ul className="divide-y divide-border">
        {posts.map((p) => (
          <PostRow
            key={p.id}
            post={p}
            lead={
              <Checkbox
                label={t('scheduler.approvals.select', { caption: p.caption.length > 40 ? `${p.caption.slice(0, 40)}…` : p.caption })}
                hideLabel
                className="-mt-2.5"
                checked={live.includes(p.id)}
                onCheckedChange={(v) => setSelected((s) => (v ? [...s, p.id] : s.filter((x) => x !== p.id)))}
              />
            }
            actions={
              <>
                <p className="flex w-full items-center gap-1 text-sm text-on-warning-soft sm:w-auto">
                  <Clock className="size-4" aria-hidden />
                  {t('scheduler.approvals.deadline', { when: when(p.scheduledAt) })}
                </p>
                <Button size="sm" loading={busy === p.id} onClick={() => void approve([p.id])}>
                  <Check className="size-4" aria-hidden />
                  {t('scheduler.queue.approve')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onEdit(p)}>
                  <Pencil className="size-4" aria-hidden />
                  {t('scheduler.queue.edit')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void remove(p, t('scheduler.approvals.rejected'))}>
                  <X className="size-4" aria-hidden />
                  {t('scheduler.approvals.reject')}
                </Button>
              </>
            }
          />
        ))}
      </ul>
    </Card>
  );
}

function CalendarTab({ posts, onOpen }: { posts: ScheduledPost[]; onOpen: (p: ScheduledPost) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const events = posts.map((p) => {
    const { tone, Icon } = statusMap[p.status];
    return {
      id: p.id,
      date: p.scheduledAt,
      label: p.caption,
      tone: tone as CalendarEvent['tone'],
      icon: (
        <>
          <PlatformIcon platform={p.platform} className="size-3" />
          <Icon className="size-3" />
        </>
      ),
      description: `${formatTime(p.scheduledAt, lang)} · ${t(`status.${p.status}`)} · ${t(`platforms.${p.platform}`)} · ${p.caption}`,
    };
  });
  return <CalendarView events={events} weekStartsOn={6} onSelectEvent={(id) => { const p = posts.find((x) => x.id === id); if (p) onOpen(p); }} />;
}

const logIcon = { published: CheckCircle2, failed: XCircle, missed: Clock } as const;
const logTone = { published: 'bg-success-soft text-on-success-soft', failed: 'bg-danger-soft text-on-danger-soft', missed: 'bg-danger-soft text-on-danger-soft' } as const;

function LogView({ posts }: { posts: ScheduledPost[] }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (!posts.length) return <EmptyState icon={<Send className="rtl-flip size-6" />} title={t('scheduler.log.emptyTitle')} description={t('scheduler.log.emptyBody')} />;
  return (
    <Card>
      <h2 className="sr-only">{t('scheduler.log.title')}</h2>
      <ol className="relative flex flex-col gap-5 before:absolute before:inset-y-2 before:start-4 before:w-px before:bg-border">
        {posts.map((p) => {
          const status = p.status as keyof typeof logIcon;
          const Icon = logIcon[status];
          const d = new Date(p.scheduledAt);
          return (
            <li key={p.id} className="relative flex gap-4">
              <span className={cn('z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-surface', logTone[status])} aria-hidden>
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{status === 'missed' ? t('scheduler.log.missed') : t(`scheduler.log.${status}`, { platform: t(`platforms.${p.platform}`) })}</p>
                <time dateTime={p.scheduledAt} className="tabular text-sm text-muted-foreground">
                  {formatDate(d, lang, { weekday: 'long', day: 'numeric', month: 'long' })} · {formatTime(d, lang)}
                </time>
                <p dir="auto" className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                  {p.caption}
                </p>
              </div>
              <PostThumb post={p} className="size-12" />
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
