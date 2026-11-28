/**
 * /welcome — the opening scene of the film. Six full-screen title cards that cross-dissolve
 * over the living backdrop: what Selah means, where the daily reading is drawn from, a name,
 * a translation, a reminder, and the first reading.
 *
 * Keys: Enter → the card's primary action, → next card (no side effects), ← / Esc back. Touch: swipe left / right.
 * The current card survives a refresh (sessionStorage); every choice is saved as it is made.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import { IconButton, toast, EASE_OUT } from '@/ui';
import { useChrome } from '@/app/chrome';
import { to } from '@/app/routes';
import { useDaily, useSettings } from '@/store';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import {
  STEP_STORAGE_KEY,
  cleanName,
  keyIntent,
  nextStepId,
  parseStoredStep,
  prevStepId,
  stepIndex,
  swipeIntent,
  type StepId,
} from './logic';
import { SceneFrame, StepDots, type Direction } from './parts';
import { NameScene, ReadyScene, ReminderScene, ScopeScene, TitleScene, TranslationScene } from './scenes';
import './welcome.css';

function readStoredStep(): StepId {
  try {
    return parseStoredStep(sessionStorage.getItem(STEP_STORAGE_KEY));
  } catch {
    return 'title';
  }
}

function storeStep(step: StepId | null) {
  try {
    if (step) sessionStorage.setItem(STEP_STORAGE_KEY, step);
    else sessionStorage.removeItem(STEP_STORAGE_KEY);
  } catch {
    /* private mode: the flow simply starts over on refresh */
  }
}

const DOC_TITLES: Record<StepId, string> = {
  title: 'Welcome',
  scope: 'Your daily reading',
  name: 'Your name',
  translation: 'Your translation',
  reminder: 'A reminder',
  ready: 'Ready',
};

export default function WelcomePage() {
  useChrome({ immersive: true, dim: 0.25 });
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const [step, setStep] = useState<StepId>(readStoredStep);
  const [dir, setDir] = useState<Direction>(1);
  const [navigated, setNavigated] = useState(false);
  const primaryRef = useRef<(() => void) | null>(null);
  const finishing = useRef(false);

  useEffect(() => {
    storeStep(step);
    document.title = `${DOC_TITLES[step]} · Selah`;
  }, [step]);
  useEffect(
    () => () => {
      document.title = 'Selah';
    },
    [],
  );

  const goTo = useCallback((target: StepId | undefined, direction: Direction) => {
    if (!target || finishing.current) return;
    const s = useSettings.getState();
    const tidy = cleanName(s.name);
    if (tidy !== s.name) s.update({ name: tidy });
    setDir(direction);
    setNavigated(true);
    setStep(target);
  }, []);
  const next = useCallback(() => goTo(nextStepId(step), 1), [goTo, step]);
  const back = useCallback(() => goTo(prevStepId(step), -1), [goTo, step]);
  const skip = useCallback(() => goTo('ready', 1), [goTo]);

  const leaveTo = useCallback(
    (finish: () => void) => {
      if (finishing.current) return;
      finishing.current = true;
      storeStep(null);
      finish();
      navigate(to.today(), { replace: true });
    },
    [navigate],
  );

  const onFinish = useCallback(() => {
    leaveTo(() => {
      useDaily.getState().ensureToday();
      // Last: the shell redirects away from /welcome as soon as this is true.
      useSettings.getState().update({ onboarded: true });
    });
  }, [leaveTo]);

  const onRestored = useCallback(
    (message: string) => {
      leaveTo(() => {
        useDaily.getState().ensureToday();
        if (!useSettings.getState().onboarded) useSettings.getState().update({ onboarded: true });
        toast.success(message);
      });
    },
    [leaveTo],
  );

  // Keyboard: Enter / → / ← / Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const intent = keyIntent(e, {
        field: !!el?.closest('input, textarea, select, [contenteditable="true"]'),
        choice: !!el?.closest('[role="radiogroup"]'),
        control: !!el?.closest('button:not([role="radio"]), a[href], [role="link"], summary'),
        dialog: !!document.querySelector('[role="dialog"][aria-modal="true"]'),
      });
      if (!intent) return;
      e.preventDefault();
      if (intent === 'blur') el?.blur();
      else if (intent === 'back') back();
      else if (intent === 'next') next();
      else primaryRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back, next]);

  // Swipe (touch only): left → next card, right → back.
  const swipe = useRef<{ x: number; y: number; t: number; id: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    swipe.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.id !== e.pointerId) return;
    const intent = swipeIntent(e.clientX - s.x, e.clientY - s.y, e.timeStamp - s.t);
    if (intent === 'back') back();
    else if (intent === 'next') next();
  };

  const index = stepIndex(step);
  const props = { next, primaryRef };
  const wide = step === 'scope' || step === 'translation';

  return (
    <main
      className="welcome"
      data-screen="welcome"
      data-step={step}
      aria-label="Welcome to Selah"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (swipe.current = null)}
    >
      <motion.header
        className="welcome-bar"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: 0.8, delay: 0.4, ease: EASE_OUT } }}
      >
        <div className="welcome-bar__side">
          {index > 0 && (
            <IconButton label="Back" onClick={back} className="welcome-bar__back" data-welcome-back>
              <ChevronLeft size={22} strokeWidth={1.7} aria-hidden />
            </IconButton>
          )}
        </div>
        <StepDots index={index} />
        <div className="welcome-bar__side welcome-bar__side--end">
          {step !== 'ready' && (
            <button type="button" className="welcome-skip" onClick={skip} data-welcome-skip>
              Skip
            </button>
          )}
        </div>
      </motion.header>

      <div className="welcome-stage">
        <AnimatePresence mode="wait" initial custom={dir}>
          <SceneFrame key={step} id={step} dir={dir} reduced={reduced} wide={wide} focusHeading={navigated}>
            {step === 'title' && <TitleScene {...props} onRestored={onRestored} />}
            {step === 'scope' && <ScopeScene {...props} />}
            {step === 'name' && <NameScene {...props} />}
            {step === 'translation' && <TranslationScene {...props} />}
            {step === 'reminder' && <ReminderScene {...props} />}
            {step === 'ready' && <ReadyScene {...props} onFinish={onFinish} />}
          </SceneFrame>
        </AnimatePresence>
      </div>
      <p className="sr-only" aria-live="polite">
        Step {index + 1} of 6
      </p>
    </main>
  );
}
