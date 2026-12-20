import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DataTable, HBarChart } from '@/components/charts/Charts';
import {
  ArrowRight, BarChart3, CalendarClock, CalendarHeart, Check, CheckCircle2, Circle, Clock, Coins, FileUp, Image, Inbox, Lightbulb,
  MessageCircle, Palette, PenSquare, Pencil, PlugZap, Rocket, Send, ShieldAlert, Sparkles, Swords, Table2, X,
} from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatNumber, formatPercent, formatRelativeDays, formatTime, type Lang } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useBrandKit } from '@/api/hooks';
import type { Credits, DashboardSummary, DataInsight, Occasion, ScheduledPost, Suggestion } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatCard } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Textarea } from '@/components/ui/Input';
import { Meter } from '@/components/ui/Meter';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { toast } from '@/stores/toast';
import { BrandLogo } from '@/features/onboarding/BrandLogo';

const DAY = 24 * 60 * 60 * 1000;

function useLang() {
  const { i18n } = useTranslation();
  return i18n.language as Lang;
}

/** "Tomorrow, 5:00 PM" style label. */
export function useWhen() {
  const { t } = useTranslation();
  const lang = useLang();
  return (iso: string) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const d = new Date(iso);
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - start.getTime()) / DAY);
    const day = Math.abs(days) <= 1 ? formatRelativeDays(days, lang) : formatDate(d, lang, { weekday: 'long', day: 'numeric', month: 'short' });
    return t('dashboard.approvals.when', { day, time: formatTime(d, lang) });
  };
}

/** Section card with a title row; `action` sits at the inline end. */
function Widget({ title, description, action, children, className, titleId }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string; titleId: string }) {
  return (
    <section aria-labelledby={titleId} className={cn('@container flex flex-col rounded-lg border border-border bg-surface p-6 shadow-sm', className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold text-foreground">
            {title}
          </h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ForwardIcon() {
  return <ArrowRight className="rtl-flip size-4" aria-hidden />;
}

// ---------- Quick actions ----------

export function QuickActions() {
  const { t } = useTranslation();
  const items = [
    { key: 'post', to: '/app/content', icon: PenSquare },
    { key: 'image', to: '/app/images', icon: Image },
    { key: 'upload', to: '/app/analyst', icon: FileUp },
    { key: 'campaign', to: '/app/occasions', icon: CalendarHeart },
  ];
  return (
    <nav aria-label={t('dashboard.quickActions.label')}>
      <ul className="grid grid-cols-2 gap-2 @xl:flex @xl:flex-wrap">
        {items.map(({ key, to, icon: Icon }) => (
          <li key={key}>
            <Button asChild variant="secondary" className="w-full @xl:w-auto">
              <Link to={to}>
                <Icon className="size-4" aria-hidden />
                {t(`dashboard.quickActions.${key}`)}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ---------- Stats ----------

export function StatsRow({ summary, credits }: { summary: DashboardSummary; credits?: Credits }) {
  const { t } = useTranslation();
  const lang = useLang();
  const left = credits ? credits.total - credits.used : 0;
  const low = credits ? left / credits.total <= 0.1 : false;
  return (
    <section aria-label={t('dashboard.stats.label')} className="grid grid-cols-2 gap-3 @xl:gap-4 @5xl:grid-cols-4">
      <StatCard
        label={t('dashboard.stats.scheduled')}
        value={summary.stats.scheduledPosts}
        icon={<CalendarClock className="size-5" />}
        delta={summary.trends.scheduledPosts}
        deltaLabel={t('dashboard.stats.vsLastWeek')}
        to="/app/scheduler"
        linkLabel={t('dashboard.stats.open', { name: t('dashboard.stats.scheduled') })}
      />
      <StatCard
        label={t('dashboard.stats.pending')}
        value={summary.stats.pendingApprovals}
        icon={<Clock className="size-5" />}
        to="#approvals"
        linkLabel={t('dashboard.stats.open', { name: t('dashboard.stats.pending') })}
      />
      <StatCard
        label={t('dashboard.stats.messages')}
        value={summary.stats.newMessages}
        icon={<MessageCircle className="size-5" />}
        delta={summary.trends.newMessages}
        deltaLabel={t('dashboard.stats.vsLastWeek')}
        to="/app/inbox"
        linkLabel={t('dashboard.stats.open', { name: t('dashboard.stats.messages') })}
      />
      <StatCard
        label={t('dashboard.stats.credits')}
        value={left}
        icon={<Coins className="size-5" />}
        to="/app/settings?tab=billing"
        linkLabel={t('dashboard.stats.open', { name: t('dashboard.stats.credits') })}
        hint={
          credits &&
          (low ? (
            <span className="font-medium text-danger">{t('dashboard.stats.creditsLow')}</span>
          ) : (
            t('dashboard.stats.creditsOf', { total: formatNumber(credits.total, lang), date: formatDate(credits.renewsAt, lang, { day: 'numeric', month: 'short' }) })
          ))
        }
      />
    </section>
  );
}

// ---------- Pending approvals ----------

function PostThumb() {
  const { t } = useTranslation();
  const { data: brand } = useBrandKit();
  if (!brand) return <div className="size-16 shrink-0 rounded-md bg-surface-2" aria-hidden />;
  return (
    <BrandSurface colors={brand.colors} className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border border-border" style={{ background: 'var(--brand-secondary)' }}>
      <BrandLogo logo={brand.logo_url} name={brand.brand_name} alt={t('dashboard.approvals.previewAlt')} className="size-full p-2" />
    </BrandSurface>
  );
}

function EditPostDialog({ post, open, onOpenChange, onApprove }: { post: ScheduledPost; open: boolean; onOpenChange: (o: boolean) => void; onApprove: (p: ScheduledPost) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const [caption, setCaption] = useState(post.caption);
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: (text: string) => api.posts.updateCaption(post.id, text),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.posts }),
  });

  const submit = async (approve: boolean) => {
    const text = caption.trim();
    if (!text) return setError(t('dashboard.approvals.captionRequired'));
    await save.mutateAsync(text);
    onOpenChange(false);
    if (approve) onApprove({ ...post, caption: text });
    else toast({ tone: 'success', title: t('dashboard.approvals.saved') });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('dashboard.approvals.editTitle')}
      description={t('dashboard.approvals.editDescription')}
      footer={
        <>
          <Button variant="ghost" onClick={() => void submit(false)} disabled={save.isPending}>
            {t('common.save')}
          </Button>
          <Button onClick={() => void submit(true)} loading={save.isPending}>
            <Check className="size-4" aria-hidden />
            {t('dashboard.approvals.saveApprove')}
          </Button>
        </>
      }
    >
      <Field label={t('dashboard.approvals.caption')} error={error} help={t('dashboard.approvals.chars', { n: formatNumber(caption.length, lang) })}>
        {(a) => (
          <Textarea
            {...a}
            rows={5}
            dir="auto"
            autoFocus
            value={caption}
            onChange={(e) => {
              setCaption(e.target.value);
              setError(undefined);
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}

function ApprovalItem({ post, onApprove, onReject }: { post: ScheduledPost; onApprove: (p: ScheduledPost) => void; onReject: (p: ScheduledPost) => void }) {
  const { t } = useTranslation();
  const when = useWhen();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  // Show the toggle only when the caption is really cut at 2 lines.
  const textRef = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, post.caption]);
  const captionId = `caption-${post.id}`;

  return (
    <li className="flex flex-col gap-3 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0 @2xl:flex-row @2xl:items-start">
      <div className="flex min-w-0 flex-1 gap-3">
        <PostThumb />
        <div className="min-w-0 flex-1">
          <p ref={textRef} id={captionId} dir="auto" className={cn('text-foreground', !expanded && 'line-clamp-2')}>
            {post.caption}
          </p>
          {long && (
            <button type="button" className="mt-0.5 text-sm font-medium text-primary-text hover:underline" aria-expanded={expanded} aria-controls={captionId} onClick={() => setExpanded((e) => !e)}>
              {t(expanded ? 'common.showLess' : 'common.showMore')}
            </button>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Send className="rtl-flip size-3.5" aria-hidden />
              {t(`platforms.${post.platform}`)}
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="size-3.5" aria-hidden />
              {when(post.scheduledAt)}
            </span>
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 @md:ps-19 @2xl:ps-0">
        <Button size="sm" onClick={() => onApprove(post)} aria-describedby={captionId}>
          <Check className="size-4" aria-hidden />
          {t('common.approve')}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)} aria-describedby={captionId}>
          <Pencil className="size-4" aria-hidden />
          {t('common.edit')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onReject(post)} aria-describedby={captionId}>
          <X className="size-4" aria-hidden />
          {t('common.reject')}
        </Button>
      </div>
      {editing && <EditPostDialog post={post} open={editing} onOpenChange={setEditing} onApprove={onApprove} />}
    </li>
  );
}

export function PendingApprovals({ posts, className }: { posts: ScheduledPost[]; className?: string }) {
  const { t } = useTranslation();
  const when = useWhen();
  const queryClient = useQueryClient();
  const pending = posts.filter((p) => p.status === 'pending').sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.posts }), queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })]);
  // The list updates at once (optimistic); the server call follows.
  const patchList = (fn: (list: ScheduledPost[]) => ScheduledPost[]) => queryClient.setQueryData<ScheduledPost[]>(queryKeys.posts, (old) => fn(old ?? []));

  const approve = async (post: ScheduledPost) => {
    patchList((l) => l.map((p) => (p.id === post.id ? { ...p, caption: post.caption, status: 'scheduled' } : p)));
    await api.posts.approve(post.id);
    toast({ tone: 'success', title: t('dashboard.approvals.approved', { when: when(post.scheduledAt) }) });
    void refresh();
  };
  const reject = async (post: ScheduledPost) => {
    patchList((l) => l.filter((p) => p.id !== post.id));
    await api.posts.reject(post.id);
    void refresh();
    toast({
      tone: 'info',
      title: t('dashboard.approvals.rejected'),
      actionLabel: t('common.undo'),
      onAction: () => void api.posts.restore(post).then(refresh),
    });
  };

  return (
    <Widget
      titleId="approvals"
      title={t('dashboard.approvals.title')}
      description={t('dashboard.approvals.description')}
      className={className}
      action={
        <Button asChild variant="ghost" size="sm">
          <Link to="/app/scheduler">
            {t('dashboard.approvals.viewAll')}
            <ForwardIcon />
          </Link>
        </Button>
      }
    >
      {pending.length === 0 ? (
        <EmptyState icon={<Inbox className="size-6" />} title={t('dashboard.approvals.emptyTitle')} description={t('dashboard.approvals.emptyBody')} className="py-6" />
      ) : (
        <ul>
          {pending.map((p) => (
            <ApprovalItem key={p.id} post={p} onApprove={(x) => void approve(x)} onReject={(x) => void reject(x)} />
          ))}
        </ul>
      )}
    </Widget>
  );
}

// ---------- Upcoming occasion ----------

export function OccasionCard({ occasion, className }: { occasion?: Occasion; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (!occasion)
    return (
      <Widget titleId="occasion" title={t('dashboard.occasion.title')} className={className}>
        <EmptyState icon={<CalendarHeart className="size-6" />} title={t('dashboard.occasion.noneTitle')} description={t('dashboard.occasion.noneBody')} className="py-6" />
      </Widget>
    );

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(`${occasion.date}T00:00:00`).getTime() - today.getTime()) / DAY);
  const inWindow = days <= 14;
  const name = t(occasion.nameKey);

  return (
    <section aria-labelledby="occasion" className={cn('flex flex-col rounded-lg border border-border bg-primary-soft p-6', className)}>
      <h2 id="occasion" className="text-sm font-medium text-on-primary-soft">
        {t('dashboard.occasion.title')}
      </h2>
      <div className="mt-3 flex items-start gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-surface text-primary-text" aria-hidden>
          <CalendarHeart className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="font-heading text-xl font-bold text-foreground">{name}</p>
          <p className="text-sm text-muted-foreground">
            {formatDate(`${occasion.date}T00:00:00`, lang, { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge tone={inWindow ? 'accent' : 'neutral'} icon={<Clock className="size-3.5" />}>
          {formatRelativeDays(days, lang)}
        </Badge>
        <Badge>{t(`dashboard.occasion.types.${occasion.type}`)}</Badge>
        {inWindow && <Badge tone="success">{t('dashboard.occasion.ready')}</Badge>}
      </div>
      {occasion.sensitive && (
        <p className="mt-4 flex items-start gap-2 text-sm text-foreground">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          {t('dashboard.occasion.sensitive')}
        </p>
      )}
      <p className="mt-4 text-sm text-muted-foreground">{t('dashboard.occasion.window')}</p>
      <div className="mt-auto pt-5">
        <Button asChild block>
          <Link to={`/app/occasions?occasion=${occasion.id}`}>
            <Sparkles className="size-4" aria-hidden />
            {t('dashboard.occasion.prepare')}
          </Link>
        </Button>
      </div>
    </section>
  );
}

// ---------- Latest data insight ----------

export function InsightCard({ insight, className }: { insight: DataInsight | null; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [asTable, setAsTable] = useState(false);

  if (!insight)
    return (
      <Widget titleId="insight" title={t('dashboard.insight.title')} className={className}>
        <EmptyState
          icon={<BarChart3 className="size-6" />}
          title={t('dashboard.insight.emptyTitle')}
          description={t('dashboard.insight.emptyBody')}
          className="py-6"
          action={
            <Button asChild>
              <Link to="/app/analyst">
                <FileUp className="size-4" aria-hidden />
                {t('dashboard.insight.emptyAction')}
              </Link>
            </Button>
          }
        />
      </Widget>
    );

  const rows = [...insight.records].sort((a, b) => b.revenue - a.revenue);
  const total = insight.revenueTotal ?? rows.reduce((s, r) => s + r.revenue, 0);
  const top = rows[0];

  return (
    <Widget
      titleId="insight"
      title={t('dashboard.insight.title')}
      className={className}
      action={
        <Button variant="ghost" size="sm" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
          {asTable ? <BarChart3 className="size-4" aria-hidden /> : <Table2 className="size-4" aria-hidden />}
          {t(asTable ? 'dashboard.insight.showChart' : 'dashboard.insight.showTable')}
        </Button>
      }
    >
      <p className="-mt-3 mb-3 text-sm text-muted-foreground">
        <Trans
          i18nKey="dashboard.insight.from"
          values={{ file: insight.fileName, date: formatDate(insight.analyzedAt, lang, { day: 'numeric', month: 'short' }) }}
          components={{ file: <span className="ltr-run" /> }}
        />
      </p>
      <p className="mb-4 flex items-start gap-2 rounded-md bg-accent-soft p-3 text-foreground">
        <Lightbulb className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden />
        <span>
          <Trans
            i18nKey="dashboard.insight.summary"
            values={{ product: top.product, share: formatPercent(top.revenue / total, lang) }}
            components={{ b: <strong className="font-semibold" /> }}
          />
        </span>
      </p>

      {asTable ? (
        <DataTable
          caption={t('dashboard.insight.chartLabel')}
          columns={[t('dashboard.insight.product'), t('dashboard.insight.units'), t('dashboard.insight.revenue')]}
          rows={rows.map((r) => [r.product, formatNumber(r.units, lang), formatCurrency(r.revenue, lang)])}
        />
      ) : (
        <figure aria-label={t('dashboard.insight.chartLabel')}>
          <HBarChart data={rows.map((r) => ({ label: r.product, value: r.revenue }))} format="currency" seriesName={t('dashboard.insight.revenue')} />
        </figure>
      )}
      <div className="mt-4">
        <Button asChild variant="ghost" size="sm" className="-ms-3">
          <Link to="/app/analyst">
            {t('dashboard.insight.open')}
            <ForwardIcon />
          </Link>
        </Button>
      </div>
    </Widget>
  );
}

// ---------- NEXA suggestions ----------

const suggestionIcon: Record<Suggestion['kind'], typeof Sparkles> = {
  post_top_product: PenSquare,
  best_time: Clock,
  occasion: CalendarHeart,
  first_post: Rocket,
  connect_telegram: PlugZap,
};

export function SuggestionsCard({ suggestions, className }: { suggestions: Suggestion[]; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();

  const params = (s: Suggestion) => {
    if (s.kind === 'best_time') {
      // Next date that falls on the given weekday (0 = Sunday), used only to name the day.
      const d = new Date();
      d.setDate(d.getDate() + ((Number(s.params.day) - d.getDay() + 7) % 7));
      d.setHours(Number(s.params.hour), 0, 0, 0);
      return { day: formatDate(d, lang, { weekday: 'long' }), time: formatTime(d, lang) };
    }
    if (s.kind === 'occasion') return { occasion: t(String(s.params.occasion)) };
    return s.params;
  };

  return (
    <Widget titleId="suggestions" title={t('dashboard.suggestions.title')} className={className}>
      <p className="-mt-2 mb-3 inline-flex items-center gap-1.5 text-sm text-accent-text">
        <Sparkles className="size-4" aria-hidden />
        {t('common.aiContext')}
      </p>
      <ul className="flex flex-col gap-3">
        {suggestions.map((s) => {
          const Icon = suggestionIcon[s.kind];
          return (
            <li key={s.id} className="flex flex-col gap-2 rounded-md border border-border p-4">
              <p className="flex items-start gap-2 text-foreground">
                <Icon className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden />
                <span>{t(`dashboard.suggestions.${s.kind}`, params(s))}</span>
              </p>
              <Button asChild variant="ghost" size="sm" className="self-start ps-7">
                <Link to={s.href}>
                  {t(`dashboard.suggestions.actions.${s.kind}`)}
                  <ForwardIcon />
                </Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </Widget>
  );
}

// ---------- New account: setup checklist ----------

const setupItems: { key: keyof DashboardSummary['setup']; to: string; icon: typeof Sparkles }[] = [
  { key: 'brandKit', to: '/app/brand', icon: Palette },
  { key: 'telegram', to: '/app/integrations', icon: PlugZap },
  { key: 'dataFile', to: '/app/analyst', icon: FileUp },
  { key: 'firstPost', to: '/app/content', icon: PenSquare },
  { key: 'autopilot', to: '/app/scheduler', icon: Rocket },
  { key: 'competitors', to: '/app/competitors', icon: Swords },
];

export function SetupChecklist({ setup, className }: { setup: DashboardSummary['setup']; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const done = setupItems.filter((i) => setup[i.key]).length;
  // Unfinished steps first, so the next action is always on top.
  const ordered = [...setupItems].sort((a, b) => Number(setup[a.key]) - Number(setup[b.key]));

  return (
    <Widget titleId="setup" title={t('dashboard.setup.title')} description={t('dashboard.setup.description')} className={className}>
      <Meter
        className="mb-5"
        value={done}
        max={setupItems.length}
        label={t('dashboard.setup.title')}
        valueText={t('dashboard.setup.progress', { done: formatNumber(done, lang), total: formatNumber(setupItems.length, lang) })}
      />
      <ul className="flex flex-col">
        {ordered.map(({ key, to, icon: Icon }) => {
          const isDone = setup[key];
          return (
            <li key={key} className="flex items-center gap-3 border-b border-border py-3 last:border-b-0">
              {isDone ? <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden /> : <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
              <span className={cn('grid size-9 shrink-0 place-items-center rounded-md', isDone ? 'bg-surface-2 text-muted-foreground' : 'bg-primary-soft text-on-primary-soft')} aria-hidden>
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('font-medium', isDone ? 'text-muted-foreground line-through' : 'text-foreground')}>{t(`dashboard.setup.items.${key}.title`)}</p>
                {!isDone && <p className="text-sm text-muted-foreground">{t(`dashboard.setup.items.${key}.body`)}</p>}
              </div>
              {isDone ? (
                <span className="text-sm text-success">{t('dashboard.setup.done')}</span>
              ) : (
                <Button asChild size="sm" variant="secondary">
                  <Link to={to}>{t(`dashboard.setup.items.${key}.action`)}</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Widget>
  );
}

