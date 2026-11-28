/**
 * Shared pieces of the welcome flow: the scene frame that cross-dissolves title cards, the
 * layered (parallax) entrance variants, the word-by-word title, and a few small helpers.
 *
 * Glass rule: a scene never fades as a whole — each layer (text block, glass card, action row)
 * animates its own opacity/transform, so frosted surfaces keep their blur the entire time.
 */
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { animate, motion, useIsPresent, type Variants } from 'motion/react';
import { cx, EASE_CINE, EASE_OUT } from '@/ui';
import { rovingIndex, STEP_COUNT, titleText, titleWords, type TitlePart } from './logic';

// ───────────────────────────── Scene context ─────────────────────────────

export type Direction = 1 | -1;

interface SceneContextValue {
  /** 1 when moving forward through the flow, -1 when going back */
  dir: Direction;
  /** Reduced motion: plain fades, no drift, no blur, no stagger */
  reduced: boolean;
}

const SceneContext = createContext<SceneContextValue>({ dir: 1, reduced: false });

export function useScene(): SceneContextValue {
  return useContext(SceneContext);
}

// ───────────────────────────── Motion ─────────────────────────────

/**
 * Entrance/exit for one layer of a scene. Deeper layers travel further, which reads as a slight
 * parallax while the card dissolves in. `custom` is the direction of travel.
 */
function makeLayer(depth: number): Variants {
  const rise = 12 + depth * 9;
  const fall = 6 + depth * 5;
  return {
    hidden: (dir: number = 1) => ({ opacity: 0, y: rise * dir }),
    show: { opacity: 1, y: 0, transition: { duration: 0.8, ease: EASE_OUT } },
    exit: (dir: number = 1) => ({ opacity: 0, y: -fall * dir, transition: { duration: 0.26, ease: EASE_CINE } }),
  };
}

const LAYERS: readonly Variants[] = [makeLayer(0), makeLayer(1), makeLayer(2), makeLayer(3)];

const REDUCED_LAYER: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.35, ease: EASE_CINE } },
  exit: { opacity: 0, transition: { duration: 0.16, ease: EASE_CINE } },
};

const SCENE_FULL: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.075, delayChildren: 0.03 } },
  exit: { transition: { staggerChildren: 0.02, staggerDirection: -1 } },
};

const SCENE_REDUCED: Variants = { hidden: {}, show: {}, exit: {} };

/** Spread onto any motion element inside a scene: `<motion.p {...useLayer(1)} />`. Depth 0–3. */
export function useLayer(depth: 0 | 1 | 2 | 3 = 1): { variants: Variants; custom: number } {
  const { dir, reduced } = useScene();
  return { variants: reduced ? REDUCED_LAYER : LAYERS[depth], custom: dir };
}

// ───────────────────────────── Scene frame ─────────────────────────────

export interface SceneFrameProps {
  /** Unique per card (also what tests and the keyboard handler look for) */
  id: string;
  dir: Direction;
  reduced: boolean;
  /** Use the wider column (cards side by side on large screens) */
  wide?: boolean;
  /** Move focus to the card's heading when it appears (after the first navigation) */
  focusHeading: boolean;
  className?: string;
  children: ReactNode;
}

/** One title card. Orchestrates its layers; goes inert the moment it starts leaving. */
export function SceneFrame({ id, dir, reduced, wide, focusHeading, className, children }: SceneFrameProps) {
  const present = useIsPresent();
  const ref = useRef<HTMLElement>(null);
  const ctx = useMemo(() => ({ dir, reduced }), [dir, reduced]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (!focusHeading) return;
    ref.current?.querySelector<HTMLElement>('[data-welcome-heading]')?.focus({ preventScroll: true });
    // Only when the card mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SceneContext.Provider value={ctx}>
      <motion.section
        ref={ref}
        className={cx('welcome-scene', wide && 'welcome-scene--wide', className)}
        data-welcome-scene={id}
        data-leaving={present ? undefined : ''}
        inert={!present}
        variants={reduced ? SCENE_REDUCED : SCENE_FULL}
        initial="hidden"
        animate="show"
        exit="exit"
        custom={dir}
      >
        {children}
      </motion.section>
    </SceneContext.Provider>
  );
}

/** The centred content block of a card. */
export function SceneBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('welcome-scene__body', className)}>{children}</div>;
}

/** The action row: primary button, then an optional quieter line beneath it. */
export function SceneActions({ children, secondary }: { children: ReactNode; secondary?: ReactNode }) {
  const layer = useLayer(1);
  return (
    <motion.div className="welcome-actions" {...layer}>
      {children}
      <div className="welcome-actions__secondary">{secondary}</div>
    </motion.div>
  );
}

// ───────────────────────────── Text ─────────────────────────────

const TITLE_FULL: Variants = {
  hidden: { opacity: 1, y: 0 },
  show: { opacity: 1, y: 0, transition: { staggerChildren: 0.05 } },
  exit: (dir: number = 1) => ({ opacity: 0, y: -10 * dir, transition: { duration: 0.24, ease: EASE_CINE } }),
};

const WORD_FULL: Variants = {
  hidden: { opacity: 0, y: '0.42em', filter: 'blur(10px)' },
  show: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.8, ease: EASE_OUT },
    transitionEnd: { filter: 'none', willChange: 'auto' },
  },
};

export interface WelcomeTitleProps {
  parts: readonly TitlePart[];
  className?: string;
}

/**
 * The card's heading, revealed word by word out of a soft blur; `em` runs turn gold italic.
 * The whole sentence stays available to assistive tech through aria-label.
 */
export function WelcomeTitle({ parts, className }: WelcomeTitleProps) {
  const { dir, reduced } = useScene();
  const words = useMemo(() => titleWords(parts), [parts]);
  const label = useMemo(() => titleText(parts), [parts]);
  return (
    <motion.h1
      className={cx('display', 'welcome-title', className)}
      aria-label={label}
      tabIndex={-1}
      data-welcome-heading
      variants={reduced ? REDUCED_LAYER : TITLE_FULL}
      custom={dir}
    >
      {words.map((word, i) => {
        const piece = reduced ? (
          <span aria-hidden className="welcome-title__word">
            {word.text}
          </span>
        ) : (
          <motion.span
            aria-hidden
            className="welcome-title__word"
            style={{ willChange: 'transform, opacity, filter' }}
            variants={WORD_FULL}
          >
            {word.text}
          </motion.span>
        );
        return (
          <Fragment key={i}>
            {word.em ? <em>{piece}</em> : piece}
            {word.space ? ' ' : null}
          </Fragment>
        );
      })}
    </motion.h1>
  );
}

/** Tracked-caps line above a title. */
export function SceneEyebrow({ children }: { children: ReactNode }) {
  const layer = useLayer(0);
  return (
    <motion.p className="eyebrow welcome-eyebrow" {...layer}>
      {children}
    </motion.p>
  );
}

/** The one sentence under a title. */
export function SceneLede({ children, className }: { children: ReactNode; className?: string }) {
  const layer = useLayer(1);
  return (
    <motion.p className={cx('welcome-lede', className)} {...layer}>
      {children}
    </motion.p>
  );
}

// ───────────────────────────── Count up ─────────────────────────────

const formatInt = (n: number) => Math.round(n).toLocaleString('en-US');

/** A number that counts up once when its card appears (static under reduced motion). */
export function CountUp({ value, delay = 0.25, className }: { value: number; delay?: number; className?: string }) {
  const { reduced } = useScene();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced) {
      el.textContent = formatInt(value);
      return;
    }
    const controls = animate(0, value, {
      duration: 0.95,
      delay,
      ease: EASE_OUT,
      onUpdate: (v) => {
        el.textContent = formatInt(v);
      },
    });
    return () => {
      controls.stop();
      el.textContent = formatInt(value);
    };
  }, [value, delay, reduced]);
  return (
    <>
      <span ref={ref} aria-hidden className={cx('tabular', className)}>
        {formatInt(value)}
      </span>
      <span className="sr-only">{formatInt(value)}</span>
    </>
  );
}

// ───────────────────────────── Step indicator ─────────────────────────────

/** Six quiet dashes; a gold marker glides to the current one. */
export function StepDots({ index, hidden }: { index: number; hidden?: boolean }) {
  return (
    <div
      className="welcome-steps"
      role="img"
      aria-label={`Step ${index + 1} of ${STEP_COUNT}`}
      aria-hidden={hidden || undefined}
      data-hidden={hidden ? '' : undefined}
    >
      {Array.from({ length: STEP_COUNT }, (_, i) => (
        <span key={i} className="welcome-steps__dash" data-state={i < index ? 'done' : i === index ? 'current' : 'todo'}>
          {i === index && (
            <motion.span
              layoutId="welcome-step-marker"
              className="welcome-steps__marker"
              transition={{ type: 'spring', stiffness: 260, damping: 30 }}
            />
          )}
        </span>
      ))}
    </div>
  );
}

// ───────────────────────────── Radio groups ─────────────────────────────

/**
 * Keyboard support for a group of role="radio" buttons with a roving tab stop: the arrow keys
 * (and Home/End) move both the selection and the focus, as in a native radio group.
 */
export function useRadioKeys<T>(values: readonly T[], value: T, onChange: (next: T) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const index = rovingIndex(e.key, Math.max(0, values.indexOf(value)), values.length);
    if (index === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(values[index]);
    const group = e.currentTarget;
    requestAnimationFrame(() => {
      group.querySelectorAll<HTMLElement>('[role="radio"]')[index]?.focus();
    });
  };
}

/** The gold tint + outline that glides between choices of one group (shared layout animation). */
export function ChoiceGlow({ group, radius }: { group: string; radius: number }) {
  return (
    <motion.span
      layoutId={`welcome-glow-${group}`}
      className="welcome-glow"
      // A plain number so Motion can keep the corners round while the outline stretches between
      // cards of different sizes (it cannot read a CSS variable). Mirrors the card's own radius.
      style={{ borderRadius: radius }}
      transition={{ type: 'spring', stiffness: 300, damping: 32, mass: 0.9 }}
      aria-hidden
    />
  );
}
