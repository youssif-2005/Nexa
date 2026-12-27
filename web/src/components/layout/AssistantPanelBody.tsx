import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Maximize2, MessageSquarePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { AssistantChat } from '@/features/assistant/AssistantChat';
import { useAssistantChat, useAssistantStore } from '@/features/assistant/useAssistantChat';

/** Mounted only while the panel is open, so it loads the current conversation fresh. */
export default function PanelBody({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const chat = useAssistantChat();
  const { loading, busy, send } = chat;
  const ask = useAssistantStore((s) => s.ask);

  // A question from the home page: sent once, after the open conversation has loaded.
  useEffect(() => {
    if (!ask || loading || busy) return;
    const timer = window.setTimeout(() => {
      useAssistantStore.getState().setAsk(null);
      void send(ask);
    });
    return () => clearTimeout(timer);
  }, [ask, loading, busy, send]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex gap-2">
        <Button variant="secondary" size="sm" onClick={chat.newChat} disabled={!chat.conversationId && !chat.messages.length}>
          <MessageSquarePlus className="size-4" aria-hidden />
          {t('assistantPage.panel.newChat')}
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/app/assistant" onClick={onClose}>
            <Maximize2 className="size-4" aria-hidden />
            {t('assistantPage.panel.openFull')}
          </Link>
        </Button>
      </div>
      <AssistantChat chat={chat} compact className="min-h-0 flex-1" />
    </div>
  );
}
