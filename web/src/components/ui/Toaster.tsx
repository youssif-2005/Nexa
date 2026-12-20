import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useToastStore, type ToastTone } from '@/stores/toast';

const tones: Record<ToastTone, { Icon: typeof Info; cls: string }> = {
  success: { Icon: CheckCircle2, cls: 'text-success' },
  error: { Icon: XCircle, cls: 'text-danger' },
  info: { Icon: Info, cls: 'text-info' },
  warning: { Icon: AlertTriangle, cls: 'text-warning' },
};

/** Bottom, inline-start corner. Errors stay until dismissed. */
export function Toaster() {
  const { t } = useTranslation();
  const { toasts, dismiss } = useToastStore();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-20 start-4 z-[var(--z-toast)] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 lg:bottom-6"
    >
      {toasts.map((item) => {
        const { Icon, cls } = tones[item.tone];
        return (
          <div
            key={item.id}
            role={item.tone === 'error' ? 'alert' : 'status'}
            className="animate-enter pointer-events-auto flex items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-lg"
          >
            <Icon className={cn('mt-0.5 size-5 shrink-0', cls)} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-foreground">{item.title}</p>
              {item.description && <p className="mt-0.5 text-sm text-muted-foreground">{item.description}</p>}
              {item.actionLabel && (
                <button
                  type="button"
                  onClick={() => {
                    item.onAction?.();
                    dismiss(item.id);
                  }}
                  className="mt-2 text-sm font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {item.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label={t('a11y.dismiss')}
              className="transition-ui -m-2 grid size-9 shrink-0 pointer-coarse:size-11 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
