import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { SendHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatTime, type Lang } from '@/lib/format';
import { SUPPORT_MAX, type SupportMessage } from '@/api/support';
import { Button } from '@/components/ui/Button';

interface ThreadProps {
  messages: SupportMessage[];
  /** Whose screen this is: their own messages sit at the inline end. */
  side: 'owner' | 'admin';
  onSend: (text: string) => Promise<unknown>;
  sending: boolean;
  /** The message on its way, shown at once with the typing dots under it. */
  pendingText?: string;
  typing?: boolean;
  placeholder: string;
  empty?: ReactNode;
  className?: string;
}

/** Messages and the composer. Shared by the business page and the admin inbox. */
export function SupportThread({ messages, side, onSend, sending, pendingText, typing, placeholder, empty, className }: ThreadProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const [text, setText] = useState('');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current; // scroll the list only, never the page
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, pendingText, typing]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value || sending) return;
    setText('');
    try {
      await onSend(value);
    } catch {
      setText((now) => now || value); // not sent: give the words back
    }
  };

  const bubble = (m: Pick<SupportMessage, 'from' | 'text'>) => {
    const mine = side === 'owner' ? m.from === 'owner' : m.from !== 'owner';
    return (
      <span
        dir="auto"
        className={cn(
          'whitespace-pre-wrap break-words rounded-xl px-4 py-2.5',
          mine ? 'rounded-ee-sm' : 'rounded-es-sm',
          m.from === 'bot' ? 'bg-accent-soft text-accent-text' : mine ? 'bg-primary text-on-primary' : 'border border-border bg-surface-2 text-foreground',
        )}
      >
        {m.text}
      </span>
    );
  };
  const align = (from: SupportMessage['from']) => ((side === 'owner' ? from === 'owner' : from !== 'owner') ? 'items-end self-end' : 'items-start self-start');

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div ref={logRef} role="log" aria-live="polite" tabIndex={0} aria-label={t('support.log')} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 outline-none focus-visible:outline focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:-outline-offset-2 focus-visible:outline-ring sm:p-5">
        {messages.length === 0 && !pendingText && empty}
        {messages.map((m, i) => {
          const day = formatDate(m.at, lang);
          return (
            <div key={m.id} className="contents">
              {(i === 0 || formatDate(messages[i - 1].at, lang) !== day) && <p className="self-center rounded-full bg-surface-2 px-3 py-1 text-xs text-muted-foreground">{day}</p>}
              <div className={cn('flex max-w-[85%] flex-col gap-1', align(m.from))}>
                {bubble(m)}
                <span className="text-xs text-muted-foreground">
                  <bdi>{m.from === 'bot' ? t('support.from.bot') : (m.author ?? t('support.from.admin'))}</bdi> · {formatTime(m.at, lang)}
                </span>
              </div>
            </div>
          );
        })}
        {pendingText && <div className={cn('flex max-w-[85%] flex-col opacity-70', align(side))}>{bubble({ from: side, text: pendingText })}</div>}
        {typing && (
          <div className="flex items-center gap-1 self-start rounded-xl bg-surface-2 px-4 py-3" role="status" aria-label={t('support.typing')}>
            {[0, 1, 2].map((i) => (
              <span key={i} className="typing-dot size-1.5 rounded-full bg-accent" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </div>
        )}
      </div>
      <form onSubmit={(e) => void submit(e)} className="m-3 flex items-end gap-2 rounded-lg border border-border-strong bg-surface p-1.5 focus-within:outline focus-within:outline-[length:var(--focus-ring-width)] focus-within:outline-ring">
        <textarea
          rows={1}
          value={text}
          maxLength={SUPPORT_MAX}
          dir={text ? 'auto' : undefined}
          aria-label={placeholder}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) void submit(e);
          }}
          className="field-sizing-content max-h-32 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
        />
        <Button size="icon" type="submit" aria-label={t('a11y.sendMessage')} loading={sending} disabled={!text.trim() || sending}>
          <SendHorizontal className="rtl-flip size-4" aria-hidden />
        </Button>
      </form>
    </div>
  );
}
