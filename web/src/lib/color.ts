/**
 * Contrast helpers (WCAG 2.x). Used to pick a readable text color on top of
 * customer brand colors, which we never control.
 */
export type Hex = `#${string}`;

function toRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Invalid hex color: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

export function isHex(value: string): value is Hex {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

export function luminance(hex: string) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The two text candidates come from tokens.css (--brand-text-light and
 * --brand-text-dark), so even this logic holds no color of its own.
 */
export function brandTextCandidates(root: Element = document.documentElement): [string, string] {
  const cs = getComputedStyle(root);
  const light = cs.getPropertyValue('--brand-text-light').trim();
  const dark = cs.getPropertyValue('--brand-text-dark').trim();
  if (!isHex(light) || !isHex(dark)) throw new Error('Missing --brand-text-light / --brand-text-dark tokens');
  return [light, dark];
}

/** Returns whichever candidate text color reads best on the given background. */
export function readableOn(
  background: string,
  candidates: [string, string] = brandTextCandidates(),
): { color: string; ratio: number; passesAA: boolean } {
  const [light, dark] = candidates;
  const lightRatio = contrastRatio(background, light);
  const darkRatio = contrastRatio(background, dark);
  const color = lightRatio >= darkRatio ? light : dark;
  const ratio = Math.max(lightRatio, darkRatio);
  return { color, ratio, passesAA: ratio >= 4.5 };
}

export interface BrandColors {
  primary: string;
  secondary: string;
  accent: string;
}

/**
 * CSS variables for a customer-brand surface. Apply them with `style` on the
 * preview container only, never on the app root, so customer colors stay
 * inside previews and generated content.
 */
export function brandSurfaceVars(colors: Partial<BrandColors>): Record<string, string> {
  const candidates = brandTextCandidates();
  const vars: Record<string, string> = {};
  (['primary', 'secondary', 'accent'] as const).forEach((key) => {
    const value = colors[key];
    if (value && isHex(value)) {
      vars[`--brand-${key}`] = value;
      vars[`--brand-on-${key}`] = readableOn(value, candidates).color;
    }
  });
  // Brand primary used as text on the brand background (logos, headings): keep the brand color
  // when it is readable as large text (3:1), otherwise fall back to the computed text color.
  if (colors.primary && colors.secondary && isHex(colors.primary) && isHex(colors.secondary)) {
    vars['--brand-primary-on-secondary'] =
      contrastRatio(colors.primary, colors.secondary) >= 3 ? colors.primary : readableOn(colors.secondary, candidates).color;
  }
  return vars;
}
