import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAdminProblems } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { Table } from '@/components/ui/Table';
import { Named, useFormat, usePeriod } from './parts';

export function ProblemsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const [days, picker] = usePeriod();
  const { data, isPending, isError, refetch } = useAdminProblems(days);
  const when = (iso: string) => <span className="whitespace-nowrap">{f.dateTime(iso)}</span>;
  const reason = (e: string | null) => (e ? <Named scope="problems.errors" id={e} /> : t('admin.common.none'));

  return (
    <>
      <PageHeader title={t('admin.problems.title')} description={t('admin.problems.description')} action={picker} />
      {isPending ? (
        <LoadingRegion>
          <SkeletonList rows={6} />
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <div className="flex flex-col gap-8">
          <section>
            <h2 className="mb-3 text-lg font-semibold text-foreground">
              {t('admin.problems.list')} <span className="tabular text-muted-foreground">({f.num(data.total)})</span>
            </h2>
            <Table
              caption={t('admin.problems.list')}
              rows={data.items}
              rowKey={(r) => r.id}
              empty={t('admin.problems.empty')}
              columns={[
                {
                  key: 'what',
                  header: t('admin.problems.what'),
                  cell: (r) => (r.kind === 'post' ? t('admin.problems.post', { platform: t(`platforms.${r.what}`) }) : <Named scope="problems.jobs" id={r.what} />),
                },
                {
                  key: 'business',
                  header: t('admin.problems.business'),
                  cell: (r) =>
                    r.workspaceId ? (
                      <Link to={`/admin/customers/${r.workspaceId}`} className="rounded-sm py-1 font-semibold text-primary underline-offset-4 hover:underline">
                        <bdi>{r.business}</bdi>
                      </Link>
                    ) : (
                      t('admin.problems.site')
                    ),
                },
                { key: 'error', header: t('admin.problems.error'), cell: (r) => reason(r.error) },
                { key: 'at', header: t('admin.problems.at'), cell: (r) => when(r.at) },
              ]}
            />
          </section>
          <section>
            <h2 className="text-lg font-semibold text-foreground">{t('admin.problems.ai')}</h2>
            <p className="mb-3 mt-1 text-sm text-muted-foreground">{t('admin.problems.aiDescription')}</p>
            <Table
              caption={t('admin.problems.ai')}
              rows={data.ai}
              rowKey={(r) => `${r.provider}/${r.model}/${r.error}`}
              empty={t('admin.problems.aiEmpty')}
              columns={[
                { key: 'model', header: t('admin.ai.model'), cell: (r) => <bdi className="font-mono text-sm">{r.model}</bdi> },
                { key: 'error', header: t('admin.problems.error'), cell: (r) => reason(r.error) },
                { key: 'count', header: t('admin.problems.count'), cell: (r) => <span className="tabular">{f.num(r.count)}</span>, sortValue: (r) => r.count },
                { key: 'last', header: t('admin.problems.last'), cell: (r) => when(r.lastAt), sortValue: (r) => r.lastAt },
              ]}
            />
          </section>
        </div>
      )}
    </>
  );
}
