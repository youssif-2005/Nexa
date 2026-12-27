import { MessageCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useSupportInbox, type SupportRow } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { useFormat } from './parts';

export function ChatStatus({ status }: { status: SupportRow['status'] }) {
  const { t } = useTranslation();
  return <Badge tone={status === 'waiting' ? 'warning' : status === 'bot' ? 'accent' : 'success'}>{t(`admin.messages.status.${status}`)}</Badge>;
}

export function MessagesPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const [params, setParams] = useSearchParams();
  const all = params.get('show') === 'all';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const { data, isPending, isError, refetch } = useSupportInbox(!all, page);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const go = (n: number) => setParams({ ...(all && { show: 'all' }), page: String(n) });

  return (
    <>
      <PageHeader
        title={t('admin.messages.title')}
        description={t('admin.messages.description')}
        action={
          <Tabs value={all ? 'all' : 'waiting'} onValueChange={(v) => setParams(v === 'all' ? { show: 'all' } : {}, { replace: true })}>
            <TabsList aria-label={t('admin.messages.title')}>
              <TabsTrigger value="waiting">{t('admin.messages.waiting', { n: f.num(data?.waiting ?? 0) })}</TabsTrigger>
              <TabsTrigger value="all">{t('admin.messages.all')}</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      {isPending ? (
        <LoadingRegion>
          <SkeletonList rows={5} />
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState icon={<MessageCircle className="size-6" />} title={t(`admin.messages.${all ? 'empty' : 'emptyWaiting'}`)} description={t('admin.messages.emptyBody')} />
      ) : (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y divide-border">
            {data.items.map((c) => (
              <li key={c.id}>
                <Link to={`/admin/messages/${c.id}`} className="transition-ui flex flex-col gap-1 px-5 py-4 outline-none hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <span className="flex flex-wrap items-center gap-2">
                    <bdi className="font-semibold text-foreground">{c.business}</bdi>
                    <ChatStatus status={c.status} />
                    {c.test && <Badge>{t('admin.customers.test')}</Badge>}
                    <span className="ms-auto text-sm text-muted-foreground">{f.dateTime(c.lastAt)}</span>
                  </span>
                  <span className={cn('truncate', c.status === 'waiting' ? 'text-foreground' : 'text-muted-foreground')}>
                    <bdi>{c.lastText}</bdi>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => go(page - 1)}>
            {t('admin.customers.prev')}
          </Button>
          <span className="tabular">{t('admin.customers.page', { page: f.num(page), pages: f.num(pages) })}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => go(page + 1)}>
            {t('admin.customers.next')}
          </Button>
        </div>
      )}
    </>
  );
}
