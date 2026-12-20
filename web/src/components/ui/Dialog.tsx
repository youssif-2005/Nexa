import type { ReactNode } from 'react';
import * as RD from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from './Button';

interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

const overlay = 'fixed inset-0 z-[var(--z-overlay)] bg-surface-overlay data-[state=open]:animate-enter';

export function Dialog({ open, onOpenChange, trigger, title, description, children, footer, className }: DialogProps) {
  const { t } = useTranslation();
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RD.Trigger asChild>{trigger}</RD.Trigger>}
      <RD.Portal>
        <RD.Overlay className={overlay} />
        <RD.Content
          className={cn(
            'fixed start-1/2 top-1/2 z-[var(--z-modal)] max-h-[90dvh] w-[calc(100%-2rem)] max-w-[560px] -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-xl ltr:-translate-x-1/2 rtl:translate-x-1/2',
            className,
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <RD.Title className="text-xl font-semibold text-foreground">{title}</RD.Title>
              {description && <RD.Description className="mt-1 text-muted-foreground">{description}</RD.Description>}
            </div>
            <RD.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('common.close')}>
                <X className="size-5" aria-hidden />
              </Button>
            </RD.Close>
          </div>
          {children}
          {footer && <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

export const DialogClose = RD.Close;

interface ConfirmProps {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}

/** Destructive confirm: the button repeats the action name. */
export function ConfirmDialog({ trigger, title, description, confirmLabel, onConfirm }: ConfirmProps) {
  const { t } = useTranslation();
  return (
    <Dialog
      trigger={trigger}
      title={title}
      description={description}
      footer={
        <>
          <RD.Close asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </RD.Close>
          <RD.Close asChild>
            <Button variant="destructive" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </RD.Close>
        </>
      }
    />
  );
}

interface DrawerProps extends DialogProps {
  side?: 'end' | 'start';
  width?: string;
}

/** Side panel. "end" is the left side in Arabic and the right side in English. */
export function Drawer({ open, onOpenChange, trigger, title, description, children, footer, side = 'end', className }: DrawerProps) {
  const { t } = useTranslation();
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RD.Trigger asChild>{trigger}</RD.Trigger>}
      <RD.Portal>
        <RD.Overlay className={overlay} />
        <RD.Content
          className={cn(
            'fixed inset-y-0 z-[var(--z-modal)] flex w-full max-w-[420px] flex-col border-border bg-surface shadow-xl data-[state=open]:animate-enter',
            side === 'end' ? 'end-0 border-s' : 'start-0 border-e',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-border p-5">
            <div>
              <RD.Title className="text-lg font-semibold text-foreground">{title}</RD.Title>
              {description ? (
                <RD.Description className="mt-1 text-sm text-muted-foreground">{description}</RD.Description>
              ) : (
                <RD.Description className="sr-only">{title}</RD.Description>
              )}
            </div>
            <RD.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('common.close')}>
                <X className="size-5" aria-hidden />
              </Button>
            </RD.Close>
          </div>
          <div className="flex-1 overflow-y-auto p-5">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-border p-4">{footer}</div>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
