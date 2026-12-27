import { useState } from 'react';
import { Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCustomers, type CustomerRow } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { Table, type Column } from '@/components/ui/Table';
import { useFormat } from './parts';

/** Radix Select has no empty value, so "all" stands for no filter. */
const ALL = 'all';

export function StatusPill({ row }: { row: Pick<CustomerRow, 'suspended' | 'test'> }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge tone={row.suspended ? 'danger' : 'success'}>{t(`admin.customers.${row.suspended ? 'suspended' : 'active'}`)}</Badge>
      {row.test && <Badge>{t('admin.customers.test')}</Badge>}
    </span>
  );
}

export function CustomersPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const plan = params.get('plan') ?? '';
  const status = params.get('status') ?? '';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const [text, setText] = useState(q);
  const { data, isPending, isError, refetch } = useCustomers({ q, plan, status, page });

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    next.delete('page'); // a new filter starts from the first page
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  };

  const columns: Column<CustomerRow>[] = [
    {
      key: 'business',
      header: t('admin.customers.business'),
      cell: (r) => (
        <div className="flex flex-col">
          <Link to={`/admin/customers/${r.id}`} className="w-fit rounded-sm py-1 font-semibold text-primary underline-offset-4 hover:underline">
            <bdi>{r.business}</bdi>
          </Link>
          {!r.onboarded && <span className="text-sm text-muted-foreground">{t('admin.customers.notOnboarded')}</span>}
        </div>
      ),
    },
    {
      key: 'owner',
      header: t('admin.customers.owner'),
      cell: (r) => (
        <div className="flex flex-col">
          <bdi>{r.ownerName ?? t('admin.common.noName')}</bdi>
          <bdi className="text-sm text-muted-foreground">{r.ownerEmail}</bdi>
        </div>
      ),
    },
    { key: 'plan', header: t('admin.customers.plan'), cell: (r) => f.plan(r.plan) },
    { key: 'status', header: t('admin.customers.status'), cell: (r) => <StatusPill row={r} /> },
    { key: 'credits', header: t('admin.customers.credits'), cell: (r) => <span className="tabular whitespace-nowrap">{t('admin.customer.creditsLeft', { left: f.num(r.creditsLeft), total: f.num(r.creditsTotal) })}</span> },
    { key: 'lastActive', header: t('admin.customers.lastActive'), cell: (r) => <span className="whitespace-nowrap">{r.lastActiveAt ? f.date(r.lastActiveAt) : t('admin.common.never')}</span> },
    { key: 'joined', header: t('admin.customers.joined'), cell: (r) => <span className="whitespace-nowrap">{f.date(r.createdAt)}</span> },
  ];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader title={t('admin.customers.title')} description={t('admin.customers.description')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <form
          role="search"
          className="flex min-w-0 flex-1 basis-72 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: text.trim() });
          }}
        >
          <Input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label={t('admin.customers.search')} placeholder={t('admin.customers.search')} maxLength={120} />
          <Button type="submit" variant="secondary" size="icon" aria-label={t('admin.customers.searchSubmit')}>
            <Search className="size-5" aria-hidden />
          </Button>
        </form>
        <Select
          aria-label={t('admin.customers.plan')}
          className="min-w-0 flex-1 basis-32 sm:max-w-44"
          value={plan || ALL}
          onValueChange={(v) => set({ plan: v === ALL ? '' : v })}
          options={[{ value: ALL, label: t('admin.customers.allPlans') }, ...(['free', 'pro', 'business'] as const).map((p) => ({ value: p, label: f.plan(p) }))]}
        />
        <Select
          aria-label={t('admin.customers.status')}
          className="min-w-0 flex-1 basis-32 sm:max-w-44"
          value={status || ALL}
          onValueChange={(v) => set({ status: v === ALL ? '' : v })}
          options={[{ value: ALL, label: t('admin.customers.allStatus') }, ...['active', 'suspended', 'test'].map((s) => ({ value: s, label: t(`admin.customers.${s}`) }))]}
        />
      </div>
      {isPending ? (
        <LoadingRegion>
          <SkeletonList rows={6} />
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <>
          <Table caption={t('admin.customers.title')} columns={columns} rows={data.items} rowKey={(r) => r.id} empty={t('admin.customers.empty')} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span className="tabular" aria-live="polite">
              {t('admin.customers.count', { n: f.num(data.total) })}
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>
                  {t('admin.customers.prev')}
                </Button>
                <span className="tabular">{t('admin.customers.page', { page: f.num(page), pages: f.num(pages) })}</span>
                <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>
                  {t('admin.customers.next')}
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
