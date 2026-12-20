import * as RS from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { FieldControlProps } from './Field';

interface Option {
  value: string;
  label: string;
}

interface SelectProps extends Partial<FieldControlProps> {
  options: Option[];
  value?: string;
  onValueChange?: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function Select({ options, value, onValueChange, placeholder, disabled, className, ...control }: SelectProps) {
  return (
    <RS.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <RS.Trigger
        {...control}
        className={cn(
          'transition-ui inline-flex h-11 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-4 text-start text-base text-foreground disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-2 disabled:text-disabled-foreground aria-invalid:border-danger data-[placeholder]:text-muted-foreground',
          className,
        )}
      >
        <RS.Value placeholder={placeholder} />
        <RS.Icon>
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        </RS.Icon>
      </RS.Trigger>
      <RS.Portal>
        <RS.Content
          position="popper"
          sideOffset={6}
          className="z-[var(--z-popover)] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-border bg-surface p-1 shadow-lg"
        >
          <RS.Viewport>
            {options.map((o) => (
              <RS.Item
                key={o.value}
                value={o.value}
                className="relative flex h-10 cursor-pointer select-none items-center rounded-md ps-9 pe-3 text-base text-foreground outline-none data-[highlighted]:bg-surface-2 data-[state=checked]:font-semibold"
              >
                <RS.ItemIndicator className="absolute start-3">
                  <Check className="size-4 text-primary" aria-hidden />
                </RS.ItemIndicator>
                <RS.ItemText>{o.label}</RS.ItemText>
              </RS.Item>
            ))}
          </RS.Viewport>
        </RS.Content>
      </RS.Portal>
    </RS.Root>
  );
}
