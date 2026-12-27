import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useBrandKit, useMe } from '@/api/hooks';
import { ChatPanel } from '@/components/ui/ChatPanel';
import { SkeletonList } from '@/components/ui/Skeleton';
import { AssistantCard } from './Cards';
import type { useAssistantChat } from './useAssistantChat';

/** The chat itself, shared by the full page and the floating panel. */
export function AssistantChat({ chat, compact, className }: { chat: ReturnType<typeof useAssistantChat>; compact?: boolean; className?: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const brand = useBrandKit();
  const suggestions = t('assistantPage.suggestions', { returnObjects: true }) as string[];

  if (chat.loading) return <SkeletonList rows={3} />;

  return (
    <ChatPanel
      className={className}
      messages={chat.messages}
      onSend={(text) => void chat.send(text)}
      onRegenerate={(id) => void chat.regenerate(id)}
      typing={chat.typing}
      busy={chat.busy}
      suggestions={compact ? suggestions.slice(0, 4) : suggestions}
      renderAttachment={(m) => (m.card ? <AssistantCard card={m.card} /> : null)}
      emptyState={
        <div className={cn('flex flex-col items-center gap-2 text-center', compact ? 'py-4' : 'py-10')}>
          <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-text" aria-hidden>
            <Sparkles className="size-6" />
          </span>
          <p className="text-lg font-semibold text-foreground">{t('assistantPage.intro', { name: me.data?.name.split(' ')[0] ?? '' })}</p>
          <p className="max-w-md text-muted-foreground">{t('assistantPage.introBody', { brand: `\u2068${brand.data?.brand_name ?? 'MINTA'}\u2069` })}</p>
          {chat.missing && <p className="text-sm text-muted-foreground">{t('assistantPage.notFound')}</p>}
        </div>
      }
    />
  );
}
