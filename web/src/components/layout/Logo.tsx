import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

const facets = [
  { id: 'a', d: 'M0 99 155 287.5V591H0Z', v: [0, 99, 0, 591] },
  { id: 'd', d: 'M648 99V591H493V287.5Z', v: [0, 99, 0, 591] },
  { id: 'b', d: 'M0 99 155 0 324 253V493Z', v: [0, 0, 324, 493] },
  { id: 'c', d: 'M324 253 493 0 648 99 324 493Z', v: [648, 0, 324, 493] },
] as const;

/** The MINTA icon: one ribbon folded into an M, from violet (the AI) to cyan (the result). Never mirrored. */
export function LogoMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 648 591" className={cn('h-7 w-auto shrink-0', className)} aria-hidden>
      <defs>
        {facets.map(({ id: f, v }) => (
          <linearGradient key={f} id={`${id}${f}`} gradientUnits="userSpaceOnUse" x1={v[0]} y1={v[1]} x2={v[2]} y2={v[3]}>
            <stop offset="0" stopColor={`var(--logo-${f}1)`} />
            <stop offset="1" stopColor={`var(--logo-${f}2)`} />
          </linearGradient>
        ))}
      </defs>
      {facets.map(({ id: f, d }) => (
        <path key={f} d={d} fill={`url(#${id}${f})`} />
      ))}
    </svg>
  );
}

/** The name, drawn (not typed) so it looks the same everywhere: the A has no bar, only the connecting dot. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 960 217" className={cn('h-5 w-auto shrink-0', className)} aria-hidden>
      <path
        fill="var(--logo-word)"
        d="M0 0H37L104 101 171 0H208V217H171V67L104 169 37 67V217H0ZM264 0H301V217H264ZM357 0H394L498 149V0H535V217H498L394 67V217H357ZM579 0H747V37H681V217H645V37H579ZM838 0H878L960 217H920L858 54 796 217H756Z"
      />
      <circle cx="858" cy="177" r="21.5" fill="var(--logo-dot)" />
    </svg>
  );
}

export function Logo({ to = '/app', className }: { to?: string; className?: string }) {
  const { t } = useTranslation();
  return (
    // Left to right in both languages: the mark always comes before the name.
    <Link to={to} dir="ltr" className={cn('inline-flex items-center gap-2.5 rounded-md', className)} aria-label={t('common.appName')}>
      <LogoMark />
      <Wordmark />
    </Link>
  );
}
