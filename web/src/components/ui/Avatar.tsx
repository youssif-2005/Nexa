import * as RA from '@radix-ui/react-avatar';
import { cn } from '@/lib/cn';

export function Avatar({ name, src, size = 'md', className }: { name: string; src?: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('');
  const sizes = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-14 text-lg' };
  return (
    <RA.Root className={cn('inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-primary-soft', sizes[size], className)}>
      {src && <RA.Image src={src} alt={name} className="size-full object-cover" />}
      <RA.Fallback className="font-semibold text-on-primary-soft" aria-label={name}>
        {initials}
      </RA.Fallback>
    </RA.Root>
  );
}
