import { cn } from '@/lib/cn';

interface MeterProps {
  value: number;
  max: number;
  label: string;
  valueText: string;
  className?: string;
}

/** Fills from the inline-start side (right in Arabic). */
export function Meter({ value, max, label, valueText, className }: MeterProps) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const tone = pct >= 90 ? 'bg-danger' : pct >= 75 ? 'bg-warning' : 'bg-primary';
  return (
    <div className={className}>
      <div className="mb-1.5 flex justify-between gap-2 text-sm">
        <span className="font-medium text-foreground">{label}</span>
        <span className="tabular ltr-run text-muted-foreground">{valueText}</span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={valueText} className="h-2 overflow-hidden rounded-full bg-surface-2">
        <div className={cn('h-full rounded-full', tone)} style={{ inlineSize: `${pct}%` }} />
      </div>
    </div>
  );
}
