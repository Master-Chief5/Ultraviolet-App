import { useLayoutEffect, useRef } from 'react';
import { animate } from 'motion/react';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import { EASE_OUT } from '@/ui';

export interface CountUpProps {
  value: number;
  /** Turn the in-between number into text (default: a rounded, grouped integer) */
  format?: (n: number) => string;
  /** Seconds (kept under the app's 1.2 s ceiling) */
  duration?: number;
  delay?: number;
  className?: string;
}

const integer = (n: number) => Math.round(n).toLocaleString();

/**
 * A number that counts up on arrival and glides to its new value when it changes.
 * The moving digits are hidden from assistive tech; the real value is always in the DOM.
 * Writes straight to the text node, so counting never re-renders React.
 */
export function CountUp({ value, format = integer, duration = 1.05, delay = 0.12, className }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const first = useRef(true);
  const reduced = useReducedMotionPref();
  const fmt = useRef(format);
  fmt.current = format;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const target = Number.isFinite(value) ? value : 0;
    const paint = (n: number) => {
      shown.current = n;
      el.textContent = fmt.current(n);
    };
    if (reduced || shown.current === target) {
      paint(target);
      first.current = false;
      return;
    }
    paint(shown.current);
    const controls = animate(shown.current, target, {
      duration: first.current ? duration : Math.min(duration, 0.7),
      delay: first.current ? delay : 0,
      ease: EASE_OUT,
      onUpdate: paint,
      onComplete: () => paint(target),
    });
    first.current = false;
    return () => controls.stop();
  }, [value, reduced, duration, delay]);

  return (
    <>
      <span ref={ref} className={className} aria-hidden />
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
