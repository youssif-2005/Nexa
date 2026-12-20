/**
 * Small image helpers for onboarding: shrink an uploaded logo so it can be kept in the
 * saved draft, and read its main colors (the "AI" color inference in the mock layer).
 */

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image_load_failed'));
    img.src = src;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Scales an image down to fit `max` px (keeps transparency) and returns a PNG data URL. */
export async function shrinkImage(file: File, max = 256): Promise<string> {
  const img = await loadImage(await readFileAsDataUrl(file));
  const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
  const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();

function saturation(r: number, g: number, b: number) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  if (max === min) return 0;
  return l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
}

const lightness = (r: number, g: number, b: number) => (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Reads the dominant colors of an image. Ignores transparent and near-white pixels,
 * groups similar colors, and returns up to `count` distinct hex colors, most common first.
 */
export async function dominantColors(src: string, count = 3): Promise<string[]> {
  const img = await loadImage(src);
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128 || lightness(r, g, b) > 0.94) continue;
    const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }

  const ranked = [...buckets.values()]
    .map((c) => ({ n: c.n, rgb: [c.r / c.n, c.g / c.n, c.b / c.n].map(Math.round) }))
    // Favor colorful pixels a little so anti-aliasing greys don't win.
    .sort((x, y) => y.n * (0.6 + saturation(...(y.rgb as [number, number, number]))) - x.n * (0.6 + saturation(...(x.rgb as [number, number, number]))));

  const picked: number[][] = [];
  for (const c of ranked) {
    if (picked.every((p) => distance(p, c.rgb) > 70)) picked.push(c.rgb);
    if (picked.length === count) break;
  }
  return picked.map(([r, g, b]) => toHex(r, g, b));
}

/** A very light tint of a color, used as the secondary (background) brand color. */
export function tint(hex: string, amount = 0.88): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v: number) => Math.round(v + (255 - v) * amount);
  return toHex(mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255));
}
