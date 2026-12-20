import { forwardRef, useMemo } from 'react';
import { brandTextCandidates, contrastRatio, readableOn } from '@/lib/color';
import type { GeneratedImage, ImageRatio } from '@/api/types';

/**
 * Placeholder for an AI image. It draws a branded composition from the
 * image's fields (style, ratio, colors, seed, prompt) so the demo shows what
 * the brand would get. The real image model returns a picture URL instead.
 * Colors come only from the image record (customer brand or style palette),
 * and the component is always rendered inside a BrandSurface.
 */

export const ratioSize: Record<ImageRatio, [number, number]> = { post: [1080, 1080], story: [1080, 1920], cover: [1920, 1080] };
export const ratioClass: Record<ImageRatio, string> = { post: 'aspect-square', story: 'aspect-[9/16]', cover: 'aspect-video' };

function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Breaks the prompt into at most 3 short lines for the headline. */
function headlineLines(prompt: string, perLine: number) {
  const words = prompt.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > perLine && line) {
      lines.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > 3) {
    lines.length = 3;
    lines[2] = `${lines[2]}…`;
  }
  return lines;
}

const cssVar = (name: string) => (typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(name).trim());

interface Props {
  image: GeneratedImage;
  className?: string;
}

export const ImageArt = forwardRef<SVGSVGElement, Props>(function ImageArt({ image, className }, ref) {
  const [w, h] = ratioSize[image.ratio];
  // Each image in a run rotates which brand color plays which role, so the 4 results really differ.
  const c = image.colors;
  const variant = image.seed % 3;
  const { primary, secondary, accent } = variant === 1 ? { primary: c.secondary, secondary: c.primary, accent: c.accent } : variant === 2 ? { primary: c.accent, secondary: c.secondary, accent: c.primary } : c;
  const flip = Math.floor(image.seed / 3) % 2 === 1;
  const art = useMemo(() => {
    const r = rng(image.seed + 7);
    const candidates = brandTextCandidates();
    const on = (bg: string) => readableOn(bg, candidates).color;
    const font = cssVar('--font-heading') || 'sans-serif';
    const min = Math.min(w, h);
    const perLine = image.ratio === 'cover' ? 22 : image.ratio === 'story' ? 13 : 15;
    const lines = headlineLines(image.prompt, perLine);
    const size = min * (image.ratio === 'cover' ? 0.085 : 0.095);
    return { r, on, font, min, lines, size };
  }, [image.seed, image.prompt, image.ratio, w, h]);
  const { r, on, font, min, lines, size } = art;

  const headline = (cx: number, cy: number, fill: string, scale = 1) => (
    <text x={cx} y={cy - ((lines.length - 1) * size * 1.25 * scale) / 2} textAnchor="middle" dominantBaseline="middle" fontFamily={font} fontWeight={700} fontSize={size * scale} fill={fill} direction="rtl">
      {lines.map((l, i) => (
        <tspan key={i} x={cx} dy={i === 0 ? 0 : size * 1.25 * scale}>
          {l}
        </tspan>
      ))}
    </text>
  );

  const mark = (y: number, bg: string) => {
    if (!image.useBrand) return null;
    const rad = min * 0.045;
    const cx = w / 2;
    const initial = (image.brandName.trim()[0] ?? 'N').toUpperCase();
    return (
      <g>
        {image.logoUrl.startsWith('data:') || image.logoUrl.startsWith('/api/') ? (
          <image href={image.logoUrl} x={cx - rad} y={y - rad * 3.2} width={rad * 2} height={rad * 2} preserveAspectRatio="xMidYMid meet" />
        ) : (
          <>
            <circle cx={cx} cy={y - rad * 2.2} r={rad} fill={primary} />
            <text x={cx} y={y - rad * 2.2} textAnchor="middle" dominantBaseline="central" fontFamily={font} fontWeight={700} fontSize={rad} fill={on(primary)}>
              {initial}
            </text>
          </>
        )}
        <text x={cx} y={y} textAnchor="middle" dominantBaseline="middle" fontFamily={font} fontWeight={600} fontSize={min * 0.038} fill={on(bg)} direction="rtl">
          {image.brandName}
        </text>
      </g>
    );
  };

  let body;
  if (image.style === 'bold') {
    const tilt = -12 + r() * 24;
    body = (
      <>
        <rect width={w} height={h} fill={primary} />
        <rect x={-w * 0.2} y={h * (0.55 + r() * 0.1)} width={w * 1.4} height={min * 0.22} fill={accent} transform={`rotate(${tilt} ${w / 2} ${h / 2})`} />
        <circle cx={w * (0.15 + r() * 0.7)} cy={h * 0.2} r={min * 0.09} fill={secondary} opacity={0.9} />
        {headline(w / 2, h * 0.42, on(primary), 1.05)}
        <rect x={w / 2 - min * 0.13} y={h * 0.12 - min * 0.035} width={min * 0.26} height={min * 0.07} rx={min * 0.035} fill={secondary} />
        <text x={w / 2} y={h * 0.12} textAnchor="middle" dominantBaseline="central" fontFamily={font} fontWeight={700} fontSize={min * 0.04} fill={on(secondary)}>
          {image.prompt.match(/[a-z]/i) ? 'NEW' : 'جديد'}
        </text>
        {mark(h * 0.92, primary)}
      </>
    );
  } else if (image.style === 'photo') {
    const gid = `g-${image.id}`;
    body = (
      <>
        <defs>
          <radialGradient id={gid} cx={0.3 + r() * 0.4} cy={0.35} r={0.9}>
            <stop offset="0%" stopColor={secondary} />
            <stop offset="100%" stopColor={accent} />
          </radialGradient>
        </defs>
        <rect width={w} height={h} fill={`url(#${gid})`} />
        {Array.from({ length: 5 }, (_, i) => (
          <circle key={i} cx={w * r()} cy={h * r() * 0.6} r={min * (0.05 + r() * 0.12)} fill={secondary} opacity={0.25} />
        ))}
        <ellipse cx={w / 2} cy={h * 0.6} rx={min * 0.3} ry={min * 0.06} fill={primary} opacity={0.25} />
        <rect x={w / 2 - min * 0.16} y={h * 0.6 - min * 0.42} width={min * 0.32} height={min * 0.42} rx={min * 0.05} fill={primary} />
        <rect x={w / 2 - min * 0.16} y={h * 0.6 - min * 0.3} width={min * 0.32} height={min * 0.08} fill={accent} />
        <rect x={0} y={h * 0.68} width={w} height={h * 0.32} fill={primary} opacity={0.92} />
        {headline(w / 2, h * 0.84, on(primary), 0.62)}
        {image.useBrand && (
          <text x={w * 0.5} y={h * 0.06} textAnchor="middle" dominantBaseline="middle" fontFamily={font} fontWeight={600} fontSize={min * 0.036} fill={on(secondary)}>
            {image.brandName}
          </text>
        )}
      </>
    );
  } else if (image.style === 'illustration') {
    body = (
      <>
        <rect width={w} height={h} fill={secondary} />
        <circle cx={w * 0.5} cy={h * 0.58} r={min * 0.3} fill={accent} opacity={0.25} />
        <path d={`M ${w * 0.5 - min * 0.18} ${h * 0.5} h ${min * 0.36} l -${min * 0.04} ${min * 0.3} h -${min * 0.28} z`} fill={primary} />
        <path d={`M ${w * 0.5 + min * 0.17} ${h * 0.53} a ${min * 0.07} ${min * 0.07} 0 1 1 0 ${min * 0.14}`} fill="none" stroke={primary} strokeWidth={min * 0.025} />
        {[-1, 0, 1].map((k) => (
          <path key={k} d={`M ${w * 0.5 + k * min * 0.07} ${h * 0.47} q ${min * 0.03} -${min * 0.05} 0 -${min * 0.1} q -${min * 0.03} -${min * 0.05} 0 -${min * 0.1}`} fill="none" stroke={accent} strokeWidth={min * 0.015} strokeLinecap="round" />
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <circle key={i} cx={w * (0.1 + r() * 0.8)} cy={h * (0.35 + r() * 0.5)} r={min * 0.012} fill={primary} opacity={0.5} />
        ))}
        {headline(w / 2, flip ? h * 0.8 : h * 0.2, contrastRatio(primary, secondary) >= 3 ? primary : on(secondary))}
        {mark(flip ? h * 0.12 : h * 0.93, secondary)}
      </>
    );
  } else if (image.style === 'festive') {
    body = (
      <>
        <rect width={w} height={h} fill={primary} />
        {Array.from({ length: 28 }, (_, i) => {
          const x = w * r();
          const y = h * r();
          const s = min * (0.008 + r() * 0.018);
          return i % 3 === 0 ? (
            <path key={i} d={`M ${x} ${y - s * 2} L ${x + s * 0.6} ${y - s * 0.6} L ${x + s * 2} ${y} L ${x + s * 0.6} ${y + s * 0.6} L ${x} ${y + s * 2} L ${x - s * 0.6} ${y + s * 0.6} L ${x - s * 2} ${y} L ${x - s * 0.6} ${y - s * 0.6} Z`} fill={accent} />
          ) : (
            <circle key={i} cx={x} cy={y} r={s} fill={i % 2 ? secondary : accent} opacity={0.85} />
          );
        })}
        <rect x={w / 2 - min * 0.38} y={h / 2 - min * 0.24} width={min * 0.76} height={min * 0.48} rx={min * 0.05} fill={secondary} />
        {headline(w / 2, h / 2, on(secondary), 0.8)}
        {mark(h * 0.92, primary)}
      </>
    );
  } else {
    body = (
      <>
        <rect width={w} height={h} fill={secondary} />
        <circle cx={w * (0.2 + r() * 0.6)} cy={h * (0.25 + r() * 0.2)} r={min * 0.34} fill={accent} opacity={0.18} />
        <rect x={w / 2 - min * 0.08} y={h * 0.62} width={min * 0.16} height={min * 0.012} rx={min * 0.006} fill={accent} />
        {headline(w / 2, flip ? h * 0.3 : h * 0.47, on(secondary))}
        {mark(h * 0.9, secondary)}
      </>
    );
  }

  return (
    <svg ref={ref} viewBox={`0 0 ${w} ${h}`} xmlns="http://www.w3.org/2000/svg" role="img" aria-label={image.prompt} className={className} preserveAspectRatio="xMidYMid slice">
      {body}
    </svg>
  );
});

/** Renders the SVG to a PNG file and downloads it. */
export async function downloadPng(svg: SVGSVGElement, image: GeneratedImage, fileName: string) {
  const [w, h] = ratioSize[image.ratio];
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('png');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(png);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}
