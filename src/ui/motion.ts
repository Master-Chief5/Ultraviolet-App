/**
 * Shared motion language. Everything in Selah moves the same way: slow, soft, cinematic —
 * things drift up out of a slight blur and settle. Use these presets instead of ad-hoc values.
 *
 *   import { motion } from 'motion/react';
 *   <motion.div variants={fadeUp} initial="hidden" animate="show" />
 *   <motion.ul variants={stagger()} initial="hidden" animate="show"> <motion.li variants={fadeUp} /> </motion.ul>
 */
import type { Transition, Variants } from 'motion/react';

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const EASE_CINE = [0.22, 0.61, 0.36, 1] as const;
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;

export const SPRING_SOFT: Transition = { type: 'spring', stiffness: 170, damping: 26, mass: 1 };
export const SPRING_SNAPPY: Transition = { type: 'spring', stiffness: 420, damping: 34, mass: 0.9 };
export const SPRING_SHEET: Transition = { type: 'spring', stiffness: 320, damping: 36, mass: 1 };

export const DUR = { fast: 0.18, base: 0.32, slow: 0.6, cine: 1.1 } as const;

/**
 * Rise + fade. The default entrance for cards, sections and list items.
 * (No blur on purpose: a CSS `filter` on an ancestor of a glass surface — even blur(0) — stops
 * that glass from blurring the backdrop in Chromium. See the note on `blurIn`.)
 */
export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: DUR.slow, ease: EASE_OUT } },
  exit: { opacity: 0, y: -8, transition: { duration: DUR.fast, ease: EASE_CINE } },
};

/**
 * Rise out of a soft blur — for TEXT and other leaf elements only.
 * Never use on (or around) glass: `filter` makes an element a "backdrop root", so any glass
 * inside it can no longer see the scene behind. `transitionEnd` removes the filter afterwards.
 */
export const blurIn: Variants = {
  hidden: { opacity: 0, y: 14, filter: 'blur(8px)' },
  show: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: DUR.slow, ease: EASE_OUT },
    transitionEnd: { filter: 'none' },
  },
  exit: { opacity: 0, transition: { duration: DUR.fast, ease: EASE_CINE } },
};

/** Fade only. */
export const fade: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: DUR.slow, ease: EASE_CINE } },
  exit: { opacity: 0, transition: { duration: DUR.fast, ease: EASE_CINE } },
};

/** Slow title-card reveal for hero headings (text only — see `blurIn` about filters and glass). */
export const cineReveal: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.985, filter: 'blur(12px)' },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: 'blur(0px)',
    transition: { duration: DUR.cine, ease: EASE_OUT },
    transitionEnd: { filter: 'none' },
  },
  exit: { opacity: 0, scale: 1.01, transition: { duration: DUR.base, ease: EASE_CINE } },
};

/** Pop in (chips, badges, checkmarks). */
export const pop: Variants = {
  hidden: { opacity: 0, scale: 0.86 },
  show: { opacity: 1, scale: 1, transition: SPRING_SNAPPY },
  exit: { opacity: 0, scale: 0.92, transition: { duration: DUR.fast } },
};

/** Parent variant that staggers its children. */
export function stagger(each = 0.07, delay = 0.05): Variants {
  return {
    hidden: {},
    show: { transition: { staggerChildren: each, delayChildren: delay } },
    exit: { transition: { staggerChildren: each / 2, staggerDirection: -1 } },
  };
}

/** Route-level page transition (opacity + drift only, so glass keeps its blur once settled). */
export const pageTransition: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: EASE_OUT } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.18, ease: EASE_CINE } },
};

/** Press feedback for tappable motion elements: <motion.button whileTap={tap} /> */
export const tap = { scale: 0.965 };
export const hoverLift = { y: -2 };
