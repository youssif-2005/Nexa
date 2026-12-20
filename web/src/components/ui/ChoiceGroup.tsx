import { useId, type ReactNode } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

export interface ChoiceOption {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
}

interface BaseProps {
  legend: string;
  /** Hide the legend visually (keeps it for screen readers). */
  hideLegend?: boolean;
  options: ChoiceOption[];
  error?: string;
  help?: string;
  optional?: boolean;
  className?: string;
}
interface SingleProps extends BaseProps {
  multiple?: false;
  value: string;
  onChange: (value: string) => void;
}
interface MultiProps extends BaseProps {
  multiple: true;
  value: string[];
  onChange: (value: string[]) => void;
}
type ChoiceProps = (SingleProps | MultiProps) & { variant?: 'chips' | 'cards'; columns?: 2 | 3 };

/**
 * A group of choices built on native radio / checkbox inputs, so keyboard and screen readers
 * work as expected. "chips" for short options, "cards" for big options with a description.
 */
export function ChoiceGroup(props: ChoiceProps) {
  const { legend, hideLegend, options, error, help, optional, className, variant = 'chips', columns = 2 } = props;
  const { t } = useTranslation();
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  const helpId = help ? `${id}-help` : undefined;
  const isChecked = (v: string) => (props.multiple ? props.value.includes(v) : props.value === v);
  const toggle = (v: string) => {
    if (props.multiple) props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
    else props.onChange(v);
  };

  return (
    <fieldset className={cn('flex min-w-0 flex-col gap-2', className)} aria-describedby={[errorId, helpId].filter(Boolean).join(' ') || undefined} aria-invalid={error ? true : undefined}>
      <legend className={cn('mb-2 text-sm font-medium text-foreground', hideLegend && 'sr-only')}>
        {legend}
        {optional && <span className="ms-1 font-normal text-muted-foreground">({t('common.optional')})</span>}
      </legend>
      <div
        className={cn(
          variant === 'chips' ? 'flex flex-wrap gap-2' : cn('grid gap-3', columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'),
        )}
      >
        {options.map((opt) => {
          const checked = isChecked(opt.value);
          return (
            <label
              key={opt.value}
              className={cn(
                'transition-ui relative cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-ring-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                variant === 'chips'
                  ? cn(
                      'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-base',
                      checked ? 'border-primary bg-primary-soft font-medium text-on-primary-soft' : 'border-border-strong bg-surface text-foreground hover:bg-surface-2',
                    )
                  : cn(
                      'flex h-full items-start gap-3 rounded-lg border p-4',
                      checked ? 'border-2 border-primary bg-primary-soft' : 'border-border-strong bg-surface hover:bg-surface-2',
                      error && !checked && 'border-danger',
                    ),
              )}
            >
              <input
                type={props.multiple ? 'checkbox' : 'radio'}
                name={id}
                value={opt.value}
                checked={checked}
                onChange={() => toggle(opt.value)}
                className="sr-only"
              />
              {variant === 'chips' ? (
                <>
                  {checked ? <Check className="size-4 shrink-0" aria-hidden /> : opt.icon}
                  {opt.label}
                </>
              ) : (
                <>
                  {opt.icon && (
                    <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', checked ? 'bg-primary text-on-primary' : 'bg-surface-2 text-muted-foreground')} aria-hidden>
                      {opt.icon}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className={cn('font-semibold', checked ? 'text-on-primary-soft' : 'text-foreground')}>{opt.label}</span>
                    {opt.description && <span className={cn('text-sm', checked ? 'text-on-primary-soft' : 'text-muted-foreground')}>{opt.description}</span>}
                  </span>
                  {checked && <Check className="ms-auto size-5 shrink-0 text-on-primary-soft" aria-hidden />}
                </>
              )}
            </label>
          );
        })}
      </div>
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {help && (
        <p id={helpId} className="text-sm text-muted-foreground">
          {help}
        </p>
      )}
    </fieldset>
  );
}
