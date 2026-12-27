import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Bot } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { adminApi, useSupportThread, type SupportThreadData } from '@/api/admin';
import { ApiError } from '@/api/http';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { SupportThread } from '@/features/support/Thread';
import { ChatStatus } from './MessagesPage';
import { useAdminMutation, useFormat } from './parts';

export function MessagePage() {
  const { t } = useTranslation();
  const f = useFormat();
  const client = useQueryClient();
  const { id = '' } = useParams();
  const { data: c, isPending, error, refetch } = useSupportThread(id);
  const put = (r: SupportThreadData) => client.setQueryData(['admin', 'support', 'chat', id], r);
  const reply = useAdminMutation((text: string) => adminApi.supportReply(id, text), put);
  const done = useAdminMutation(() => adminApi.supportDone(id), put);

  const back = (
    <Link to="/admin/messages" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline">
      <ArrowRight className="size-4 ltr:rotate-180" aria-hidden />
      {t('admin.messages.back')}
    </Link>
  );
  if (isPending) {
    return (
      <LoadingRegion>
        <SkeletonCard />
      </LoadingRegion>
    );
  }
  if (error) {
    return (
      <>
        {back}
        {error instanceof ApiError && error.code === 'not_found' ? (
          <EmptyState headingLevel={1} icon={<Bot className="size-6" />} title={t('admin.customer.notFound')} description={t('admin.customer.notFoundBody')} />
        ) : (
          <ErrorState onRetry={() => void refetch()} />
        )}
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeader
        title={c.business}
        description={[c.ownerName, f.plan(c.plan)].filter(Boolean).join(' · ')}
        action={
          <Link to={`/admin/customers/${c.id}`} className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline">
            {t('admin.messages.account')}
          </Link>
        }
      />
      <Card className="flex h-[calc(100dvh-20rem)] min-h-[26rem] flex-col overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3 sm:px-5">
          <span className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <ChatStatus status={c.status} />
            {c.suspended ? t('admin.messages.suspended') : t(`admin.messages.hint.${c.status}`)}
          </span>
          {c.status !== 'bot' && (
            <Button variant="secondary" size="sm" loading={done.isPending} onClick={() => done.mutate(undefined)}>
              <Bot className="size-4" aria-hidden />
              {t('admin.messages.done')}
            </Button>
          )}
        </div>
        <SupportThread
          className="flex-1"
          side="admin"
          messages={c.messages}
          sending={reply.isPending}
          pendingText={reply.isPending ? reply.variables : undefined}
          onSend={(text) => reply.mutateAsync(text)}
          placeholder={t('admin.messages.placeholder')}
          empty={<p className="my-auto text-center text-muted-foreground">{t('admin.messages.noMessages')}</p>}
        />
      </Card>
    </>
  );
}
