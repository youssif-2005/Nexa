import type { CSSProperties } from 'react';
import type { ProductPhoto } from '@/api/types';

/** A checkerboard from theme tokens, so transparent cutouts read as transparent in both themes. */
export const checker: CSSProperties = {
  backgroundColor: 'var(--color-surface)',
  backgroundImage:
    'linear-gradient(45deg, var(--color-surface-2) 25%, transparent 25%), linear-gradient(-45deg, var(--color-surface-2) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--color-surface-2) 75%), linear-gradient(-45deg, transparent 75%, var(--color-surface-2) 75%)',
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
};

/** What generation will use: the cutout when it is ready and the owner did not pick the original. */
export const photoSrc = (p: ProductPhoto) => (!p.useOriginal && p.cutoutStatus === 'ready' && p.cutoutUrl ? p.cutoutUrl : (p.originalUrl ?? ''));

export const ANGLES = ['top', 'front', 'side', 'detail', 'packaged', 'other'] as const;
export const MAX_PHOTOS = 6;
