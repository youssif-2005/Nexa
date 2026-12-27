import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { queryKeys } from '@/api/hooks';
import { ApiError } from '@/api/http';
import { supportApi, supportKey, useSupportChat, type SupportChat } from '@/api/support';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { SupportThread } from './Thread';

const QUESTIONS = ['what', 'plans', 'subscribe', 'credits', 'channels'] as const;

/** "Contact us": MINTA's bot answers first, and a person from the team takes over when needed. */
export function SupportPage() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { data, isPending, isError, refetch } = useSupportChat();

  // Opening the page marks the team's reply as read on the server, so the bell follows.
  const lastId = data?.messages[data.messages.length - 1]?.id;
  useEffect(() => {
    if (lastId) void client.invalidateQueries({ queryKey: queryKeys.notifications });
  }, [lastId, client]);

  const run = useMutation({
    mutationFn: async (act: { text?: string; do: 'send' | 'person' | 'bot' }) => {
      await client.cancelQueries({ queryKey: supportKey }); // an older poll must not overwrite the answer
      return act.do === 'send' ? supportApi.send(act.text!) : act.do === 'person' ? supportApi.askPerson() : supportApi.backToBot();
    },
    onSuccess: (chat) => client.setQueryData<SupportChat>(supportKey, chat),
    onError: (e) => {
      void refetch(); // the message may have been saved even if the answer was lost
      const known = e instanceof ApiError && e.code !== 'network' && e.message !== e.code;
      toast({ tone: 'error', title: known ? e.message : t('support.failed') });
    },
  });
  const act = run.isPending ? run.variables : undefined;
  const status = data?.status ?? 'bot';

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col">
      <PageHeader title={t('support.title')} description={t('support.description')} />
      {isPending ? (
        <SkeletonCard />
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <Card className="flex h-[calc(100dvh-20rem)] min-h-[26rem] flex-col overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3 sm:px-5">
            <p className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-sm text-foreground" role="status">
              {status === 'bot' ? <Bot className="size-5 shrink-0 text-accent-text" aria-hidden /> : <UserRound className="size-5 shrink-0 text-primary" aria-hidden />}
              {t(`support.status.${status}`)}
            </p>
            <Button variant="secondary" size="sm" disabled={run.isPending} loading={act?.do === 'person' || act?.do === 'bot'} onClick={() => run.mutate({ do: status === 'bot' ? 'person' : 'bot' })}>
              {t(status === 'bot' ? 'support.askPerson' : 'support.backToBot')}
            </Button>
          </div>
          <SupportThread
            className="flex-1"
            side="owner"
            messages={data.messages}
            sending={run.isPending}
            pendingText={act?.text}
            typing={act?.do === 'send' && status === 'bot'}
            onSend={(text) => run.mutateAsync({ do: 'send', text })}
            placeholder={t('support.placeholder')}
            empty={
              <div className="my-auto flex flex-col items-center gap-4 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-text" aria-hidden>
                  <Bot className="size-6" />
                </span>
                <p className="max-w-md text-foreground">{t('support.welcome')}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {QUESTIONS.map((q) => (
                    <Button key={q} variant="secondary" size="sm" disabled={run.isPending} onClick={() => run.mutate({ do: 'send', text: t(`support.questions.${q}`) })}>
                      {t(`support.questions.${q}`)}
                    </Button>
                  ))}
                </div>
              </div>
            }
          />
        </Card>
      )}
      <p className="mt-3 text-sm text-muted-foreground">{t('support.privacy')}</p>
    </div>
  );
}
