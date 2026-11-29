/** The voice typing control: a breathing mic, its state in words, and help when it cannot listen. */
import { useEffect, useState, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Keyboard, Mic, MicOff, Square } from 'lucide-react';
import { Button, cx } from '@/ui';
import { isIOS } from '@/lib/platform';
import { isNative } from '@/native/platform';

/** The Android app's WebView cannot listen; the keyboard's own microphone can. */
export const KEYBOARD_MIC_LINE = 'Tap the microphone on your keyboard to speak your reflection';
import { describeError, describePause, formatElapsed, type DictationNotice } from './dictation';
import type { UseDictation } from './useDictation';

const platform = () => ({
  ios: typeof navigator !== 'undefined' && isIOS(),
  android: typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent),
});

function useElapsed(since: number | undefined, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  return since && running ? Math.max(0, now - since) : 0;
}

export interface DictationDockProps {
  d: UseDictation;
  words: number;
  /** Arrived with ?voice=1: invite a tap (browsers need a gesture to open the microphone) */
  armed: boolean;
  onDisarm: () => void;
  /** Interim words that cannot be drawn inline at the caret */
  floatingInterim?: string;
  /** Focus the page so the keyboard (and its own dictation key) opens */
  onUseKeyboard: () => void;
}

export function DictationDock({
  d,
  words,
  armed,
  onDisarm,
  floatingInterim,
  onUseKeyboard,
}: DictationDockProps) {
  const { snap } = d;
  const listening = snap.status === 'listening';
  const starting = snap.status === 'requesting';
  const elapsed = useElapsed(snap.since, listening);
  // In the Android app there is no speech recognition in the WebView: voice typing is the keyboard's job.
  const keyboardOnly = !d.supported && isNative();

  // ?voice=1 in the app: just open the keyboard on the page.
  useEffect(() => {
    if (!armed || !keyboardOnly) return;
    onDisarm();
    onUseKeyboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  let notice: (DictationNotice & { kind: 'error' | 'pause' }) | undefined;
  if (snap.status === 'error' && snap.error)
    notice = { ...describeError(snap.error, platform()), kind: 'error' };
  else if (snap.status === 'paused' && snap.pause)
    notice = { ...describePause(snap.pause), kind: 'pause' };
  else if (armed && !d.supported && !keyboardOnly)
    notice = { ...describeError('unsupported', platform()), kind: 'error' };

  const showInvite = armed && d.supported && snap.status === 'idle';

  const status = listening
    ? 'Listening'
    : starting
      ? 'Opening the microphone…'
      : snap.status === 'paused'
        ? 'Paused'
        : snap.status === 'error'
          ? 'Not listening'
          : keyboardOnly
            ? 'Voice typing'
            : 'Tap to speak';

  const act = () => {
    if (!notice) return;
    if (notice.action === 'keyboard') {
      d.dismiss();
      onDisarm();
      onUseKeyboard();
    } else {
      onDisarm();
      d.start();
    }
  };

  return (
    <>
      <p className="sr-only" aria-live="polite">
        {listening
          ? 'Listening. Speak, and your words will appear on the page.'
          : starting
            ? 'Opening the microphone'
            : ''}
      </p>

      <AnimatePresence initial={false}>
        {notice && (
          <motion.div
            key={`${notice.kind}-${notice.title}`}
            className={cx(
              'journal-notice glass glass--strong',
              notice.kind === 'error' && 'journal-notice--error',
            )}
            role={notice.kind === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.16 } }}
            transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="journal-notice__icon" aria-hidden>
              {notice.action === 'keyboard' ? (
                <Keyboard strokeWidth={1.7} />
              ) : (
                <MicOff strokeWidth={1.7} />
              )}
            </div>
            <div className="journal-notice__text">
              <p className="ui-title">{notice.title}</p>
              <p className="muted">{notice.message}</p>
              <div className="row row--wrap journal-notice__actions">
                <Button
                  size="sm"
                  variant={notice.action === 'keyboard' ? 'glass' : 'primary'}
                  onClick={act}
                  icon={
                    notice.action === 'keyboard' ? <Keyboard aria-hidden /> : <Mic aria-hidden />
                  }
                >
                  {notice.action === 'keyboard'
                    ? 'Use the keyboard'
                    : notice.action === 'resume'
                      ? 'Carry on'
                      : 'Try again'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    d.dismiss();
                    onDisarm();
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          </motion.div>
        )}
        {showInvite && (
          <motion.button
            key="invite"
            type="button"
            className="journal-invite glass glass--accent"
            onClick={() => {
              onDisarm();
              d.start();
            }}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.18 } }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <span className="journal-invite__orb" aria-hidden>
              <Mic strokeWidth={1.7} />
            </span>
            <span className="journal-invite__text">
              <span className="display display--sm">Tap to speak</span>
              <span className="muted">
                Say what you are thinking. Your words will appear on the page.
              </span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {floatingInterim && (
        <p className="journal-floating-interim" aria-hidden>
          {floatingInterim}
        </p>
      )}

      <div
        ref={d.meterRef as RefObject<HTMLDivElement | null>}
        className={cx(
          'journal-dock glass glass--strong',
          (listening || starting) && 'is-listening',
        )}
      >
        <button
          type="button"
          className={cx('journal-mic', (listening || starting) && 'is-on')}
          aria-pressed={listening || starting}
          aria-label={
            keyboardOnly
              ? KEYBOARD_MIC_LINE
              : listening || starting
                ? 'Stop voice typing'
                : 'Start voice typing'
          }
          onClick={() => {
            onDisarm();
            if (keyboardOnly) onUseKeyboard();
            else d.toggle();
          }}
        >
          <span className="journal-mic__glow" aria-hidden />
          <span className="journal-mic__icon" aria-hidden>
            {listening || starting ? <Square strokeWidth={1.8} /> : <Mic strokeWidth={1.7} />}
          </span>
        </button>
        <div className="journal-dock__status">
          <span className="journal-dock__label">{status}</span>
          {listening ? (
            <span className="journal-dock__sub tabular">
              <span className="journal-wave" aria-hidden>
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
              {formatElapsed(elapsed)}
            </span>
          ) : (
            <span className={cx('journal-dock__sub', keyboardOnly && 'journal-dock__sub--wrap')}>
              {d.supported
                ? 'Or type. Both work together.'
                : keyboardOnly
                  ? KEYBOARD_MIC_LINE
                  : 'Use your keyboard’s microphone'}
            </span>
          )}
        </div>
        <span className="journal-dock__words tabular" aria-label={`${words} words`}>
          {words} <span>{words === 1 ? 'word' : 'words'}</span>
        </span>
      </div>
    </>
  );
}
