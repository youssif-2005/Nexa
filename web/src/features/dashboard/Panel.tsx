import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface PanelProps {
  id: string;
  title: string;
  description?: string;
  /** Sits beside the title (a status). */
  badge?: ReactNode;
  /** Sits at the inline end (a legend, a switch, a link). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A card of the overview: a title, one quiet line that says what it shows, then the content. */
export function Panel({ id, title, description, badge, action, children, className }: PanelProps) {
  return (
    <section aria-labelledby={`${id}-title`} className={cn('@container flex min-w-0 flex-col rounded-lg border border-border bg-surface p-5 shadow-sm', className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">
              {title}
            </h2>
            {badge}
          </div>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A smaller card inside a panel. */
export const inner = 'rounded-md border border-border bg-surface-2 p-4';

export function StatusPill({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-0.5 text-sm font-medium', on ? 'border-success/40 bg-success-soft text-on-success-soft' : 'border-border bg-surface-2 text-muted-foreground')}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}
