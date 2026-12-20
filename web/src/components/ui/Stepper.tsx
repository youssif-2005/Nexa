import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

interface StepperProps {
  steps: { id: string; label: string; optional?: boolean }[];
  /** Zero-based index of the current step. */
  current: number;
}

export function Stepper({ steps, current }: StepperProps) {
  const { t } = useTranslation();
  // With many steps, only the current step's label is shown; the others stay available to screen readers and as a tooltip.
  const compact = steps.length > 5;
  return (
    <nav aria-label={t('stepper.progress', { current: current + 1, total: steps.length })}>
      <p className="mb-3 text-sm text-muted-foreground md:hidden">
        {t('stepper.progress', { current: current + 1, total: steps.length })}
      </p>
      <ol className="flex items-center gap-2">
        {steps.map((step, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'upcoming';
          return (
            <li key={step.id} className={cn('flex min-w-0 items-center gap-2', i < steps.length - 1 && 'flex-1')} aria-current={state === 'current' ? 'step' : undefined}>
              <span
                className={cn(
                  'grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular',
                  state === 'done' && 'border-primary bg-primary text-on-primary',
                  state === 'current' && 'border-primary bg-primary-soft text-on-primary-soft',
                  state === 'upcoming' && 'border-border-strong bg-surface text-muted-foreground',
                )}
              >
                {state === 'done' ? <Check className="size-4" aria-hidden /> : i + 1}
              </span>
              <span
                title={step.label}
                className={cn(
                  'min-w-0 truncate text-sm',
                  compact && state !== 'current' ? 'sr-only' : 'hidden md:inline',
                  compact && state === 'current' && 'shrink-0',
                  state === 'upcoming' ? 'text-muted-foreground' : 'font-medium text-foreground',
                )}
              >
                {step.label}
                {step.optional && <span className="ms-1 text-muted-foreground">({t('common.optional')})</span>}
                <span className="sr-only"> ({t(`stepper.${state}`)})</span>
              </span>
              {i < steps.length - 1 && (
                <span className={cn('h-0.5 min-w-4 flex-1 rounded-full', i < current ? 'bg-primary' : 'bg-border')} aria-hidden />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
