import type { HTMLAttributes, ReactNode } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { formatNumber, formatPercent, type Lang } from '@/lib/format';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg border border-border bg-surface p-6 shadow-sm', className)} {...props} />;
}

export function CardHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: number;
  icon?: ReactNode;
  /** Change vs previous period, as a fraction (0.12 = +12%). */
  delta?: number;
  deltaLabel?: string;
  /** Small line under the number (used when there is no delta). */
  hint?: ReactNode;
  /** Makes the whole card a link to where the number is handled. */
  to?: string;
  linkLabel?: string;
}

export function StatCard({ label, value, icon, delta, deltaLabel, hint, to, linkLabel }: StatCardProps) {
  const { i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const up = (delta ?? 0) >= 0;
  return (
    <Card className={cn('relative flex flex-col gap-2 p-5', to && 'transition-colors hover:border-primary has-[a:focus-visible]:outline has-[a:focus-visible]:outline-[length:var(--focus-ring-width)] has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring')}>
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        {to ? (
          <Link to={to} aria-label={linkLabel} className="text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg">
            {label}
          </Link>
        ) : (
          <span className="text-sm font-medium">{label}</span>
        )}
        {icon && <span aria-hidden>{icon}</span>}
      </div>
      <span className="tabular font-heading text-3xl font-bold text-foreground">{formatNumber(value, lang)}</span>
      {delta !== undefined && (
        <span className={cn('flex flex-wrap items-center gap-x-1 text-sm', up ? 'text-success' : 'text-danger')}>
          {up ? <TrendingUp className="size-4" aria-hidden /> : <TrendingDown className="size-4" aria-hidden />}
          <span className="tabular">
            {up ? '+' : ''}
            {formatPercent(delta, lang)}
          </span>
          {deltaLabel && <span className="text-muted-foreground">{deltaLabel}</span>}
        </span>
      )}
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
    </Card>
  );
}
