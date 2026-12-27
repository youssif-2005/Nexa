import { useTranslation } from 'react-i18next';
import { useAdminActions } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { Table } from '@/components/ui/Table';
import { ActionText, useFormat } from './parts';

export function LogPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const { data, isPending, isError, refetch } = useAdminActions();
  return (
    <>
      <PageHeader title={t('admin.log.title')} description={t('admin.log.description')} />
      {isPending ? (
        <LoadingRegion>
          <SkeletonList rows={6} />
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <Table
          caption={t('admin.log.title')}
          rows={data}
          rowKey={(r) => r.id}
          empty={t('admin.log.empty')}
          columns={[
            { key: 'what', header: t('admin.log.what'), cell: (r) => <ActionText row={r} /> },
            { key: 'who', header: t('admin.log.who'), cell: (r) => <bdi>{r.admin}</bdi> },
            { key: 'when', header: t('admin.log.when'), cell: (r) => <span className="whitespace-nowrap">{f.dateTime(r.at)}</span> },
          ]}
        />
      )}
    </>
  );
}
