import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { EASE_OUT, fadeUp } from './motion';

export interface RevealProps {
  children: ReactNode;
  /** Seconds to wait before animating */
  delay?: number;
  /** Animate when scrolled into view instead of on mount */
  inView?: boolean;
  className?: string;
  style?: CSSProperties;
  as?: 'div' | 'span' | 'p' | 'li' | 'section' | 'h1' | 'h2' | 'h3';
}

/** Rise-and-fade entrance for any block. */
export function Reveal({ children, delay = 0, inView, className, style, as = 'div' }: RevealProps) {
  const Tag = motion[as];
  const viewProps = inView
    ? { whileInView: 'show' as const, viewport: { once: true, margin: '0px 0px -10% 0px' } }
    : { animate: 'show' as const };
  return (
    <Tag className={className} style={style} variants={fadeUp} initial="hidden" transition={{ delay }} {...viewProps}>
      {children}
    </Tag>
  );
}

export interface SplitTextProps {
  text: string;
  /** Reveal word by word (default) or line by line (split on \n) */
  by?: 'word' | 'line';
  /** Seconds between pieces */
  each?: number;
  delay?: number;
  className?: string;
  as?: 'p' | 'h1' | 'h2' | 'h3' | 'span' | 'div' | 'blockquote';
  /** Replay the animation when this changes */
  replayKey?: string | number;
}

/**
 * Cinematic text reveal: each word drifts up out of a blur in sequence — for hero titles
 * and featured verses. The full text stays available to assistive tech via aria-label.
 */
export function SplitText({ text, by = 'word', each = 0.045, delay = 0, className, as = 'p', replayKey }: SplitTextProps) {
  const Tag = motion[as];
  const pieces = useMemo(() => (by === 'line' ? text.split('\n') : text.split(/(\s+)/)), [text, by]);
  let i = 0;
  return (
    <Tag
      key={replayKey}
      className={className}
      aria-label={text}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: each, delayChildren: delay } } }}
    >
      {pieces.map((piece, idx) => {
        if (by === 'word' && /^\s+$/.test(piece)) return ' ';
        if (!piece) return null;
        i++;
        return (
          <motion.span
            key={`${idx}-${i}`}
            aria-hidden
            style={{ display: by === 'line' ? 'block' : 'inline-block', willChange: 'transform, opacity, filter' }}
            variants={{
              hidden: { opacity: 0, y: '0.5em', filter: 'blur(8px)' },
              show: {
                opacity: 1,
                y: 0,
                filter: 'blur(0px)',
                transition: { duration: 0.8, ease: EASE_OUT },
                transitionEnd: { filter: 'none', willChange: 'auto' },
              },
            }}
          >
            {piece}
          </motion.span>
        );
      })}
    </Tag>
  );
}
