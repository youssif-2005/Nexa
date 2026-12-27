import { useState } from 'react';
import { ArrowRight, Building2, Lock } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { adminApi, useCustomer, type CustomerDetail, type PlanId } from '@/api/admin';
import { ApiError } from '@/api/http';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { StatusPill } from './CustomersPage';
import { ActionText, Facts, useAdminMutation, useFormat } from './parts';

const saved = (title: string) => toast({ tone: 'success', title });

function PlanControl({ c }: { c: CustomerDetail }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [plan, setPlan] = useState<PlanId>(c.plan);
  const [open, setOpen] = useState(false);
  const change = useAdminMutation(
    (p: PlanId) => adminApi.setPlan(c.id, p),
    (r) => {
      setOpen(false);
      saved(t('admin.customer.planSaved', { plan: f.plan(r.plan) }));
    },
  );
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label={t('admin.customer.planTitle')} className="min-w-0 flex-1 basis-48">
        {(a) => <Select {...a} value={plan} onValueChange={(v) => setPlan(v as PlanId)} options={(['free', 'pro', 'business'] as const).map((p) => ({ value: p, label: f.plan(p) }))} />}
      </Field>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="secondary" disabled={plan === c.plan}>
            {t('admin.customer.planChange')}
          </Button>
        }
        title={t('admin.customer.planConfirm', { name: c.business, plan: f.plan(plan) })}
        description={t('admin.customer.planBody')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button loading={change.isPending} onClick={() => change.mutate(plan)}>
              {t('admin.customer.planChange')}
            </Button>
          </>
        }
      />
    </div>
  );
}

function CreditsControl({ c }: { c: CustomerDetail }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const add = useAdminMutation(
    (n: number) => adminApi.addCredits(c.id, n),
    (r) => {
      setText('');
      saved(t('admin.customer.creditsSaved', { left: f.num(r.creditsLeft) }));
    },
  );
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(text);
        const ok = text.trim() !== '' && Number.isInteger(n) && n !== 0 && Math.abs(n) <= 10_000;
        setError(ok ? undefined : t('admin.customer.creditsInvalid'));
        if (ok) add.mutate(n);
      }}
    >
      <Field label={t('admin.customer.creditsAmount')} help={t('admin.customer.creditsHelp')} error={error}>
        {(a) => (
          <div className="flex gap-3">
            <Input {...a} value={text} onChange={(e) => setText(e.target.value)} dir="ltr" className="text-start" autoComplete="off" />
            <Button type="submit" variant="secondary" loading={add.isPending}>
              {t('admin.customer.creditsSubmit')}
            </Button>
          </div>
        )}
      </Field>
    </form>
  );
}

function SuspendControl({ c }: { c: CustomerDetail }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const suspend = useAdminMutation(
    () => adminApi.suspend(c.id, reason.trim()),
    () => {
      setOpen(false);
      setReason('');
      saved(t('admin.customer.suspendSaved'));
    },
  );
  const restore = useAdminMutation(
    () => adminApi.reactivate(c.id),
    () => saved(t('admin.customer.reactivateSaved')),
  );
  if (c.suspended) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-md bg-danger-soft p-4 text-on-danger-soft">
        <p className="font-semibold">{c.suspendedAt && t('admin.customer.suspendedSince', { date: f.dateTime(c.suspendedAt) })}</p>
        {c.suspendReason && (
          <p dir="auto">
            {t('admin.customer.reason')}: {c.suspendReason}
          </p>
        )}
        <Button variant="secondary" loading={restore.isPending} onClick={() => restore.mutate(undefined)}>
          {t('admin.customer.reactivate')}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">{t('admin.customer.suspendBody')}</p>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        trigger={<Button variant="destructive">{t('admin.customer.suspend')}</Button>}
        title={t('admin.customer.suspendConfirm', { name: c.business })}
        description={t('admin.customer.suspendBody')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" loading={suspend.isPending} onClick={() => suspend.mutate(undefined)}>
              {t('admin.customer.suspend')}
            </Button>
          </>
        }
      >
        <Field label={t('admin.customer.reason')} help={t('admin.customer.reasonHelp')} optional>
          {(a) => <Textarea {...a} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} />}
        </Field>
      </Dialog>
    </div>
  );
}

export function CustomerPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const { id = '' } = useParams();
  const { data: c, isPending, error, refetch } = useCustomer(id);

  const back = (
    <Link to="/admin/customers" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline">
      <ArrowRight className="size-4 ltr:rotate-180" aria-hidden />
      {t('admin.customer.back')}
    </Link>
  );
  if (isPending) {
    return (
      <LoadingRegion className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
      </LoadingRegion>
    );
  }
  if (error) {
    return (
      <>
        {back}
        {error instanceof ApiError && error.code === 'not_found' ? (
          <EmptyState headingLevel={1} icon={<Building2 className="size-6" />} title={t('admin.customer.notFound')} description={t('admin.customer.notFoundBody')} />
        ) : (
          <ErrorState onRetry={() => void refetch()} />
        )}
      </>
    );
  }
  const none = t('admin.common.none');
  return (
    <>
      {back}
      <PageHeader
        title={c.business}
        description={`${t('admin.customer.joined', { date: f.date(c.createdAt) })} · ${c.lastActiveAt ? t('admin.customer.lastActive', { date: f.dateTime(c.lastActiveAt) }) : t('admin.customer.neverActive')}`}
        action={<StatusPill row={c} />}
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader
              title={t('admin.customer.contact')}
              action={
                <Link to={`/admin/messages/${c.id}`} className="rounded-sm py-1 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                  {t('admin.customer.message')}
                </Link>
              }
            />
            <Facts
              rows={[
                [t('admin.customer.name'), <bdi key="n">{c.ownerName ?? none}</bdi>],
                [t('admin.customer.email'), <bdi key="e">{c.ownerEmail ?? none}</bdi>],
                [t('admin.customer.phone'), <bdi key="p">{c.ownerPhone ?? none}</bdi>],
                [t('admin.customer.channels'), c.channels.length ? c.channels.map((p) => t(`platforms.${p}`)).join(' + ') : none],
              ]}
            />
          </Card>
          <Card>
            <CardHeader title={t('admin.customer.usage')} />
            <Facts
              rows={[
                [t('admin.customer.published'), f.num(c.postsPublished)],
                [t('admin.customer.waiting'), f.num(c.postsWaiting)],
                [t('admin.customer.failed'), f.num(c.postsFailed)],
                [t('admin.customer.images'), f.num(c.images)],
                [t('admin.customer.products'), f.num(c.products)],
                [t('admin.customer.aiCost'), t('admin.customer.ofCap', { spent: f.usd(c.aiCostUsd), cap: f.usd(c.aiCapUsd) })],
              ]}
            />
            <p className="mt-4 flex items-start gap-2 rounded-md bg-surface-2 p-3 text-sm text-muted-foreground">
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('admin.customer.privacy')}
            </p>
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t('admin.customer.manage')} />
            <div className="flex flex-col gap-6">
              <Facts
                rows={[
                  [t('admin.customer.creditsTitle'), t('admin.customer.creditsLeft', { left: f.num(c.creditsLeft), total: f.num(c.creditsTotal) })],
                  ...(c.creditsRenewAt && new Date(c.creditsRenewAt) > new Date() ? ([['', t('admin.customer.creditsRenew', { date: f.date(c.creditsRenewAt) })]] as [string, string][]) : []),
                ]}
              />
              <CreditsControl c={c} />
              <PlanControl key={c.plan} c={c} />
              <div className="border-t border-border pt-5">
                <h4 className="mb-2 font-semibold text-foreground">{t('admin.customer.suspendTitle')}</h4>
                <SuspendControl c={c} />
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title={t('admin.customer.actions')} />
            {c.actions.length === 0 ? (
              <p className="text-muted-foreground">{t('admin.customer.actionsEmpty')}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {c.actions.map((a) => (
                  <li key={a.id} className="py-2.5">
                    <ActionText row={a} />
                    <span className="block text-sm text-muted-foreground">
                      <bdi>{a.admin}</bdi> · {f.dateTime(a.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
