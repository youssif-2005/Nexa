import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import type { StyleRect } from '@/api/types';

export type BoxKind = 'artwork' | 'caption' | 'product';
/** The product box is optional: it marks where the product sits inside the artwork. */
export type Boxes = { artwork: StyleRect; caption: StyleRect; product?: StyleRect };

const TONE: Record<BoxKind, { border: string; chip: string; dot: string }> = {
  artwork: { border: 'border-primary', chip: 'bg-primary text-on-primary', dot: 'bg-primary' },
  caption: { border: 'border-accent', chip: 'bg-accent text-on-accent', dot: 'bg-accent' },
  product: { border: 'border-success', chip: 'bg-success-soft text-on-success-soft', dot: 'bg-success' },
};
export const boxDot = (kind: BoxKind) => TONE[kind].dot;

/** A first product box: the middle of the artwork. */
export function defaultProductBox(art: StyleRect): StyleRect {
  return { x: art.x + art.w * 0.25, y: art.y + art.h * 0.25, w: art.w * 0.5, h: art.h * 0.5 };
}

const MIN = 0.05; // smallest box side, as a share of the screenshot
const STEP = 0.01;
type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

// The lower limit wins: rounding can make `hi` a hair below 0, and the server refuses a box that starts outside.
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Sensible first boxes: a square artwork near the top, the caption under it. The owner must still check both. */
export function defaultBoxes(width: number, height: number): Boxes {
  const square = clamp(width / height, 0.2, 0.8);
  const artY = clamp(0.1, 0, 1 - square - 0.2);
  const capY = clamp(artY + square + 0.02, 0, 0.85);
  return {
    artwork: { x: 0, y: artY, w: 1, h: square },
    caption: { x: 0.04, y: capY, w: 0.92, h: clamp(0.14, MIN, 1 - capY) },
  };
}

function apply(r: StyleRect, handle: Handle, dx: number, dy: number): StyleRect {
  if (handle === 'move') return { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
  let { x, y, w, h } = r;
  if (handle === 'nw' || handle === 'sw') {
    const nx = clamp(x + dx, 0, x + w - MIN);
    w += x - nx;
    x = nx;
  } else w = clamp(w + dx, MIN, 1 - x);
  if (handle === 'nw' || handle === 'ne') {
    const ny = clamp(y + dy, 0, y + h - MIN);
    h += y - ny;
    y = ny;
  } else h = clamp(h + dy, MIN, 1 - y);
  return { x, y, w, h };
}

/**
 * The screenshot with two adjustable boxes on top (artwork and caption). Pointer events cover mouse,
 * pen and touch; each box also moves with the arrow keys (Shift + arrows resizes).
 * The surface is laid out left-to-right on purpose: box coordinates are image pixels, not reading order.
 */
export function CropEditor({ src, boxes, onChange }: { src: string; boxes: Boxes; onChange: (b: Boxes) => void }) {
  const { t } = useTranslation();
  const surface = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: BoxKind; handle: Handle; x: number; y: number; start: StyleRect } | null>(null);
  const kinds = (['artwork', 'caption', 'product'] as BoxKind[]).filter((k) => boxes[k]);
  const [active, setActive] = useState<BoxKind | null>(null);

  const begin = (e: ReactPointerEvent, kind: BoxKind, handle: Handle) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, handle, x: e.clientX, y: e.clientY, start: boxes[kind]! };
    setActive(kind);
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    const el = surface.current;
    if (!d || !el) return;
    const rect = el.getBoundingClientRect();
    const dx = (e.clientX - d.x) / rect.width;
    const dy = (e.clientY - d.y) / rect.height;
    onChange({ ...boxes, [d.kind]: apply(d.start, d.handle, dx, dy) });
  };
  const end = () => {
    drag.current = null;
    setActive(null);
  };
  const onKey = (e: KeyboardEvent, kind: BoxKind) => {
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    onChange({ ...boxes, [kind]: apply(boxes[kind]!, e.shiftKey ? 'se' : 'move', d[0], d[1]) });
  };

  return (
    <div ref={surface} dir="ltr" className="relative w-full touch-none select-none overflow-hidden rounded-lg border border-border bg-surface-2" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <img src={src} alt={t('stylePage.crop.screenshotAlt')} className="block h-auto w-full" draggable={false} />
      {kinds.map((kind) => {
        const r = boxes[kind]!;
        const tone = TONE[kind].border;
        const chip = TONE[kind].chip;
        return (
          <div
            key={kind}
            role="group"
            tabIndex={0}
            aria-label={t('stylePage.crop.boxLabel', { box: t(`stylePage.crop.${kind}`) })}
            aria-describedby="crop-keys"
            onKeyDown={(e) => onKey(e, kind)}
            onPointerDown={(e) => begin(e, kind, 'move')}
            className={cn('absolute cursor-move border-2 border-dashed outline-none focus-visible:ring-4 focus-visible:ring-ring', tone, active === kind && 'border-solid')}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
          >
            <span className={cn('pointer-events-none absolute start-0 top-0 rounded-ee-md px-2 py-0.5 text-xs font-semibold', chip)}>{t(`stylePage.crop.${kind}`)}</span>
            {(['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => (
              <span
                key={h}
                aria-hidden
                onPointerDown={(e) => begin(e, kind, h)}
                className={cn('absolute grid size-11 place-items-center', h[0] === 'n' ? '-top-5' : '-bottom-5', h[1] === 'w' ? '-left-5' : '-right-5', h === 'nw' || h === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize')}
              >
                <span className={cn('size-4 rounded-full border-2 bg-surface', tone)} />
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Exactly what will be cropped, at the box's real aspect ratio (scaled to the preview width). */
export function CropPreview({ src, rect, width, height, label }: { src: string; rect: StyleRect; width: number; height: number; label: string }) {
  const ratio = (rect.w * width) / (rect.h * height);
  const pos = (start: number, size: number) => (size >= 0.999 ? 0 : (start / (1 - size)) * 100);
  return (
    <div
      role="img"
      aria-label={label}
      dir="ltr"
      className="w-full rounded-md border border-border bg-surface-2 bg-no-repeat"
      style={{
        aspectRatio: String(ratio),
        backgroundImage: `url("${src}")`,
        backgroundSize: `${100 / rect.w}% ${100 / rect.h}%`,
        backgroundPosition: `${pos(rect.x, rect.w)}% ${pos(rect.y, rect.h)}%`,
      }}
    />
  );
}
