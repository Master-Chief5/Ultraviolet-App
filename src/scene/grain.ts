/**
 * Film grain as a tiny tiling PNG generated once at runtime. The grain lives in a CSS layer at
 * device resolution (the canvas underneath is rendered smaller and upscaled), so it stays crisp
 * and also works over the CSS fallback when WebGL is unavailable.
 */

export const GRAIN_TILE = 160;

let cached: string | null | undefined;

/** Data URL of the grain tile, or null when a 2D canvas is not available. */
export function grainTileUrl(): string | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (typeof document === 'undefined') return cached;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = GRAIN_TILE;
    canvas.height = GRAIN_TILE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return cached;
    const image = ctx.createImageData(GRAIN_TILE, GRAIN_TILE);
    const data = image.data;
    let s = 0x2f6e2b1;
    const rand = (): number => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
    for (let i = 0; i < GRAIN_TILE * GRAIN_TILE; i++) {
      // roughly gaussian around zero: light specks and dark specks in equal measure
      const g = (rand() + rand() + rand() + rand() - 2) / 2;
      const o = i * 4;
      if (g > 0) {
        data[o] = 255;
        data[o + 1] = 240;
        data[o + 2] = 218;
      } else {
        data[o] = 14;
        data[o + 1] = 8;
        data[o + 2] = 6;
      }
      data[o + 3] = Math.min(255, Math.round(Math.abs(g) * 255 * 1.9));
    }
    ctx.putImageData(image, 0, 0);
    cached = `url(${canvas.toDataURL('image/png')})`;
  } catch {
    cached = null;
  }
  return cached;
}
