import { memo, useId, useMemo, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { BOOKS, TOTAL_VERSES } from '@/lib/canon';
import type { BookProgress } from '@/lib/stats';
import { EASE_OUT } from '@/ui';

export interface JourneyRingProps {
  /** 0..1, verse-weighted */
  value: number;
  /** Per-book progress in canonical order — drawn as 66 small ticks around the ring */
  books: readonly BookProgress[];
  size: number;
  children?: ReactNode;
}

/**
 * The hero ring: a soft gold arc over a dim track, with a halo of 66 ticks around it — one per
 * book, placed where that book begins (verse-weighted, like the arc) and lit when it is complete.
 */
export const JourneyRing = memo(function JourneyRing({ value, books, size, children }: JourneyRingProps) {
  const id = useId().replace(/:/g, '');
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const stroke = Math.max(6, Math.round(size * 0.034));
  const c = size / 2;
  const r = c - stroke - size * 0.06;
  const tickIn = r + stroke * 0.9 + 3;
  const tickOut = tickIn + Math.max(5, size * 0.03);

  const ticks = useMemo(() => {
    let acc = 0;
    return BOOKS.map((b, i) => {
      const angle = (acc / TOTAL_VERSES) * Math.PI * 2 - Math.PI / 2;
      acc += b.verseCount;
      const p = books[i];
      const state = p?.complete ? 'done' : p && p.chaptersRead > 0 ? 'started' : 'none';
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const long = i === 0 || b.testament !== BOOKS[i - 1].testament;
      const out = long ? tickOut + 4 : tickOut;
      return { key: b.id, x1: c + cos * tickIn, y1: c + sin * tickIn, x2: c + cos * out, y2: c + sin * out, state };
    });
  }, [books, c, tickIn, tickOut]);

  return (
    <div className="progress-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden focusable="false">
        <defs>
          <linearGradient id={`g-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--gold-200)" />
            <stop offset="55%" stopColor="var(--amber-400)" />
            <stop offset="100%" stopColor="var(--ember-500)" />
          </linearGradient>
          <radialGradient id={`h-${id}`}>
            <stop offset="0%" stopColor="var(--amber-400)" stopOpacity={0.16 + v * 0.22} />
            <stop offset="70%" stopColor="var(--amber-500)" stopOpacity={0.04} />
            <stop offset="100%" stopColor="var(--amber-500)" stopOpacity={0} />
          </radialGradient>
        </defs>
        <circle cx={c} cy={c} r={r - stroke} fill={`url(#h-${id})`} />
        <g>
          {ticks.map((t) => (
            <line key={t.key} className={`progress-ring__tick progress-ring__tick--${t.state}`} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />
          ))}
        </g>
        <circle className="progress-ring__track" cx={c} cy={c} r={r} strokeWidth={stroke} />
        {v > 0 && (
          <g transform={`rotate(-90 ${c} ${c})`}>
            <motion.circle
              className="progress-ring__glow"
              cx={c}
              cy={c}
              r={r}
              strokeWidth={stroke * 2.4}
              pathLength={1}
              strokeDasharray="1 1"
              initial={{ strokeDashoffset: 1 }}
              animate={{ strokeDashoffset: 1 - v }}
              transition={{ duration: 1.1, ease: EASE_OUT, delay: 0.15 }}
            />
            <motion.circle
              className="progress-ring__value"
              cx={c}
              cy={c}
              r={r}
              strokeWidth={stroke}
              stroke={`url(#g-${id})`}
              pathLength={1}
              strokeDasharray="1 1"
              initial={{ strokeDashoffset: 1 }}
              animate={{ strokeDashoffset: 1 - v }}
              transition={{ duration: 1.1, ease: EASE_OUT, delay: 0.15 }}
            />
          </g>
        )}
      </svg>
      {children !== undefined && <div className="progress-ring__center">{children}</div>}
    </div>
  );
});
