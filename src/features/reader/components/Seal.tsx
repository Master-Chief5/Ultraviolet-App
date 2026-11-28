import { motion } from 'motion/react';
import { EASE_OUT, cx } from '@/ui';

export interface SealProps {
  size?: number;
  /** Draw the ring and the check on mount instead of showing them at rest */
  draw?: boolean;
  /** Seconds before the drawing starts */
  delay?: number;
  className?: string;
}

/** A small round seal with a check — the mark of a finished reading. */
export function Seal({ size = 28, draw = false, delay = 0, className }: SealProps) {
  const from = draw ? { pathLength: 0, opacity: 0 } : false;
  return (
    <svg className={cx('reader-sealmark', className)} width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <motion.circle
        cx="16"
        cy="16"
        r="13.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        initial={from}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.7, ease: EASE_OUT, delay }}
        style={{ rotate: -90, transformOrigin: '16px 16px' }}
      />
      <motion.path
        d="M10.4 16.6l3.8 3.7 7.6-8.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={from}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.45, ease: EASE_OUT, delay: delay + 0.35 }}
      />
    </svg>
  );
}
