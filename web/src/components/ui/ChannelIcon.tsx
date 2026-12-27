import { cn } from '@/lib/cn';
import type { InboxChannel } from '@/api/types';

/** One-color channel marks, so they sit quietly in the brand's own colors. */
export function ChannelIcon({ channel, className }: { channel: InboxChannel; className?: string }) {
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <svg viewBox="0 0 24 24" className={cn('size-5 shrink-0', className)} aria-hidden>
      {channel === 'telegram' && <path fill="currentColor" d="M21.3 3.3 2.9 10.4c-1 .4-1 1.7.1 2l4.6 1.5 1.8 5.4c.3.9 1.4 1.1 2 .4l2.5-2.6 4.6 3.4c.7.5 1.7.1 1.9-.8L23 4.7c.2-1-.8-1.8-1.7-1.4ZM8.9 13.4l8.7-5.6-6.9 6.9-.3 3-1.5-4.3Z" />}
      {channel === 'facebook' && <path fill="currentColor" d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3V2Z" />}
      {channel === 'instagram' && (
        <g {...line}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <path d="M17 7h.01" />
        </g>
      )}
      {channel === 'whatsapp' && (
        <g {...line}>
          <path d="m3 21 1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
          <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
        </g>
      )}
    </svg>
  );
}
