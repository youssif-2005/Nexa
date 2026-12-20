import type { HTMLAttributes, ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { CalendarClock, CheckCircle2, Clock, FileEdit, Hourglass, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import type { PostStatus } from '@/api/types';

const badgeVariants = cva('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-medium', {
  variants: {
    tone: {
      neutral: 'bg-surface-2 text-muted-foreground',
      primary: 'bg-primary-soft text-on-primary-soft',
      accent: 'bg-accent-soft text-accent-text',
      success: 'bg-success-soft text-on-success-soft',
      warning: 'bg-warning-soft text-on-warning-soft',
      danger: 'bg-danger-soft text-on-danger-soft',
      info: 'bg-info-soft text-on-info-soft',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  icon?: ReactNode;
}

export function Badge({ className, tone, icon, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {icon}
      {children}
    </span>
  );
}

export const statusMap: Record<PostStatus, { tone: NonNullable<BadgeProps['tone']>; Icon: typeof Clock }> = {
  draft: { tone: 'neutral', Icon: FileEdit },
  pending: { tone: 'warning', Icon: Hourglass },
  scheduled: { tone: 'info', Icon: CalendarClock },
  published: { tone: 'success', Icon: CheckCircle2 },
  failed: { tone: 'danger', Icon: XCircle },
  missed: { tone: 'danger', Icon: Clock },
};

/** Post status: always icon + text, never color alone. */
export function StatusBadge({ status }: { status: PostStatus }) {
  const { t } = useTranslation();
  const { tone, Icon } = statusMap[status];
  return (
    <Badge tone={tone} icon={<Icon className="size-3.5" aria-hidden />}>
      {t(`status.${status}`)}
    </Badge>
  );
}
