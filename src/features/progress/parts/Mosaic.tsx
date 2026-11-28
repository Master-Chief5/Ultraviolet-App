import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { BOOKS, TOTAL_CHAPTERS } from '@/lib/canon';
import type { BookProgress, ProgressSummary } from '@/lib/stats';
import { useMediaQuery, useReducedMotionPref } from '@/hooks/useMotionPref';
import { MotionGlass, cx, fadeUp } from '@/ui';
import { bookCells, fitMosaic, flicker, hitTest, lightDelay, type MosaicLayout } from '../lib/mosaic';
import { useElementWidth } from './useElementWidth';

const LABEL_H = 26;
const ENTRANCE_MS = 1100;

interface Palette {
  lit: [number, number, number];
  litWarm: [number, number, number];
  glow: [number, number, number];
  dim: [number, number, number];
  ring: [number, number, number];
}

function hexToRgb(value: string, fallback: [number, number, number]): [number, number, number] {
  const m = value.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Colours come from the design tokens, read once from :root. */
function readPalette(): Palette {
  const css = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : undefined;
  const v = (name: string) => css?.getPropertyValue(name) ?? '';
  return {
    lit: hexToRgb(v('--gold-200'), [255, 229, 184]),
    litWarm: hexToRgb(v('--amber-400'), [248, 182, 94]),
    glow: hexToRgb(v('--amber-500'), [238, 156, 63]),
    dim: hexToRgb(v('--cream-200'), [242, 225, 200]),
    ring: hexToRgb(v('--cream-50'), [255, 250, 241]),
  };
}

const rgba = (c: [number, number, number], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a: [number, number, number], b: [number, number, number], t: number) =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;

let spriteCache: { key: string; canvas: HTMLCanvasElement } | undefined;

/** A soft amber halo drawn once and stamped behind every lit chapter (cheap, even mid-animation). */
function glowSprite(halo: number, dpr: number, color: [number, number, number]): HTMLCanvasElement | null {
  const key = `${halo}-${dpr}-${color.join(',')}`;
  if (spriteCache?.key === key) return spriteCache.canvas;
  const size = Math.max(2, Math.ceil(halo * 2 * dpr));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const r = size / 2;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, rgba(color, 0.32));
  g.addColorStop(0.45, rgba(color, 0.12));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  spriteCache = { key, canvas };
  return canvas;
}

/** Read flags in canonical chapter order. */
function litFlags(books: readonly BookProgress[]): Uint8Array {
  const out = new Uint8Array(TOTAL_CHAPTERS);
  let i = 0;
  for (const b of books) for (const done of b.chapters) out[i++] = done ? 1 : 0;
  return out;
}

export interface MosaicProps {
  summary: ProgressSummary;
  onOpenBook: (bookId: string, chapter?: number) => void;
}

/**
 * The whole Bible at a glance: 1,189 lights, one per chapter, grouped by book in canonical order,
 * drawn on a single high-DPI canvas. Read chapters glow gold; the rest wait in the dark.
 * Keyboard: the field is one tab stop; arrows move between books, Enter opens one.
 */
export const Mosaic = memo(function Mosaic({ summary, onOpenBook }: MosaicProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const width = useElementWidth(wrapRef);
  const wide = useMediaQuery('(min-width: 900px)');
  const reduced = useReducedMotionPref();
  const palette = useMemo(readPalette, []);
  const lit = useMemo(() => litFlags(summary.books), [summary.books]);

  const layout = useMemo<MosaicLayout | null>(() => {
    if (width < 40) return null;
    const probe = fitMosaic(BOOKS, {
      width: width - 16,
      maxHeight: wide ? 440 : 560,
      groupGap: wide ? 10 : 8,
      labelHeight: LABEL_H,
      testamentGap: 14,
    });
    return probe;
  }, [width, wide]);
  const pad = layout ? Math.ceil(layout.cell * 0.8) : 0;

  const [hover, setHover] = useState(-1);
  const [focusBook, setFocusBook] = useState(-1);
  const [focused, setFocused] = useState(false);
  const progressRef = useRef(reduced ? 1 : 0);
  const startedRef = useRef(false);
  const frameRef = useRef(0);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cssW = layout.width + pad * 2;
    const cssH = layout.height + pad * 2;
    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const t = progressRef.current;
    const { cell } = layout;
    const radius = Math.max(1, cell * 0.28);
    const round = typeof ctx.roundRect === 'function';
    const rect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      if (round) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
      ctx.fill();
    };

    // the dark field
    for (const c of layout.cells) {
      ctx.fillStyle = rgba(palette.dim, c.book % 2 ? 0.075 : 0.115);
      rect(c.x + pad, c.y + pad, cell, cell, radius);
    }

    // the lights: halo first (additive), then the flame
    const total = layout.cells.length;
    const alphas = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      if (!lit[i]) continue;
      alphas[i] = t >= 1 ? 1 : Math.max(0, Math.min(1, (t * 1.3 - lightDelay(i, total)) / 0.3));
    }
    const halo = cell * 1.1;
    const sprite = glowSprite(halo, dpr, palette.glow);
    if (sprite) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < total; i++) {
        const a = alphas[i];
        if (!a) continue;
        const c = layout.cells[i];
        ctx.globalAlpha = a;
        ctx.drawImage(sprite, c.x + pad + cell / 2 - halo, c.y + pad + cell / 2 - halo, halo * 2, halo * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    for (let i = 0; i < total; i++) {
      const a = alphas[i];
      if (!a) continue;
      const c = layout.cells[i];
      ctx.globalAlpha = a;
      ctx.fillStyle = mix(palette.lit, palette.litWarm, flicker(i) * 0.75);
      rect(c.x + pad, c.y + pad, cell, cell, radius);
    }
    ctx.globalAlpha = 1;

    // focus / hover outlines
    ctx.lineWidth = 1;
    if (focusBook >= 0) {
      const { from, to } = bookCells(layout, focusBook);
      ctx.strokeStyle = rgba(palette.ring, 0.9);
      for (let i = from; i <= to; i++) {
        const c = layout.cells[i];
        ctx.strokeRect(c.x + pad - 1.5, c.y + pad - 1.5, cell + 3, cell + 3);
      }
    }
    if (hover >= 0 && hover < total) {
      const c = layout.cells[hover];
      ctx.strokeStyle = rgba(palette.lit, 1);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(c.x + pad - 2, c.y + pad - 2, cell + 4, cell + 4);
    }
  }, [layout, pad, palette, lit, focusBook, hover]);

  // Redraw whenever anything changes (the entrance loop draws by itself while it runs).
  useLayoutEffect(() => {
    if (!frameRef.current) draw();
  }, [draw]);

  // Light the candles once, when the field first scrolls into view.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !layout || startedRef.current) return;
    if (reduced || typeof IntersectionObserver === 'undefined') {
      startedRef.current = true;
      progressRef.current = 1;
      draw();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || startedRef.current) return;
        startedRef.current = true;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          progressRef.current = Math.min(1, (now - start) / ENTRANCE_MS);
          draw();
          frameRef.current = progressRef.current < 1 ? requestAnimationFrame(tick) : 0;
        };
        frameRef.current = requestAnimationFrame(tick);
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [layout, reduced, draw]);

  useEffect(
    () => () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const pointAt = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!layout) return -1;
    const r = e.currentTarget.getBoundingClientRect();
    return hitTest(layout, e.clientX - r.left - pad, e.clientY - r.top - pad, layout.pitch * 0.75);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = focusBook < 0 ? 0 : focusBook;
    let next = current;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(BOOKS.length - 1, current + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, current - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = BOOKS.length - 1;
    else if (e.key === 'PageDown') next = Math.min(BOOKS.length - 1, current + 10);
    else if (e.key === 'PageUp') next = Math.max(0, current - 10);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenBook(BOOKS[current].id);
      return;
    } else return;
    e.preventDefault();
    setFocusBook(next);
  };

  // What the tooltip / live region says.
  let tip: { text: string; x: number; y: number } | null = null;
  if (layout && hover >= 0 && hover < layout.cells.length) {
    const c = layout.cells[hover];
    const book = BOOKS[c.book];
    tip = {
      text: `${book.name} ${c.chapter} · ${lit[hover] ? 'read' : 'not yet read'}`,
      x: c.x + pad + layout.cell / 2,
      y: c.y + pad,
    };
  } else if (layout && focused && focusBook >= 0) {
    const p = summary.books[focusBook];
    const c = layout.cells[layout.bookStart[focusBook]];
    tip = {
      text: `${p.book.name} · ${p.chaptersRead} of ${p.chaptersTotal} read`,
      x: c.x + pad + layout.cell / 2,
      y: c.y + pad,
    };
  }
  const focusText =
    focused && focusBook >= 0
      ? `${summary.books[focusBook].book.name}: ${summary.books[focusBook].chaptersRead} of ${summary.books[focusBook].chaptersTotal} chapters read. Press Enter to open.`
      : '';

  return (
    <MotionGlass as="section" variants={fadeUp} className="progress-card progress-mosaic" aria-labelledby="progress-mosaic-title">
      <header className="progress-card__header">
        <div>
          <span className="eyebrow">The whole Bible at a glance</span>
          <h2 id="progress-mosaic-title" className="display display--sm">
            A field of <em>lights</em>
          </h2>
        </div>
        <p className="progress-card__aside tabular">
          {summary.chaptersRead.toLocaleString()} of {TOTAL_CHAPTERS.toLocaleString()} lit
        </p>
      </header>

      <div
        ref={wrapRef}
        className={cx('progress-mosaic__field', focused && 'progress-mosaic__field--focus')}
        tabIndex={0}
        role="group"
        aria-roledescription="chapter map"
        aria-label={`All ${TOTAL_CHAPTERS.toLocaleString()} chapters, one light each, grouped by book. ${summary.chaptersRead.toLocaleString()} are read. Use the arrow keys to move between books and Enter to open one.`}
        onKeyDown={onKey}
        onFocus={(e) => {
          if (e.target !== e.currentTarget) return;
          setFocused(true);
          if (focusBook < 0) setFocusBook(0);
        }}
        onBlur={() => setFocused(false)}
        data-testid="progress-mosaic"
      >
        {layout && (
          <div className="progress-mosaic__stage" style={{ width: layout.width + pad * 2, height: layout.height + pad * 2 }}>
            <canvas
              ref={canvasRef}
              className="progress-mosaic__canvas"
              style={{ width: layout.width + pad * 2, height: layout.height + pad * 2 }}
              aria-hidden
              onPointerMove={(e) => setHover(pointAt(e))}
              onPointerLeave={() => setHover(-1)}
              onClick={(e) => {
                const i = pointAt(e);
                if (i < 0) return;
                const c = layout.cells[i];
                setFocusBook(c.book);
                onOpenBook(BOOKS[c.book].id, c.chapter);
              }}
            />
            {layout.testaments.map((t) => {
              const tally = summary.testaments[t.id as 'OT' | 'NT'];
              return (
                <div key={t.id} className="progress-mosaic__label" style={{ top: t.y + pad, left: pad, right: pad }} aria-hidden>
                  <span className="eyebrow eyebrow--muted">{t.id === 'OT' ? 'Old Testament' : 'New Testament'}</span>
                  <span className="progress-mosaic__label-count tabular">
                    {tally.chaptersRead} / {tally.chaptersTotal}
                  </span>
                </div>
              );
            })}
            {tip && (
              <div className="progress-mosaic__tip" style={{ left: tip.x, top: tip.y }} aria-hidden>
                {tip.text}
              </div>
            )}
          </div>
        )}
        <span className="sr-only" aria-live="polite">
          {focusText}
        </span>
      </div>

      <div className="progress-mosaic__legend">
        <span className="progress-legend">
          <span className="progress-legend__swatch progress-legend__swatch--lit" aria-hidden /> Read
        </span>
        <span className="progress-legend">
          <span className="progress-legend__swatch" aria-hidden /> Not yet
        </span>
        <span className="progress-mosaic__hint">Each light is a chapter. Tap one to open its book.</span>
      </div>
    </MotionGlass>
  );
});
