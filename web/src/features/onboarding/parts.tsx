import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';

interface StepShellProps {
  title: ReactNode;
  subtitle?: string;
  /** Wider column for the Brand Kit review screen. */
  wide?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

/** One wizard screen: heading (focused on arrival), content, sticky footer. */
export function StepShell({ title, subtitle, wide, footer, children }: StepShellProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);
  return (
    <>
      <div className={cn('animate-step mx-auto w-full flex-1 px-4 py-8 sm:px-6 md:py-12', wide ? 'max-w-[960px]' : 'max-w-[640px]')}>
        <div className="mb-8">
          <h1 ref={heading} tabIndex={-1} className="font-heading text-2xl font-bold text-foreground outline-none md:text-3xl">
            {title}
          </h1>
          {subtitle && <p className="mt-2 text-muted-foreground">{subtitle}</p>}
        </div>
        {children}
      </div>
      {footer && (
        <div className="sticky bottom-0 z-[var(--z-sticky)] border-t border-border bg-surface/95 backdrop-blur">
          <div className={cn('mx-auto flex w-full items-center gap-3 px-4 py-3 sm:px-6', wide ? 'max-w-[960px]' : 'max-w-[640px]')}>{footer}</div>
        </div>
      )}
    </>
  );
}

interface FooterProps {
  onBack?: () => void;
  onSkip?: () => void;
  onNext?: () => void;
  nextLabel?: string;
  nextLoading?: boolean;
  nextDisabled?: boolean;
  /** Use a submit button for the form with this id instead of onNext. */
  form?: string;
}

/** Back / Skip / Next. Skip only appears on skippable steps (when onSkip is given). */
export function WizardFooter({ onBack, onSkip, onNext, nextLabel, nextLoading, nextDisabled, form }: FooterProps) {
  const { t } = useTranslation();
  return (
    <>
      {onBack && (
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="rtl-flip size-4" aria-hidden />
          {t('onboarding.nav.back')}
        </Button>
      )}
      <div className="ms-auto flex items-center gap-2">
        {onSkip && (
          <Button variant="ghost" onClick={onSkip}>
            {t('onboarding.nav.skip')}
          </Button>
        )}
        <Button type={form ? 'submit' : 'button'} form={form} onClick={form ? undefined : onNext} loading={nextLoading} disabled={nextDisabled}>
          {nextLabel ?? t('onboarding.nav.next')}
          {!nextLoading && <ArrowRight className="rtl-flip size-4" aria-hidden />}
        </Button>
      </div>
    </>
  );
}
