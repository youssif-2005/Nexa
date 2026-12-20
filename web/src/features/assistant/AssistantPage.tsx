import { useState } from 'react';
import { History, MessageSquarePlus, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { api } from '@/api/client';
import { queryKeys, useConversations } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Dialog';
import { SkeletonList } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useWhen } from '@/features/dashboard/widgets';
import { AssistantChat } from './AssistantChat';
import { useAssistantChat } from './useAssistantChat';

export function AssistantPage() {
  const { t } = useTranslation();
  const chat = useAssistantChat();
  const [historyOpen, setHistoryOpen] = useState(false);

  const history = (heading: boolean) => (
    <HistoryList
      heading={heading}
      activeId={chat.conversationId}
      onSelect={(id) => {
        chat.setConversationId(id);
        setHistoryOpen(false);
      }}
      onNew={() => {
        chat.newChat();
        setHistoryOpen(false);
      }}
    />
  );

  return (
    <div className="grid h-[calc(100dvh-11.5rem)] min-h-[28rem] gap-6 md:h-[calc(100dvh-8rem)] lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="hidden min-h-0 flex-col rounded-lg border border-border bg-surface p-3 lg:flex" aria-label={t('assistantPage.history.title')}>
        {history(true)}
      </aside>

      <section className="flex min-h-0 flex-col" aria-labelledby="assistant-title">
        <header className="mb-3 flex items-center gap-2">
          <h1 id="assistant-title" className="flex-1 truncate text-xl font-bold text-foreground sm:text-2xl">
            {t('assistantPage.title')}
          </h1>
          <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setHistoryOpen(true)}>
            <History className="size-4" aria-hidden />
            <span className="max-sm:sr-only">{t('assistantPage.history.open')}</span>
          </Button>
          <Button variant="ghost" size="sm" className="lg:hidden" onClick={chat.newChat} disabled={!chat.conversationId && !chat.messages.length}>
            <MessageSquarePlus className="size-4" aria-hidden />
            <span className="max-sm:sr-only">{t('assistantPage.history.new')}</span>
          </Button>
        </header>
        <AssistantChat chat={chat} className="mx-auto h-full min-h-0 w-full max-w-[760px] flex-1" />
      </section>

      <Drawer open={historyOpen} onOpenChange={setHistoryOpen} side="start" title={t('assistantPage.history.title')}>
        {history(false)}
      </Drawer>
    </div>
  );
}

function HistoryList({ activeId, onSelect, onNew, heading = true }: { activeId: string | null; onSelect: (id: string) => void; onNew: () => void; heading?: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const list = useConversations();
  const when = useWhen();

  const remove = async (id: string) => {
    const { removed } = await api.assistant.remove(id);
    void queryClient.invalidateQueries({ queryKey: queryKeys.assistant });
    if (id === activeId) onNew();
    if (removed)
      toast({
        tone: 'info',
        title: t('assistantPage.history.removed'),
        actionLabel: t('assistantPage.history.undo'),
        onAction: () => void api.assistant.restore(removed).then(() => queryClient.invalidateQueries({ queryKey: queryKeys.assistant })),
      });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Button onClick={onNew} className="w-full">
        <MessageSquarePlus className="size-4" aria-hidden />
        {t('assistantPage.history.new')}
      </Button>
      {heading && <h2 className="px-1 text-sm font-medium text-muted-foreground">{t('assistantPage.history.title')}</h2>}
      {list.isLoading ? (
        <SkeletonList rows={3} />
      ) : !list.data?.length ? (
        <p className="px-1 text-sm text-muted-foreground">{t('assistantPage.history.empty')}</p>
      ) : (
        <ul className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
          {list.data.map((c) => (
            <li key={c.id} className={cn('group flex items-center rounded-md', c.id === activeId ? 'bg-primary-soft' : 'hover:bg-surface-2')}>
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                aria-current={c.id === activeId ? 'true' : undefined}
                className="flex min-w-0 flex-1 flex-col items-start px-2.5 py-2 text-start"
              >
                <span dir="auto" className={cn('w-full truncate text-sm font-medium', c.id === activeId ? 'text-on-primary-soft' : 'text-foreground')}>
                  {c.title}
                </span>
                <span className="text-xs text-muted-foreground">{when(c.updatedAt)}</span>
              </button>
              <button
                type="button"
                onClick={() => void remove(c.id)}
                aria-label={t('assistantPage.history.remove', { title: c.title })}
                className="transition-ui me-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 hover:bg-surface hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
