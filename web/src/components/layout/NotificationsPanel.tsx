import { useState } from 'react';
import { AlertTriangle, BellOff, CalendarHeart, Clapperboard, Coins, Headset, Hourglass, MessageCircle, PauseCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { useNotifications } from '@/api/hooks';
import type { AppNotification, NotificationKind } from '@/api/types';
import { cn } from '@/lib/cn';
import { formatDate, type Lang } from '@/lib/format';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';

const icons: Record<NotificationKind, { Icon: typeof Hourglass; cls: string }> = {
  approval: { Icon: Hourglass, cls: 'bg-warning-soft text-on-warning-soft' },
  occasion: { Icon: CalendarHeart, cls: 'bg-primary-soft text-on-primary-soft' },
  publish_failed: { Icon: AlertTriangle, cls: 'bg-danger-soft text-on-danger-soft' },
  credits_low: { Icon: Coins, cls: 'bg-accent-soft text-accent-text' },
  autopilot_stopped: { Icon: PauseCircle, cls: 'bg-warning-soft text-on-warning-soft' },
  message: { Icon: MessageCircle, cls: 'bg-info-soft text-on-info-soft' },
  support: { Icon: Headset, cls: 'bg-primary-soft text-on-primary-soft' },
  video_ready: { Icon: Clapperboard, cls: 'bg-accent-soft text-accent-text' },
  video_failed: { Icon: AlertTriangle, cls: 'bg-danger-soft text-on-danger-soft' },
};

export function NotificationsPanel() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { data, isLoading, isError, refetch } = useNotifications();
  const [readIds, setReadIds] = useState<string[]>([]);

  const message = (n: AppNotification) => {
    const params = { ...n.params };
    if (typeof params.occasion === 'string') params.occasion = t(params.occasion);
    return t(`notifications.${n.kind}`, params);
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-base font-semibold text-foreground">{t('notifications.title')}</h2>
        {data && data.length > 0 && (
          <button type="button" onClick={() => {
            setReadIds(data.map((n) => n.id));
            void api.notifications.markRead();
          }} className="rounded-sm text-sm font-medium text-primary hover:underline">
            {t('notifications.markAllRead')}
          </button>
        )}
      </div>
      <div className="max-h-96 overflow-y-auto">
        {isLoading && (
          <LoadingRegion className="p-4">
            <SkeletonList rows={3} />
          </LoadingRegion>
        )}
        {isError && <ErrorState onRetry={() => void refetch()} />}
        {data?.length === 0 && <EmptyState icon={<BellOff className="size-6" />} title={t('notifications.title')} description={t('notifications.empty')} />}
        {data && data.length > 0 && (
          <ul>
            {data.map((n) => {
              const { Icon, cls } = icons[n.kind];
              const unread = !n.read && !readIds.includes(n.id);
              return (
                <li key={n.id}>
                  <Link to={n.href} className="transition-ui flex gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-surface-2">
                    <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', cls)} aria-hidden>
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm', unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{message(n)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{formatDate(n.createdAt, lang, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                    </span>
                    {unread && (
                      <>
                        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />
                        <span className="sr-only">{t('a11y.unreadCount', { count: 1 })}</span>
                      </>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
