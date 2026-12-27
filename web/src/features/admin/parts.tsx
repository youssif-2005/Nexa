import type { ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber, formatTime, formatUsd, type Lang } from '@/lib/format';
import type { AdminActionRow, Period, PlanId } from '@/api/admin';
import { ApiError } from '@/api/http';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { Logo } from '@/components/layout/Logo';
import { SettingsButtons } from '@/features/marketing/MarketingLayout';
import { toast } from '@/stores/toast';

/** Language-aware formatters, bound once per component. */
export function useFormat() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  return {
    num: (v: number) => formatNumber(v, lang),
    usd: (v: number) => formatUsd(v),
    date: (iso: string) => formatDate(iso, lang),
    day: (iso: string) => formatDate(`${iso}T12:00:00`, lang, { day: 'numeric', month: 'short' }),
    dateTime: (iso: string) => `${formatDate(iso, lang)}، ${formatTime(iso, lang)}`.replace('،', lang === 'ar' ? '،' : ','),
    plan: (p: PlanId) => t(`admin.plans.${p}`),
  };
}

/** Signed-out admin pages: one centered card, clearly not the customer sign-in. */
export function AdminAuthLayout() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex h-[var(--topbar-height)] items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Logo to="/" />
          <Badge tone="primary" className="max-sm:hidden">{t('admin.badge')}</Badge>
        </div>
        <div className="flex items-center gap-1">
          <SettingsButtons />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 items-start justify-center px-4 py-8 outline-none sm:py-16">
        <Card className="w-full max-w-[440px] p-6 sm:p-8">
          <Outlet />
        </Card>
      </main>
    </div>
  );
}

const PERIODS: Period[] = [7, 30, 90];

/** The period lives in the URL, so a refresh or a shared link keeps it. */
export function usePeriod(): [Period, ReactNode] {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('days')) as Period;
  const days = PERIODS.includes(asked) ? asked : 30;
  const picker = (
    <Tabs value={String(days)} onValueChange={(v) => setParams({ days: v }, { replace: true })}>
      <TabsList aria-label={t('admin.period.label')}>
        {PERIODS.map((p) => (
          <TabsTrigger key={p} value={String(p)}>
            {t(`admin.period.${p}`)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
  return [days, picker];
}

interface StatProps {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
  to?: string;
  linkLabel?: string;
}

export function Stat({ label, value, hint, icon, to, linkLabel }: StatProps) {
  return (
    <Card className={cn('relative flex flex-col gap-2 p-5', to && 'transition-colors hover:border-primary has-[a:focus-visible]:outline has-[a:focus-visible]:outline-[length:var(--focus-ring-width)] has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring')}>
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
        {to ? (
          <Link to={to} aria-label={linkLabel} className="outline-none after:absolute after:inset-0 after:rounded-lg">
            {label}
          </Link>
        ) : (
          <span>{label}</span>
        )}
        {icon && <span aria-hidden>{icon}</span>}
      </div>
      <span className="tabular font-heading text-2xl font-bold text-foreground sm:text-3xl">
        <bdi>{value}</bdi>
      </span>
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
    </Card>
  );
}

/** Label and value rows. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="flex flex-col divide-y divide-border">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-4 py-2.5">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="tabular min-w-0 break-words text-end font-medium text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A translated name when there is one, otherwise the raw id in the mono font. */
export function Named({ scope, id }: { scope: 'tasks' | 'problems.jobs' | 'problems.errors'; id: string }) {
  const { t, i18n } = useTranslation();
  const [base, detail] = id.split(':'); // errors may carry a detail: "image_quota:quota_429"
  const key = `admin.${scope}.${base}`;
  return i18n.exists(key) ? <span title={detail}>{t(key)}</span> : <code className="ltr-run font-mono text-sm">{id}</code>;
}

export function useErrorMessage() {
  const { t } = useTranslation();
  return (e: unknown) => (e instanceof ApiError && e.code !== 'network' && e.message !== e.code ? e.message : t('auth.errors.network'));
}

/** Runs an admin change, then refreshes every admin page's data. */
export function useAdminMutation<A, R>(run: (arg: A) => Promise<R>, onDone?: (result: R, arg: A) => void) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const message = useErrorMessage();
  return useMutation({
    mutationFn: run,
    onSuccess: (result, arg) => {
      void client.invalidateQueries({ queryKey: ['admin'], predicate: (q) => q.queryKey[1] !== 'me' });
      onDone?.(result, arg);
    },
    onError: (e) => toast({ tone: 'error', title: t('admin.common.saveFailed'), description: message(e) }),
  });
}

/** One log line in words. */
export function ActionText({ row }: { row: AdminActionRow }) {
  const { t } = useTranslation();
  const f = useFormat();
  const d = row.details;
  const target = row.target ?? '';
  let text: string;
  if (row.action === 'site') {
    const camel = String(d.setting).replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
    text = t(`admin.log.actions.${d.on ? 'siteOn' : 'siteOff'}`, { setting: t(`admin.site.${camel}`) });
  } else if (row.action === 'plan') {
    text = t('admin.log.actions.plan', { target, before: f.plan(d.before as PlanId), after: f.plan(d.after as PlanId) });
  } else if (row.action === 'credits') {
    const n = Number(d.amount);
    text = t('admin.log.actions.credits', { target, amount: `\u2066${n > 0 ? '+' : ''}${f.num(n)}\u2069`, balance: f.num(Number(d.balance)) });
  } else if (row.action === 'suspend' && d.reason) {
    text = t('admin.log.actions.suspendReason', { target, reason: String(d.reason) });
  } else {
    text = t(`admin.log.actions.${row.action}`, { target });
  }
  return <span dir="auto">{text}</span>;
}
