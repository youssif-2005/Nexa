import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Copy, Paperclip, RefreshCw, SendHorizontal, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import type { ChatMessage } from '@/api/types';
import { Button } from './Button';

interface ChatPanelProps {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  typing?: boolean;
  suggestions?: string[];
  placeholder?: string;
  className?: string;
  /** Renders a small chart or table under an assistant answer that has an attachment. */
  renderAttachment?: (message: ChatMessage) => ReactNode;
  onRegenerate?: (id: string) => void;
  /** Hides the AI-context pill (when the screen shows its own context). */
  hideContext?: boolean;
  /** Shown above the suggestions while the chat is empty. */
  emptyState?: ReactNode;
  /** Disables sending (while an answer is on its way). */
  busy?: boolean;
}

/**
 * Basic working chat used by the Analyst, the Assistant and the chatbot test.
 * Answers can carry an attachment or action card (rendered by the owner) and follow-up chips.
 */
export function ChatPanel({ messages, onSend, typing, suggestions, placeholder, className, renderAttachment, onRegenerate, hideContext, emptyState, busy }: ChatPanelProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const [feedback, setFeedback] = useState<Record<string, 'up' | 'down'>>({});

  useEffect(() => {
    // Scroll the message list only, never the page.
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, typing, messages[messages.length - 1]?.text]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    onSend(value);
    setText('');
  };

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      {!hideContext && (
        <div className="mb-3 inline-flex items-center gap-1.5 self-start rounded-full bg-accent-soft px-3 py-1 text-sm text-accent-text">
          <Sparkles className="size-3.5" aria-hidden />
          {t('common.aiContext')}
        </div>
      )}
      <div ref={logRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-2" role="log" aria-live="polite">
        {messages.length === 0 && emptyState}
        {messages.length === 0 && suggestions && <Chips items={suggestions} onPick={onSend} />}
        {messages.map((m, index) =>
          m.role === 'user' ? (
            // User messages sit on the inline-end side.
            <div key={m.id} dir="auto" className="max-w-[85%] self-end rounded-xl rounded-ee-sm bg-primary px-4 py-2.5 text-on-primary">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="max-w-[90%] self-start" aria-busy={m.streaming || undefined}>
              {/* AI answers are written in the interface language, so they follow the page direction. */}
              <div className="whitespace-pre-line rounded-xl rounded-es-sm border border-border bg-surface-2 px-4 py-2.5 text-foreground">
                {m.text}
                {m.streaming && <span className="typing-dot ms-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-accent" aria-hidden />}
                {!m.streaming && (m.attachment || m.card) && renderAttachment && <div className="mt-3 whitespace-normal">{renderAttachment(m)}</div>}
              </div>
              {!m.streaming && (
              <div className="mt-1 flex items-center gap-1 text-muted-foreground">
                <span className="me-2 text-xs">{t('common.aiLabel')}</span>
                <IconAction label={t('common.copy')} onClick={() => void navigator.clipboard?.writeText(m.text)}>
                  <Copy className="size-3.5" aria-hidden />
                </IconAction>
                <IconAction label={t('common.regenerate')} onClick={onRegenerate && (() => onRegenerate(m.id))}>
                  <RefreshCw className="size-3.5" aria-hidden />
                </IconAction>
                <IconAction label={t('a11y.thumbsUp')} pressed={feedback[m.id] === 'up'} onClick={() => setFeedback((f) => ({ ...f, [m.id]: 'up' }))}>
                  <ThumbsUp className="size-3.5" aria-hidden />
                </IconAction>
                <IconAction label={t('a11y.thumbsDown')} pressed={feedback[m.id] === 'down'} onClick={() => setFeedback((f) => ({ ...f, [m.id]: 'down' }))}>
                  <ThumbsDown className="size-3.5" aria-hidden />
                </IconAction>
              </div>
              )}
              {!m.streaming && !typing && index === messages.length - 1 && m.followUps && m.followUps.length > 0 && (
                <Chips className="mt-2" items={m.followUps} onPick={onSend} />
              )}
            </div>
          ),
        )}
        {typing && (
          <div className="flex items-center gap-1 self-start rounded-xl bg-surface-2 px-4 py-3" role="status" aria-label={t('a11y.typing')}>
            {[0, 1, 2].map((i) => (
              <span key={i} className="typing-dot size-1.5 rounded-full bg-accent" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </div>
        )}
      </div>
      <form onSubmit={submit} className="mt-2 flex items-end gap-2 rounded-lg border border-border-strong bg-surface p-1.5 focus-within:outline focus-within:outline-[length:var(--focus-ring-width)] focus-within:outline-ring">
        <Button variant="ghost" size="icon-sm" aria-label={t('a11y.attachFile')}>
          <Paperclip className="size-4" aria-hidden />
        </Button>
        <label className="sr-only" htmlFor={inputId}>
          {placeholder ?? t('assistant.placeholder')}
        </label>
        <textarea
          id={inputId}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
          }}
          placeholder={placeholder ?? t('assistant.placeholder')}
          className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
        />
        <Button size="icon-sm" type="submit" aria-label={t('a11y.sendMessage')} disabled={!text.trim() || busy}>
          <SendHorizontal className="rtl-flip size-4" aria-hidden />
        </Button>
      </form>
    </div>
  );
}

function IconAction({ label, onClick, pressed, children }: { label: string; onClick?: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      title={label}
      className={cn('transition-ui grid size-8 place-items-center rounded-md pointer-coarse:size-11 hover:bg-surface-2 hover:text-foreground', pressed && 'bg-primary-soft text-on-primary-soft')}
    >
      {children}
    </button>
  );
}

function Chips({ items, onPick, className }: { items: string[]; onPick: (text: string) => void; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {items.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onPick(s)}
          dir="auto"
          className="transition-ui min-h-9 rounded-full border border-border-strong bg-surface px-3 text-sm text-foreground hover:bg-surface-2 pointer-coarse:min-h-11"
        >
          {s}
        </button>
      ))}
    </div>
  );
}
