import { useMemo, type HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { brandSurfaceVars, type BrandColors } from '@/lib/color';

interface BrandSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  colors: Partial<BrandColors>;
}

/**
 * The ONLY place customer brand colors enter the UI. It scopes --brand-*
 * variables (and the computed readable text colors --brand-on-*) to this
 * element, so previews and generated content use the customer's colors while
 * the MINTA interface around them keeps its own tokens.
 */
export function BrandSurface({ colors, className, style, ...props }: BrandSurfaceProps) {
  const vars = useMemo(() => brandSurfaceVars(colors), [colors]);
  return <div className={cn('brand-surface', className)} style={{ ...vars, ...style }} {...props} />;
}
