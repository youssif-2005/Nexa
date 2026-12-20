import type { ReactNode } from 'react';
import * as RT from '@radix-ui/react-tooltip';

export const TooltipProvider = RT.Provider;

export function Tooltip({ content, children, side = 'bottom' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <RT.Root delayDuration={300}>
      <RT.Trigger asChild>{children}</RT.Trigger>
      <RT.Portal>
        <RT.Content
          side={side}
          sideOffset={6}
          className="z-[var(--z-tooltip)] max-w-xs rounded-md bg-foreground px-3 py-1.5 text-sm text-background shadow-md"
        >
          {content}
        </RT.Content>
      </RT.Portal>
    </RT.Root>
  );
}
