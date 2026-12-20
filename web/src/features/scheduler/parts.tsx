import { Bot, PartyPopper, Send, ShieldCheck, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatTime } from '@/lib/format';
import { useBrandKit, useImages } from '@/api/hooks';
import type { GeneratedImage, Platform, ScheduledPost } from '@/api/types';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { BrandLogo } from '@/features/onboarding/BrandLogo';
import { ImageThumb } from '@/features/images/ImageCard';
import { useLang } from '@/features/analyst/AnalysisView';
import { useWhen } from '@/features/dashboard/widgets';

/** Statuses still in the queue: they can be edited, moved or deleted. */
export const queueStatuses: ScheduledPost['status'][] = ['pending', 'scheduled', 'draft'];
/** Statuses that already happened: they live in the publishing log. */
export const logStatuses: ScheduledPost['status'][] = ['published', 'failed', 'missed'];

export const byTime = (a: ScheduledPost, b: ScheduledPost) => a.scheduledAt.localeCompare(b.scheduledAt);

/** Weekday name for 0 = Sunday ... 6 = Saturday. */
export function useDayName() {
  const lang = useLang();
  // 4 January 2026 is a Sunday.
  return (day: number, style: 'long' | 'short' = 'long') => formatDate(new Date(2026, 0, 4 + day), lang, { weekday: style });
}

/** "19:00" in the user's format (7:00 PM in English). */
export function useClock() {
  const lang = useLang();
  return (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return formatTime(new Date(2026, 0, 4, h, m), lang);
  };
}

export function PlatformIcon({ platform, className }: { platform: Platform; className?: string }) {
  // Only Telegram publishes in the MVP; the others share one icon until they ship.
  return <Send className={cn('rtl-flip size-3.5', className)} aria-hidden data-platform={platform} />;
}

/** The image a post carries: an Image Studio image ("image:<id>"), or none. */
export function usePostImage(post: Pick<ScheduledPost, 'imageUrl'>): GeneratedImage | undefined {
  const images = useImages();
  const id = post.imageUrl?.startsWith('image:') ? post.imageUrl.slice(6) : undefined;
  return id ? images.data?.find((i) => i.id === id) : undefined;
}

/** Small preview: the post's image, or the brand logo on the brand color. */
export function PostThumb({ post, className = 'size-16' }: { post: Pick<ScheduledPost, 'imageUrl'>; className?: string }) {
  const { t } = useTranslation();
  const image = usePostImage(post);
  const { data: brand } = useBrandKit();
  if (image) {
    return (
      <div className={cn('shrink-0 overflow-hidden rounded-md border border-border', className)}>
        <ImageThumb image={image} className="!aspect-auto size-full" />
      </div>
    );
  }
  if (!brand) return <div className={cn('shrink-0 rounded-md bg-surface-2', className)} aria-hidden />;
  return (
    <BrandSurface colors={brand.colors} className={cn('grid shrink-0 place-items-center overflow-hidden rounded-md border border-border', className)} style={{ background: 'var(--brand-secondary)' }}>
      <BrandLogo logo={brand.logo_url} name={brand.brand_name} alt={t('dashboard.approvals.previewAlt')} className="size-full p-2" />
    </BrandSurface>
  );
}

const sourceIcon = { autopilot: Bot, manual: User, occasion: PartyPopper } as const;

/** Platform, time, status and who made the post. Status is always icon + text. */
export function PostMeta({ post, showStatus = true }: { post: ScheduledPost; showStatus?: boolean }) {
  const { t } = useTranslation();
  const when = useWhen();
  const SourceIcon = sourceIcon[post.source ?? 'manual'];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <PlatformIcon platform={post.platform} />
        {t(`platforms.${post.platform}`)}
      </span>
      <time dateTime={post.scheduledAt} className="tabular">
        {when(post.scheduledAt)}
      </time>
      {showStatus && <StatusBadge status={post.status} />}
      <span className="inline-flex items-center gap-1">
        <SourceIcon className="size-3.5" aria-hidden />
        {t(`scheduler.queue.source.${post.source ?? 'manual'}`)}
      </span>
      {post.sensitive && (
        <Badge tone="warning" icon={<ShieldCheck className="size-3.5" aria-hidden />}>
          {t('scheduler.queue.sensitive')}
        </Badge>
      )}
    </div>
  );
}
