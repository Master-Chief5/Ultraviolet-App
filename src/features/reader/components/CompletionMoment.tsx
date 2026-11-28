import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { Feather, Mic } from 'lucide-react';
import { formatPercent } from '@/lib/stats';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import { Button, EASE_OUT } from '@/ui';

export interface CompletionInfo {
  reference: string;
  streakBefore: number;
  streakAfter: number;
  fractionBefore: number;
  fractionAfter: number;
}

interface Props {
  info: CompletionInfo;
  onWrite: () => void;
  onSpeak: () => void;
  onLater: () => void;
  /** Stay on the chapter (Escape / close) */
  onDismiss: () => void;
}

function CountUp({ from, to, format, run, duration = 1.1, delay = 0 }: { from: number; to: number; format: (n: number) => string; run: boolean; duration?: number; delay?: number }) {
  const mv = useMotionValue(run ? from : to);
  const text = useTransform(mv, format);
  useEffect(() => {
    if (!run) {
      mv.set(to);
      return;
    }
    const c = animate(mv, to, { duration, delay, ease: EASE_OUT });
    return () => c.stop();
  }, [run, to, mv, duration, delay]);
  return <motion.span>{text}</motion.span>;
}

/**
 * The completion moment: a slow bloom of light, a seal that draws itself, the streak ticking up,
 * the new overall percentage, then "What did you hear?". Tap anywhere to skip to the end state.
 */
export function CompletionMoment({ info, onWrite, onSpeak, onLater, onDismiss }: Props) {
  const reduced = useReducedMotionPref();
  const [skipped, setSkipped] = useState(reduced);
  const [ready, setReady] = useState(reduced);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const animated = !skipped;

  // timings (s)
  const t = animated ? { seal: 0.35, ref: 0.9, stats: 1.25, ask: 2.3 } : { seal: 0, ref: 0, stats: 0, ask: 0 };

  useEffect(() => {
    if (ready) return;
    const id = window.setTimeout(() => setReady(true), t.ask * 1000);
    return () => window.clearTimeout(id);
  }, [ready, t.ask]);

  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    if (ready) primaryRef.current?.focus({ preventScroll: true });
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      } else if (!ready && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        setSkipped(true);
        setReady(true);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [ready, onDismiss]);

  const skip = () => {
    if (ready) return;
    setSkipped(true);
    setReady(true);
  };

  const rise = (delay: number) =>
    animated
      ? { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, delay, ease: EASE_OUT } }
      : { initial: false as const, animate: { opacity: 1, y: 0 } };

  const streakUp = info.streakAfter > info.streakBefore;

  return createPortal(
    <motion.div
      ref={dialogRef}
      className="reader-done"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reader-done-title"
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
      transition={{ duration: reduced ? 0.01 : 0.6 }}
      onClick={skip}
    >
      <motion.div
        className="reader-done__bloom"
        aria-hidden
        initial={animated ? { opacity: 0, scale: 0.4 } : false}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.2, ease: EASE_OUT }}
      />
      <div className="reader-done__inner">
        <svg className="reader-done__seal" viewBox="0 0 96 96" aria-hidden>
          <motion.circle
            cx="48"
            cy="48"
            r="44"
            fill="none"
            strokeWidth="1.6"
            initial={animated ? { pathLength: 0, opacity: 0 } : false}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 1, delay: t.seal * 0.5, ease: EASE_OUT }}
          />
          <motion.path
            d="M30 49 l12 12 l24 -26"
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={animated ? { pathLength: 0 } : false}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.6, delay: t.seal + 0.5, ease: EASE_OUT }}
          />
        </svg>

        <motion.p className="eyebrow" {...rise(t.ref)}>
          Today's reading · complete
        </motion.p>
        <motion.h2 id="reader-done-title" className="display display--md reader-done__ref" {...rise(t.ref + 0.1)}>
          {info.reference}
        </motion.h2>

        <motion.dl className="reader-done__stats" {...rise(t.stats)}>
          <div>
            <dt className="eyebrow eyebrow--muted">Day streak</dt>
            <dd className="reader-done__num tabular">
              <CountUp from={info.streakBefore} to={info.streakAfter} run={animated && streakUp} delay={t.stats + 0.2} format={(n) => String(Math.round(n))} />
            </dd>
          </div>
          <div>
            <dt className="eyebrow eyebrow--muted">Of the Bible</dt>
            <dd className="reader-done__num tabular">
              <CountUp from={info.fractionBefore} to={info.fractionAfter} run={animated} delay={t.stats + 0.3} format={formatPercent} />
            </dd>
          </div>
        </motion.dl>

        <div className="reader-done__ask" aria-live="polite">
          {ready && (
            <motion.div
              className="stack center"
              initial={animated ? { opacity: 0, y: 14 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="display display--sm">
                What did you <em>hear?</em>
              </p>
              <div className="reader-done__btns">
                <Button ref={primaryRef} variant="primary" size="lg" icon={<Feather />} onClick={onWrite}>
                  Write a reflection
                </Button>
                <Button variant="glass" size="lg" icon={<Mic />} onClick={onSpeak}>
                  Speak it
                </Button>
              </div>
              <Button variant="ghost" onClick={onLater}>
                Later
              </Button>
            </motion.div>
          )}
        </div>
        {!ready && (
          <button type="button" className="reader-done__skip" onClick={skip}>
            Tap to continue
          </button>
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
