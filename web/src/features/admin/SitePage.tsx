import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { adminApi, useSiteState, type SiteSwitch } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useAdminMutation } from './parts';

const SWITCHES: SiteSwitch[] = ['aiEnabled', 'publishingEnabled', 'signupsOpen'];

export function SitePage() {
  const { t } = useTranslation();
  const { data, isPending, isError, refetch } = useSiteState();
  const [asking, setAsking] = useState<SiteSwitch | null>(null);
  const change = useAdminMutation(
    ({ key, on }: { key: SiteSwitch; on: boolean }) => adminApi.setSite(key, on),
    (_r, { key, on }) => {
      setAsking(null);
      toast({ tone: 'success', title: t('admin.site.saved', { name: t(`admin.site.${key}`), state: t(`admin.site.${on ? 'on' : 'off'}`) }) });
    },
  );

  return (
    <>
      <PageHeader title={t('admin.site.title')} description={t('admin.site.description')} />
      {isPending ? (
        <LoadingRegion className="flex flex-col gap-4">
          <SkeletonCard />
          <SkeletonCard />
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <Card className="flex flex-col divide-y divide-border py-2">
          {SWITCHES.map((key) => {
            const on = data[key];
            const name = t(`admin.site.${key}`);
            return (
              <div key={key} className="flex flex-wrap items-center justify-between gap-4 py-5">
                <div className="min-w-0 flex-1 basis-72">
                  <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-foreground">
                    {name}
                    <Badge tone={on ? 'success' : 'danger'}>{t(`admin.site.${on ? 'on' : 'off'}`)}</Badge>
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t(`admin.site.${key}Body`)}</p>
                  {key === 'aiEnabled' && data.aiLockedByServer && <p className="mt-2 text-sm font-medium text-danger">{t('admin.site.locked')}</p>}
                </div>
                <Button
                  variant="secondary"
                  aria-label={`${t(`admin.site.${on ? 'turnOff' : 'turnOn'}`)}: ${name}`}
                  loading={change.isPending && change.variables.key === key}
                  onClick={() => (on ? setAsking(key) : change.mutate({ key, on: true }))}
                >
                  {t(`admin.site.${on ? 'turnOff' : 'turnOn'}`)}
                </Button>
              </div>
            );
          })}
        </Card>
      )}
      <Dialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={asking ? t('admin.site.confirmTitle', { name: t(`admin.site.${asking}`) }) : ''}
        description={asking ? t(`admin.site.${asking}Body`) : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" loading={change.isPending} onClick={() => asking && change.mutate({ key: asking, on: false })}>
              {t('admin.site.turnOff')}
            </Button>
          </>
        }
      />
    </>
  );
}
