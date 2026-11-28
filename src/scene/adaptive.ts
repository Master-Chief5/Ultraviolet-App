/**
 * Adaptive quality controller for the backdrop.
 *
 * It only ever sees frame intervals (and optionally measured GPU time) and answers one question:
 * which rung of the quality ladder should we be on? It is deliberately conservative so the picture
 * never "pumps":
 *  - decisions are made on windows of frames, after a warm-up, never on single spikes;
 *  - stepping down is quick; stepping back up needs a long calm spell that triples after each try;
 *  - an upgrade that causes slow frames is reverted and that rung is never tried again;
 *  - if two downgrades in a row do not make frames faster, something else is limiting the frame
 *    rate (iOS low-power mode, a throttled tab, a busy main thread) — we undo them and stop adapting;
 *  - when even the lowest rung cannot animate smoothly we hold a single still frame instead.
 */

export interface QualityLevel {
  /** Upper bound on canvas pixels per CSS pixel. */
  dprCap: number;
  /** Upper bound on total canvas pixels. */
  pixelBudget: number;
  /** 0 = fewer fetches (no cloud relighting, no ridge detail, fewer motes), 1 = everything. */
  detail: 0 | 1;
}

export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { dprCap: 0.5, pixelBudget: 300_000, detail: 0 },
  { dprCap: 0.75, pixelBudget: 600_000, detail: 0 },
  { dprCap: 1.0, pixelBudget: 1_000_000, detail: 1 },
  { dprCap: 1.25, pixelBudget: 1_500_000, detail: 1 },
  { dprCap: 1.5, pixelBudget: 2_200_000, detail: 1 },
];

export const MAX_LEVEL = QUALITY_LEVELS.length - 1;

export interface AdaptiveOptions {
  /** Starting rung. */
  start: number;
  /** When false the level never changes (quality "low" / "high"). */
  adapt: boolean;
  /** Lowest / highest rung allowed. */
  min?: number;
  max?: number;
  /** Returns true if moving between two rungs would actually change what is rendered. */
  differs?: (a: number, b: number) => boolean;
}

const WINDOW_FRAMES = 40;
const WINDOW_MIN_MS = 600;
const WARMUP_FRAMES = 14;
/** Slower than ~46 fps on average counts as struggling. */
const SLOW_MS = 21.5;
/** Faster than ~54 fps on average counts as comfortable. */
const GOOD_MS = 18.5;
/** Below ~22 fps at the lowest rung we stop animating. */
const HOPELESS_MS = 45;
const SPIKE_MS = 250;
const GPU_SLOW_MS = 13;
const GPU_ROOM_MS = 3.5;
const FIRST_UP_WAIT_MS = 5000;

export type AdaptiveEvent = 'none' | 'down' | 'up' | 'revert' | 'locked' | 'still';

export class AdaptiveQuality {
  level: number;
  /** True once we have given up on animating; the engine renders single frames on demand. */
  still = false;
  /** True once adaptation has concluded that resolution is not the bottleneck. */
  locked = false;

  private readonly adapt: boolean;
  private readonly min: number;
  private ceiling: number;
  private readonly differs: (a: number, b: number) => boolean;

  private warmup = WARMUP_FRAMES;
  private sum = 0;
  private count = 0;
  private gpuSum = 0;
  private gpuCount = 0;

  private calmMs = 0;
  private upWaitMs = FIRST_UP_WAIT_MS;
  private probeFrom = -1;
  private probeWindows = 0;
  private lastDownAvg = 0;
  private noGain = 0;
  private levelBeforeNoGain = -1;

  constructor(opts: AdaptiveOptions) {
    this.adapt = opts.adapt;
    this.min = Math.max(0, opts.min ?? 0);
    this.ceiling = Math.min(MAX_LEVEL, opts.max ?? MAX_LEVEL);
    this.level = Math.min(this.ceiling, Math.max(this.min, opts.start));
    this.differs = opts.differs ?? (() => true);
  }

  /** Call after anything that makes the next frames unrepresentative (resize, tab switch, cross-fade). */
  settle(): void {
    this.warmup = WARMUP_FRAMES;
    this.sum = 0;
    this.count = 0;
    this.gpuSum = 0;
    this.gpuCount = 0;
  }

  /**
   * Feed one rendered-frame interval. Returns what changed, if anything; the caller re-reads
   * `level` / `still`.
   */
  sample(dtMs: number, gpuMs: number | null = null): AdaptiveEvent {
    if (!this.adapt || this.still) return 'none';
    if (!(dtMs > 0) || dtMs > SPIKE_MS) {
      // a hitch (GC, tab switch, shader upload) says nothing about steady-state cost
      this.settle();
      return 'none';
    }
    if (this.warmup > 0) {
      this.warmup--;
      return 'none';
    }
    this.sum += dtMs;
    this.count++;
    if (gpuMs != null) {
      this.gpuSum += gpuMs;
      this.gpuCount++;
    }
    if (this.count < WINDOW_FRAMES && this.sum < WINDOW_MIN_MS * 4) return 'none';
    if (this.sum < WINDOW_MIN_MS) return 'none';

    const windowMs = this.sum;
    const avg = this.sum / this.count;
    const gpu = this.gpuCount > 0 ? this.gpuSum / this.gpuCount : null;
    this.sum = 0;
    this.count = 0;
    this.gpuSum = 0;
    this.gpuCount = 0;
    return this.decide(avg, gpu, windowMs);
  }

  private decide(avg: number, gpu: number | null, windowMs: number): AdaptiveEvent {
    const slow = avg > SLOW_MS || (gpu != null && gpu > GPU_SLOW_MS);

    if (this.locked) {
      return 'none';
    }

    if (slow) {
      this.calmMs = 0;

      if (this.probeFrom >= 0) {
        // the upgrade we just tried is too expensive: go back and never try it again
        this.level = this.probeFrom;
        this.ceiling = this.probeFrom;
        this.probeFrom = -1;
        this.warmup = WARMUP_FRAMES;
        return 'revert';
      }

      if (this.lastDownAvg > 0) {
        if (avg > this.lastDownAvg * 0.88) this.noGain++;
        else this.noGain = 0;
      }
      if (this.noGain >= 2) {
        // rendering fewer pixels is not helping — the frame rate is capped by something else
        this.locked = true;
        if (this.levelBeforeNoGain >= 0) this.level = this.levelBeforeNoGain;
        this.warmup = WARMUP_FRAMES;
        if (avg > HOPELESS_MS * 1.5) {
          this.still = true;
          return 'still';
        }
        return 'locked';
      }

      let next = this.level - 1;
      while (next > this.min && !this.differs(this.level, next)) next--;
      if (next >= this.min && this.differs(this.level, next)) {
        if (this.noGain === 0) this.levelBeforeNoGain = this.level;
        this.lastDownAvg = avg;
        this.level = next;
        this.warmup = WARMUP_FRAMES;
        return 'down';
      }
      if (avg > HOPELESS_MS) {
        this.still = true;
        return 'still';
      }
      return 'none';
    }

    // not slow
    this.lastDownAvg = 0;
    this.noGain = 0;
    this.levelBeforeNoGain = -1;

    if (this.probeFrom >= 0) {
      this.probeWindows++;
      if (this.probeWindows >= 3) this.probeFrom = -1; // the upgrade held
      return 'none';
    }

    const comfortable = avg < GOOD_MS && (gpu == null || gpu < GPU_ROOM_MS * 2);
    if (!comfortable) {
      this.calmMs = 0;
      return 'none';
    }
    this.calmMs += windowMs;
    if (this.level >= this.ceiling) return 'none';
    const roomKnown = gpu != null && gpu < GPU_ROOM_MS;
    const waited = this.calmMs >= (roomKnown ? Math.min(this.upWaitMs, 2500) : this.upWaitMs);
    if (!waited) return 'none';

    let next = this.level + 1;
    while (next < this.ceiling && !this.differs(this.level, next)) next++;
    if (!this.differs(this.level, next)) {
      // nothing to gain above this rung on this screen
      this.ceiling = this.level;
      return 'none';
    }
    this.probeFrom = this.level;
    this.probeWindows = 0;
    this.level = next;
    this.calmMs = 0;
    this.upWaitMs *= 3;
    this.warmup = WARMUP_FRAMES;
    return 'up';
  }
}

/** Canvas size for a CSS box at a given rung. */
export function bufferSize(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  level: number,
  maxDimension = 4096,
): { width: number; height: number; scale: number } {
  const q = QUALITY_LEVELS[Math.min(MAX_LEVEL, Math.max(0, level))];
  const cssPixels = Math.max(1, cssWidth * cssHeight);
  let scale = Math.min(q.dprCap, Math.max(0.5, devicePixelRatio), Math.sqrt(q.pixelBudget / cssPixels));
  const longest = Math.max(cssWidth, cssHeight) * scale;
  if (longest > maxDimension) scale *= maxDimension / longest;
  return {
    width: Math.max(2, Math.round(cssWidth * scale)),
    height: Math.max(2, Math.round(cssHeight * scale)),
    scale,
  };
}
