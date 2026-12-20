import { useId } from 'react';
import * as RC from '@radix-ui/react-checkbox';
import * as RSw from '@radix-ui/react-switch';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

interface ToggleProps {
  label: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** Keep the label for screen readers only (the row around it already says what it is). */
  hideLabel?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

export function Checkbox({ label, checked, defaultChecked, onCheckedChange, disabled, className, hideLabel, ...aria }: ToggleProps) {
  const id = useId();
  return (
    <div className={cn('flex min-h-11 items-center gap-3', className)}>
      <RC.Root
        id={id}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={(v) => onCheckedChange?.(v === true)}
        disabled={disabled}
        {...aria}
        className="transition-ui grid size-5 shrink-0 place-items-center rounded-sm border border-border-strong bg-surface data-[state=checked]:border-primary data-[state=checked]:bg-primary aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RC.Indicator>
          <Check className="size-3.5 text-on-primary" strokeWidth={3} aria-hidden />
        </RC.Indicator>
      </RC.Root>
      <label htmlFor={id} className={cn('text-base text-foreground', hideLabel && 'sr-only')}>
        {label}
      </label>
    </div>
  );
}

export function Switch({ label, checked, defaultChecked, onCheckedChange, disabled, className }: ToggleProps) {
  const id = useId();
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-4', className)}>
      <label htmlFor={id} className="text-base text-foreground">
        {label}
      </label>
      <RSw.Root
        id={id}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className="transition-ui relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-border-strong bg-surface-2 data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RSw.Thumb className="transition-ui block size-4.5 translate-x-0.5 rounded-full bg-muted-foreground shadow-sm data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-on-primary rtl:-translate-x-0.5 rtl:data-[state=checked]:-translate-x-[22px]" />
      </RSw.Root>
    </div>
  );
}
