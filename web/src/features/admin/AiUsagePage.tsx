import { useTranslation } from 'react-i18next';
import { useAdminAi } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/EmptyState';
import { Meter } from '@/components/ui/Meter';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { Table, type Column } from '@/components/ui/Table';
import { Named, Stat, useFormat, usePeriod } from './parts';

interface Usage {
  calls: number;
  failed: number;
  costUsd: number;
}

export function AiUsagePage() {
  const { t } = useTranslation();
  const f = useFormat();
  const [days, picker] = usePeriod();
  const { data, isPending, isError, refetch } = useAdminAi(days);

  const numbers = <T extends Usage>(): Column<T>[] => [
    { key: 'calls', header: t('admin.ai.calls'), cell: (r) => <span className="tabular">{f.num(r.calls)}</span>, sortValue: (r) => r.calls },
    { key: 'failed', header: t('admin.ai.failed'), cell: (r) => <span className="tabular">{f.num(r.failed)}</span>, sortValue: (r) => r.failed },
    { key: 'cost', header: t('admin.ai.cost'), cell: (r) => <bdi className="tabular">{f.usd(r.costUsd)}</bdi>, sortValue: (r) => r.costUsd },
  ];

  return (
    <>
      <PageHeader title={t('admin.ai.title')} description={t('admin.ai.description')} action={picker} />
      {isPending ? (
        <LoadingRegion className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <div className="flex flex-col gap-6">
          <section aria-label={t('admin.ai.title')} className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat label={t('admin.ai.calls')} value={f.num(data.calls)} />
            <Stat label={t('admin.ai.failed')} value={f.num(data.failed)} hint={t('admin.ai.failedHint')} />
            <Stat label={t('admin.ai.cost')} value={f.usd(data.costUsd)} />
            <Stat label={t('admin.ai.credits')} value={f.num(data.creditsUsed)} />
          </section>
          {data.capMonthUsd > 0 && (
            <Card className="p-5">
              <Meter value={data.costMonthUsd} max={data.capMonthUsd} label={t('admin.ai.month')} valueText={`${f.usd(data.costMonthUsd)} / ${f.usd(data.capMonthUsd)}`} />
            </Card>
          )}
          <section>
            <h2 className="mb-3 text-lg font-semibold text-foreground">{t('admin.ai.byTask')}</h2>
            <Table
              caption={t('admin.ai.byTask')}
              columns={[{ key: 'task', header: t('admin.ai.task'), cell: (r) => <Named scope="tasks" id={r.task} /> }, ...numbers<(typeof data.tasks)[number]>()]}
              rows={data.tasks}
              rowKey={(r) => r.task}
              empty={t('admin.ai.empty')}
            />
          </section>
          <section>
            <h2 className="mb-3 text-lg font-semibold text-foreground">{t('admin.ai.byModel')}</h2>
            <Table
              caption={t('admin.ai.byModel')}
              columns={[
                {
                  key: 'model',
                  header: t('admin.ai.model'),
                  cell: (r) => (
                    <div className="flex flex-col">
                      <bdi className="font-mono text-sm">{r.model}</bdi>
                      <bdi className="text-sm text-muted-foreground">{r.provider}</bdi>
                    </div>
                  ),
                },
                ...numbers<(typeof data.models)[number]>(),
              ]}
              rows={data.models}
              rowKey={(r) => `${r.provider}/${r.model}`}
              empty={t('admin.ai.empty')}
            />
          </section>
        </div>
      )}
    </>
  );
}
