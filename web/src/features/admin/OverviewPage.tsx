import { Building2, Coins, TriangleAlert, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAdminOverview } from '@/api/admin';
import { ColumnChart } from '@/components/charts/Charts';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { Facts, Stat, useFormat, usePeriod } from './parts';

export function OverviewPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const [days, picker] = usePeriod();
  const { data, isPending, isError, refetch } = useAdminOverview(days);
  const signups = data?.signups.reduce((sum, d) => sum + d.count, 0) ?? 0;

  return (
    <>
      <PageHeader title={t('admin.overview.title')} description={data && t('admin.overview.description', { n: f.num(data.testAccounts) })} action={picker} />
      {isPending ? (
        <LoadingRegion className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <div className="flex flex-col gap-4">
          <section aria-label={t('admin.overview.title')} className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat label={t('admin.overview.customers')} value={f.num(data.customers)} hint={t('admin.overview.customersHint', { n: f.num(data.newCustomers) })} icon={<Building2 className="size-5" />} to="/admin/customers" linkLabel={t('admin.overview.customersLink')} />
            <Stat label={t('admin.overview.active')} value={f.num(data.activeCustomers)} hint={t('admin.overview.activeHint')} icon={<UserCheck className="size-5" />} />
            <Stat label={t('admin.overview.problems')} value={f.num(data.problems)} hint={t('admin.overview.problemsHint')} icon={<TriangleAlert className="size-5" />} to={`/admin/problems?days=${days}`} linkLabel={t('admin.overview.problemsLink')} />
            <Stat label={t('admin.overview.aiCost')} value={f.usd(data.aiCostMonthUsd)} hint={t('admin.overview.aiCostHint', { cap: f.usd(data.aiCapMonthUsd) })} icon={<Coins className="size-5" />} />
          </section>
          <Card>
            <CardHeader title={t('admin.overview.signups')} description={t('admin.overview.signupsTotal', { n: f.num(signups) })} />
            {signups > 0 ? (
              <ColumnChart data={data.signups.map((d) => ({ label: f.day(d.date), value: d.count }))} format="count" seriesName={t('admin.overview.signupsSeries')} />
            ) : (
              <p className="py-8 text-center text-muted-foreground">{t('admin.overview.signupsEmpty')}</p>
            )}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t('admin.overview.plans')} />
              <Facts rows={data.plans.map((p) => [f.plan(p.plan), t('admin.overview.planCount', { n: f.num(p.count), total: f.num(data.customers) })])} />
            </Card>
            <Card>
              <CardHeader title={t('admin.overview.work')} />
              <Facts
                rows={[
                  [t('admin.overview.posts'), f.num(data.postsPublished)],
                  [t('admin.overview.images'), f.num(data.imagesMade)],
                  [t('admin.overview.onboarded'), t('admin.overview.planCount', { n: f.num(data.onboarded), total: f.num(data.customers) })],
                  [t('admin.overview.suspended'), f.num(data.suspended)],
                ]}
              />
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
