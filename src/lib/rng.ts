/** Small deterministic PRNG utilities (so "today's reading" is stable for the day and testable). */

/** FNV-1a string hash → uint32. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: fast, well-distributed 32-bit PRNG. Returns a function yielding floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A PRNG seeded from any number of string/number parts. */
export function seededRandom(...parts: Array<string | number>): () => number {
  return mulberry32(hashString(parts.join('|')));
}

/** Uniform pick from a non-empty array. */
export function pick<T>(items: readonly T[], rand: () => number): T {
  return items[Math.min(items.length - 1, Math.floor(rand() * items.length))];
}

/** A fresh random 32-bit seed (crypto when available). */
export function randomSeed(): number {
  try {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0];
  } catch {
    return Math.floor(Math.random() * 0xffffffff) >>> 0;
  }
}

/** URL-safe unique id (time-sortable prefix + randomness). */
export function uid(): string {
  const t = Date.now().toString(36);
  let r = '';
  try {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    for (const b of a) r += (b % 36).toString(36);
  } catch {
    r = Math.random().toString(36).slice(2, 10);
  }
  return `${t}-${r}`;
}
