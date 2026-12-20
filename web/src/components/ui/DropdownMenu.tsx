import type { ReactNode } from 'react';
import * as DM from '@radix-ui/react-dropdown-menu';
import { cn } from '@/lib/cn';

export const DropdownMenu = DM.Root;
export const DropdownTrigger = DM.Trigger;

export function DropdownContent({ children, className, align = 'end' }: { children: ReactNode; className?: string; align?: 'start' | 'end' }) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={8}
        className={cn('z-[var(--z-dropdown)] min-w-56 rounded-lg border border-border bg-surface p-1 shadow-lg', className)}
      >
        {children}
      </DM.Content>
    </DM.Portal>
  );
}

export function DropdownItem({ children, onSelect, destructive }: { children: ReactNode; onSelect?: () => void; destructive?: boolean }) {
  return (
    <DM.Item
      onSelect={onSelect}
      className={cn(
        'flex min-h-10 cursor-pointer select-none items-center gap-2 rounded-md px-3 text-base outline-none data-[highlighted]:bg-surface-2',
        destructive ? 'text-danger' : 'text-foreground',
      )}
    >
      {children}
    </DM.Item>
  );
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return <DM.Label className="px-3 py-2 text-sm text-muted-foreground">{children}</DM.Label>;
}

export const DropdownSeparator = () => <DM.Separator className="my-1 h-px bg-border" />;
