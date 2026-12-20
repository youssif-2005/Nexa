import { useEffect, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { cn } from '@/lib/cn';

interface AiProgressProps {
  title: string;
  /** Stage messages shown in order while the AI works (never a bare spinner). */
  stages: string[];
  /** Total expected time in ms; stages advance evenly across it. */
  duration?: number;
}

/** Staged progress for AI work, in the accent color. Announces each stage politely. */
export function AiProgress({ title, stages, duration = 3000 }: AiProgressProps) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const step = duration / stages.length;
    const timers = stages.slice(1).map((_, i) => setTimeout(() => setActive(i + 1), step * (i + 1)));
    return () => timers.forEach(clearTimeout);
  }, [duration, stages]);
  const pct = Math.round(((active + 0.5) / stages.length) * 100);

  return (
    <div className="flex flex-col items-center py-8 text-center" aria-busy="true">
      <span className="mb-5 grid size-16 place-items-center rounded-full bg-accent-soft text-accent-text" aria-hidden>
        <Sparkles className="size-8 animate-pulse motion-reduce:animate-none" />
      </span>
      <h2 className="font-heading text-2xl font-bold text-foreground">{title}</h2>
      <div className="mt-6 h-2 w-full max-w-sm overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="h-full rounded-full bg-accent transition-[inline-size] duration-500" style={{ inlineSize: `${pct}%` }} />
      </div>
      <ol className="mt-6 flex w-full max-w-sm flex-col gap-3 text-start">
        {stages.map((label, i) => (
          <li key={label} className={cn('flex items-center gap-3', i > active ? 'text-muted-foreground' : 'text-foreground')}>
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full border',
                i < active && 'border-accent bg-accent text-on-accent',
                i === active && 'border-accent text-accent-text',
                i > active && 'border-border-strong',
              )}
              aria-hidden
            >
              {i < active ? <Check className="size-3.5" /> : i === active ? <span className="typing-dot size-2 rounded-full bg-accent" /> : null}
            </span>
            <span className={cn(i === active && 'font-medium')}>{label}</span>
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        {stages[active]}
      </p>
    </div>
  );
}
