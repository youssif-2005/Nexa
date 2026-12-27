import { cn } from '@/lib/cn';
import type { LogoStyle } from './store';

/** Maps a Brand Kit font name to the self-hosted font variable for previews. */
export function fontVar(name?: string) {
  return name?.startsWith('Readex') ? 'var(--font-readex)' : 'var(--font-plex)';
}

const initialOf = (name: string) => (name.trim()[0] ?? 'N').toUpperCase();

/**
 * Renders the brand logo: an uploaded image (data URL) or an AI placeholder ("generated:<style>").
 * Must sit inside a BrandSurface so --brand-* colors are defined.
 */
export function BrandLogo({ logo, name, alt, className }: { logo: string; name: string; alt: string; className?: string }) {
  if (logo.startsWith('generated:')) {
    const style = logo.slice('generated:'.length) as LogoStyle;
    return <GeneratedLogo style={style} name={name} label={alt} className={className} />;
  }
  if (!logo) return <GeneratedLogo style="monogram" name={name} label={alt} className={className} />;
  return <img src={logo} alt={alt} className={cn('object-contain', className)} />;
}

export function GeneratedLogo({ style, name, label, className }: { style: LogoStyle; name: string; label: string; className?: string }) {
  const initial = initialOf(name);
  if (style === 'wordmark')
    return (
      <span role="img" aria-label={label} className={cn('@container flex w-full flex-col items-center justify-center gap-1 px-2', className)}>
        <span className="max-w-full truncate font-heading text-[min(1.25rem,14cqw)] font-bold" style={{ color: 'var(--brand-primary-on-secondary)' }}>
          {name || initial}
        </span>
        <span className="h-1 w-[min(2.5rem,30cqw)] rounded-full" style={{ background: 'var(--brand-accent)' }} />
      </span>
    );
  if (style === 'badge')
    return (
      <span role="img" aria-label={label} className={cn('@container grid w-full place-items-center', className)}>
        <span className="relative grid size-[min(4rem,72cqw)] place-items-center rounded-[22%] border-[min(4px,3cqw)] font-heading text-[min(1.875rem,32cqw)] font-bold" style={{ background: 'var(--brand-secondary)', color: 'var(--brand-primary-on-secondary)', borderColor: 'var(--brand-primary)' }}>
          {initial}
          <span className="absolute -end-[8%] -top-[8%] size-[30%] rounded-full border-2" style={{ background: 'var(--brand-accent)', borderColor: 'var(--brand-secondary)' }} />
        </span>
      </span>
    );
  return (
    <span role="img" aria-label={label} className={cn('@container grid w-full place-items-center', className)}>
      <span className="grid size-[min(4rem,80cqw)] place-items-center rounded-full font-heading text-[min(1.875rem,36cqw)] font-bold" style={{ background: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }}>
        {initial}
      </span>
    </span>
  );
}
