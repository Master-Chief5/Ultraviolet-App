/**
 * The six title cards of the welcome flow. Each one is a single idea: a large title revealed
 * word by word, one sentence, and at most one choice. Choices persist to the settings store
 * the moment they are made, so nothing is lost on refresh.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MutableRefObject,
} from 'react';
import { RestoreFromAccount } from '@/features/account/RestoreFromAccount';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bell, BellOff, Check, PlusSquare, Share, Upload } from 'lucide-react';
import { Button, MotionGlass, cx, EASE_OUT, EASE_CINE } from '@/ui';
import { useSettings } from '@/store';
import { SCOPES, scopeChapters, scopeInfo, type ReadingScope } from '@/lib/daily';
import {
  TRANSLATIONS,
  loadTranslation,
  translationInfo,
  verseTextByOrd,
  type TranslationId,
} from '@/lib/bible';
import { getBook, verseOrd } from '@/lib/canon';
import { formatClock } from '@/lib/dates';
import { parseBackup, restoreBackup } from '@/lib/backup';
import {
  BACKUP_MAX_BYTES,
  DEFAULT_REMINDER_TIME,
  TIME_PRESETS,
  cleanName,
  draftName,
  NAME_MAX,
  normalizeTime,
  phaseForOutcome,
  plural,
  restoreErrorMessage,
  restoreMessage,
  timeOfDayPhrase,
  type ReminderPhase,
  type TitlePart,
} from './logic';
import { askNotificationPermission, currentReminderSupport } from './notify';
import { isNative } from '@/native/platform';
import {
  ChoiceGlow,
  CountUp,
  SceneActions,
  SceneBody,
  SceneEyebrow,
  SceneLede,
  WelcomeTitle,
  useLayer,
  useRadioKeys,
  useScene,
} from './parts';

/** What every card is given by the flow. */
export interface SceneProps {
  /** Move to the next card */
  next: () => void;
  /** The flow calls this on Enter; a card points it at its primary action */
  primaryRef: MutableRefObject<(() => void) | null>;
}

/** Point the flow's Enter key at this card's primary action (latest closure every render). */
function usePrimary(primaryRef: SceneProps['primaryRef'], fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const call = () => latest.current();
    primaryRef.current = call;
    return () => {
      if (primaryRef.current === call) primaryRef.current = null;
    };
  }, [primaryRef]);
}

// ───────────────────────────── 1 · Title ─────────────────────────────

const LETTERS = 'Selah'.split('');

export function TitleScene({
  next,
  primaryRef,
  onRestored,
}: SceneProps & { onRestored: (message: string) => void }) {
  const { reduced } = useScene();
  usePrimary(primaryRef, next);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lineLayer = useLayer(1);
  const deepLayer = useLayer(2);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      if (file.size > BACKUP_MAX_BYTES)
        throw new Error('That file is far too large to be a Selah backup.');
      const backup = parseBackup(await file.text());
      const summary = restoreBackup(backup, 'replace');
      onRestored(restoreMessage(summary));
    } catch (err) {
      setError(restoreErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <SceneBody className="welcome-scene__body--title">
      <motion.div
        className="welcome-bloom"
        aria-hidden
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.55 }}
        animate={reduced ? { opacity: 0.8 } : { opacity: 0.9, scale: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.3 } }}
        transition={{ duration: reduced ? 0.4 : 1.2, ease: EASE_OUT }}
      />
      <h1 className="welcome-wordmark" aria-label="Selah" tabIndex={-1} data-welcome-heading>
        {LETTERS.map((ch, i) => (
          <motion.span
            key={i}
            aria-hidden
            className="welcome-wordmark__letter"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: '0.3em', filter: 'blur(14px)' }}
            animate={
              reduced
                ? { opacity: 1, transition: { duration: 0.4 } }
                : {
                    opacity: 1,
                    y: 0,
                    filter: 'blur(0px)',
                    transitionEnd: { filter: 'none' },
                    transition: { duration: 0.85, delay: 0.1 + i * 0.07, ease: EASE_OUT },
                  }
            }
            exit={{ opacity: 0, transition: { duration: 0.22, ease: EASE_CINE } }}
          >
            {ch}
          </motion.span>
        ))}
      </h1>
      <motion.p className="welcome-tagline" {...lineLayer}>
        pause <span aria-hidden>·</span> read <span aria-hidden>·</span> reflect
      </motion.p>
      <motion.p className="welcome-meaning" {...deepLayer}>
        A word found in the Psalms, where it calls the reader to stop and consider what was just
        said.
      </motion.p>
      <SceneActions
        secondary={
          <>
            <button
              type="button"
              className="welcome-link"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <Upload size={15} strokeWidth={1.7} aria-hidden />
              {busy ? 'Restoring your backup…' : 'I have a backup'}
            </button>
            <RestoreFromAccount onRestored={onRestored} />
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={onFile}
              data-welcome-backup-input
            />
            <div className="welcome-alert" role="alert" aria-live="assertive">
              {error}
            </div>
          </>
        }
      >
        <Button
          variant="primary"
          size="lg"
          onClick={next}
          iconRight={<ArrowRight size={18} strokeWidth={1.8} aria-hidden />}
        >
          Begin
        </Button>
      </SceneActions>
    </SceneBody>
  );
}

// ───────────────────────────── 2 · Scope ─────────────────────────────

const SCOPE_IDS = SCOPES.map((s) => s.id);
const SCOPE_TITLE: TitlePart[] = [
  { text: 'A reading, ' },
  { text: 'drawn for you', em: true },
  { text: ' each day.' },
];

export function ScopeScene({ next, primaryRef }: SceneProps) {
  usePrimary(primaryRef, next);
  const scope = useSettings((s) => s.scope);
  const update = useSettings((s) => s.update);
  const choose = (id: ReadingScope) => update({ scope: id });
  const onKeyDown = useRadioKeys(SCOPE_IDS, scope, choose);
  const counts = useMemo(() => new Map(SCOPES.map((s) => [s.id, scopeChapters(s.id).length])), []);
  const cardLayer = useLayer(2);
  const labelId = useId();

  return (
    <SceneBody>
      <SceneEyebrow>Each day</SceneEyebrow>
      <WelcomeTitle parts={SCOPE_TITLE} />
      <SceneLede>
        Every day Selah draws one chapter at random, from the chapters you have not read yet, until
        you have read all <CountUp value={1189} />.
      </SceneLede>
      <p id={labelId} className="welcome-question">
        Where should it draw from?
      </p>
      <div
        className="welcome-choices welcome-choices--scope"
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
      >
        {SCOPES.map((s) => {
          const on = s.id === scope;
          return (
            <MotionGlass
              key={s.id}
              className={cx('welcome-choice', on && 'is-selected')}
              radius="md"
              tone="subtle"
              {...cardLayer}
            >
              {on && <ChoiceGlow group="scope" radius={18} />}
              <button
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                className="welcome-choice__hit"
                onClick={() => choose(s.id)}
                data-scope={s.id}
              >
                <span className="welcome-choice__head">
                  <span className="welcome-choice__name">{s.name}</span>
                  <span className="welcome-choice__mark" aria-hidden>
                    {on && <Check size={14} strokeWidth={2} />}
                  </span>
                </span>
                <span className="welcome-choice__blurb">{s.blurb}</span>
                <span className="welcome-choice__meta tabular">
                  {plural(counts.get(s.id) ?? 0, 'chapter')}
                </span>
              </button>
            </MotionGlass>
          );
        })}
      </div>
      <SceneActions>
        <Button
          variant="primary"
          size="lg"
          onClick={next}
          iconRight={<ArrowRight size={18} strokeWidth={1.8} aria-hidden />}
        >
          Continue
        </Button>
      </SceneActions>
    </SceneBody>
  );
}

// ───────────────────────────── 3 · Name ─────────────────────────────

const NAME_TITLE: TitlePart[] = [{ text: 'Read. Then ' }, { text: 'answer back.', em: true }];

export function NameScene({ next, primaryRef }: SceneProps) {
  const name = useSettings((s) => s.name);
  const update = useSettings((s) => s.update);
  const inputId = useId();
  const hintId = useId();
  const fieldLayer = useLayer(2);
  const go = () => {
    update({ name: cleanName(useSettings.getState().name) });
    next();
  };
  usePrimary(primaryRef, go);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    go();
  };

  return (
    <SceneBody>
      <SceneEyebrow>Reflect</SceneEyebrow>
      <WelcomeTitle parts={NAME_TITLE} />
      <SceneLede>
        After each reading, write, or simply speak, what you heard. It stays here with you.
      </SceneLede>
      <motion.form className="welcome-name" onSubmit={onSubmit} {...fieldLayer}>
        <label htmlFor={inputId} className="welcome-question">
          What should Selah call you?
        </label>
        <input
          id={inputId}
          className="field welcome-name__input"
          type="text"
          inputMode="text"
          autoComplete="given-name"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="next"
          maxLength={NAME_MAX + 8}
          placeholder="Your first name"
          value={name}
          onChange={(e) => update({ name: draftName(e.target.value) })}
          aria-describedby={hintId}
        />
        <p id={hintId} className="welcome-hint">
          Optional. Used only for the greeting, and it never leaves this device.
        </p>
      </motion.form>
      <SceneActions>
        <Button
          variant="primary"
          size="lg"
          onClick={go}
          iconRight={<ArrowRight size={18} strokeWidth={1.8} aria-hidden />}
        >
          {name.trim() ? 'Continue' : 'Continue without a name'}
        </Button>
      </SceneActions>
    </SceneBody>
  );
}

// ───────────────────────────── 4 · Translation ─────────────────────────────

const TRANSLATION_IDS = TRANSLATIONS.map((t) => t.id);
const TRANSLATION_TITLE: TitlePart[] = [
  { text: 'Choose your ' },
  { text: 'translation.', em: true },
];

type Preview =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; text: string }
  | { status: 'error'; message: string };

function john316Ord(): number {
  const john = getBook('JHN');
  return john ? verseOrd(john.index, 3, 16) : -1;
}

/** John 3:16 in each translation, loaded one after another (BSB first: it is the default). */
function useJohnPreviews() {
  const [previews, setPreviews] = useState<Record<TranslationId, Preview>>(
    () =>
      Object.fromEntries(TRANSLATION_IDS.map((id) => [id, { status: 'idle' }])) as Record<
        TranslationId,
        Preview
      >,
  );
  const [attempt, setAttempt] = useState<Record<TranslationId, number>>(
    () => Object.fromEntries(TRANSLATION_IDS.map((id) => [id, 0])) as Record<TranslationId, number>,
  );
  const attemptKey = TRANSLATION_IDS.map((id) => attempt[id]).join('|');

  useEffect(() => {
    let alive = true;
    const ord = john316Ord();
    (async () => {
      for (const id of TRANSLATION_IDS) {
        if (!alive) return;
        let settled = false;
        setPreviews((p) => (p[id].status === 'ready' ? p : { ...p, [id]: { status: 'loading' } }));
        try {
          const data = await loadTranslation(id);
          settled = true;
          const text = verseTextByOrd(data, ord).trim();
          if (!alive) return;
          setPreviews((p) => ({
            ...p,
            [id]: text
              ? { status: 'ready', text }
              : { status: 'error', message: 'This verse is not in this translation.' },
          }));
        } catch {
          if (!alive) return;
          if (!settled)
            setPreviews((p) => ({
              ...p,
              [id]: { status: 'error', message: 'Could not load this translation.' },
            }));
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [attemptKey]);

  const retry = (id: TranslationId) => setAttempt((a) => ({ ...a, [id]: a[id] + 1 }));
  return { previews, retry };
}

export function TranslationScene({ next, primaryRef }: SceneProps) {
  usePrimary(primaryRef, next);
  const translation = useSettings((s) => s.translation);
  const update = useSettings((s) => s.update);
  const choose = (id: TranslationId) => update({ translation: id });
  const onKeyDown = useRadioKeys(TRANSLATION_IDS, translation, choose);
  const { previews, retry } = useJohnPreviews();
  const cardLayer = useLayer(2);
  const labelId = useId();

  return (
    <SceneBody>
      <SceneEyebrow>Read</SceneEyebrow>
      <WelcomeTitle parts={TRANSLATION_TITLE} />
      <SceneLede>The same words, three ways. You can change this any time.</SceneLede>
      <p id={labelId} className="sr-only">
        Translation
      </p>
      <div
        className="welcome-choices welcome-choices--tr"
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
      >
        {TRANSLATIONS.map((t) => {
          const on = t.id === translation;
          const pv = previews[t.id];
          return (
            <MotionGlass
              key={t.id}
              className={cx('welcome-choice', 'welcome-choice--tr', on && 'is-selected')}
              radius="md"
              tone="subtle"
              {...cardLayer}
            >
              {on && <ChoiceGlow group="translation" radius={18} />}
              <button
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                className="welcome-choice__hit"
                onClick={() => choose(t.id)}
                data-translation={t.id}
              >
                <span className="welcome-choice__head">
                  <span className="welcome-choice__abbr">{t.abbr}</span>
                  <span className="welcome-choice__mark" aria-hidden>
                    {on && <Check size={14} strokeWidth={2} />}
                  </span>
                </span>
                <span className="welcome-choice__name">{t.name}</span>
                <span className="welcome-choice__blurb">{t.blurb}</span>
                <span className="welcome-verse" aria-live="polite">
                  {pv.status === 'ready' ? (
                    <>
                      <span className="welcome-verse__text">“{pv.text}”</span>
                      <span className="welcome-verse__ref">John 3:16</span>
                    </>
                  ) : pv.status === 'error' ? (
                    <span className="welcome-verse__error">{pv.message}</span>
                  ) : (
                    <span className="welcome-verse__loading">
                      <span className="welcome-verse__orb" aria-hidden />
                      Opening John 3:16…
                    </span>
                  )}
                </span>
              </button>
              {pv.status === 'error' && (
                <div className="welcome-choice__extra">
                  <Button size="sm" variant="ghost" onClick={() => retry(t.id)}>
                    Try again
                  </Button>
                </div>
              )}
            </MotionGlass>
          );
        })}
      </div>
      <SceneActions>
        <Button
          variant="primary"
          size="lg"
          onClick={next}
          iconRight={<ArrowRight size={18} strokeWidth={1.8} aria-hidden />}
        >
          Read in {translationInfo(translation).abbr}
        </Button>
      </SceneActions>
    </SceneBody>
  );
}

// ───────────────────────────── 5 · Reminder ─────────────────────────────

const REMINDER_TITLE: TitlePart[] = [{ text: 'A gentle ' }, { text: 'reminder.', em: true }];

const PHASE_COPY: Record<Exclude<ReminderPhase, 'ask'>, { title: string; body: string }> = {
  denied: {
    title: 'Notifications are turned off for Selah.',
    body: isNative()
      ? 'That is all right. Your time is saved, and you can allow notifications later from Settings.'
      : 'That is all right. Your time is saved, and you can allow notifications later from your browser and Settings.',
  },
  dismissed: {
    title: 'No answer yet.',
    body: 'Your time is saved. Selah can ask again whenever you like, from Settings.',
  },
  unsupported: {
    title: 'This browser cannot show reminders.',
    body: 'Your time is saved. Open Selah in a browser that supports notifications, or install it to your home screen, and the reminder will be ready.',
  },
  'ios-install': {
    title: 'First, add Selah to your Home Screen.',
    body: 'On iPhone and iPad, reminders only work once Selah is installed. Your time is saved.',
  },
};

export function ReminderScene({ next, primaryRef }: SceneProps) {
  const time = useSettings((s) => s.reminder.time);
  const updateReminder = useSettings((s) => s.updateReminder);
  const [phase, setPhase] = useState<ReminderPhase>('ask');
  const [asking, setAsking] = useState(false);
  const inputId = useId();
  const presetsId = useId();
  const fieldLayer = useLayer(2);
  const value = normalizeTime(time, DEFAULT_REMINDER_TIME);

  const remind = async () => {
    if (asking) return;
    updateReminder({ enabled: true, time: value });
    const support = currentReminderSupport();
    if (support !== 'ready') {
      setPhase(support);
      return;
    }
    setAsking(true);
    const outcome = await askNotificationPermission();
    setAsking(false);
    const after = phaseForOutcome(outcome);
    if (after) setPhase(after);
    else next();
  };
  const notNow = () => {
    updateReminder({ enabled: false });
    next();
  };
  usePrimary(primaryRef, () => (phase === 'ask' ? void remind() : next()));

  return (
    <SceneBody>
      <SceneEyebrow>Each day</SceneEyebrow>
      <WelcomeTitle parts={REMINDER_TITLE} />
      <AnimatePresence mode="wait" initial={false}>
        {phase === 'ask' ? (
          <motion.div
            key="ask"
            className="welcome-reminder"
            exit={{ opacity: 0, y: -8, transition: { duration: 0.2 } }}
          >
            <SceneLede>
              Once a day, at a time you choose, Selah will let you know your reading is waiting
              {isNative() ? ', even when the app is closed.' : '.'}
            </SceneLede>
            <motion.div className="welcome-time" {...fieldLayer}>
              <label htmlFor={inputId} className="welcome-question">
                Remind me at
              </label>
              <input
                id={inputId}
                className="field welcome-time__input tabular"
                type="time"
                value={value}
                step={300}
                onChange={(e) =>
                  e.target.value && updateReminder({ time: normalizeTime(e.target.value, value) })
                }
                aria-describedby={presetsId}
              />
              <p className="welcome-hint" aria-live="polite">
                Every day {timeOfDayPhrase(value)}, at {formatClock(value)}.
              </p>
              <div
                className="welcome-presets"
                id={presetsId}
                role="group"
                aria-label="Suggested times"
              >
                {TIME_PRESETS.map((p) => (
                  <button
                    key={p.time}
                    type="button"
                    className={cx('welcome-preset', p.time === value && 'is-on')}
                    aria-pressed={p.time === value}
                    onClick={() => updateReminder({ time: p.time })}
                  >
                    <span>{p.label}</span>
                    <span className="welcome-preset__time tabular">{formatClock(p.time)}</span>
                  </button>
                ))}
              </div>
            </motion.div>
            <SceneActions
              secondary={
                <Button
                  variant="ghost"
                  onClick={notNow}
                  icon={<BellOff size={16} strokeWidth={1.7} aria-hidden />}
                >
                  Not now
                </Button>
              }
            >
              <Button
                variant="primary"
                size="lg"
                onClick={() => void remind()}
                loading={asking}
                icon={asking ? undefined : <Bell size={18} strokeWidth={1.8} aria-hidden />}
              >
                Remind me
              </Button>
            </SceneActions>
          </motion.div>
        ) : (
          <motion.div
            key={phase}
            className="welcome-reminder"
            data-reminder-phase={phase}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE_OUT } }}
          >
            <div className="welcome-note" role="status">
              <p className="welcome-note__title">{PHASE_COPY[phase].title}</p>
              <p className="welcome-note__body">{PHASE_COPY[phase].body}</p>
              {phase === 'ios-install' && (
                <ol className="welcome-steps-list">
                  <li>
                    <Share size={16} strokeWidth={1.7} aria-hidden /> Tap <strong>Share</strong> in
                    Safari’s toolbar.
                  </li>
                  <li>
                    <PlusSquare size={16} strokeWidth={1.7} aria-hidden /> Choose{' '}
                    <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    <Bell size={16} strokeWidth={1.7} aria-hidden /> Open Selah from your Home
                    Screen, then turn on reminders in Settings.
                  </li>
                </ol>
              )}
              <p className="welcome-note__time tabular">Saved for {formatClock(value)}</p>
            </div>
            <div className="welcome-actions">
              <Button
                variant="primary"
                size="lg"
                onClick={next}
                iconRight={<ArrowRight size={18} strokeWidth={1.8} aria-hidden />}
              >
                Continue
              </Button>
              <div className="welcome-actions__secondary">
                <Button variant="ghost" onClick={() => setPhase('ask')}>
                  Choose another time
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </SceneBody>
  );
}

// ───────────────────────────── 6 · Ready ─────────────────────────────

const READY_TITLE: TitlePart[] = [
  { text: 'Your first reading ' },
  { text: 'is waiting.', em: true },
];

export function ReadyScene({ primaryRef, onFinish }: SceneProps & { onFinish: () => void }) {
  usePrimary(primaryRef, onFinish);
  const name = useSettings((s) => s.name);
  const scope = useSettings((s) => s.scope);
  const translation = useSettings((s) => s.translation);
  const reminder = useSettings((s) => s.reminder);
  const quoteLayer = useLayer(2);
  const metaLayer = useLayer(3);
  const who = cleanName(name);

  return (
    <SceneBody>
      <SceneEyebrow>{who ? `Welcome, ${who}` : 'Welcome'}</SceneEyebrow>
      <WelcomeTitle parts={READY_TITLE} />
      <motion.figure className="welcome-blessing" {...quoteLayer}>
        <blockquote className="scripture--quote">
          The LORD bless you and keep you; the LORD make His face shine upon you and be gracious to
          you.
        </blockquote>
        <figcaption className="welcome-blessing__ref">Numbers 6:24–25</figcaption>
      </motion.figure>
      <motion.ul className="welcome-summary" aria-label="Your choices" {...metaLayer}>
        <li>{scopeInfo(scope).name}</li>
        <li>{translationInfo(translation).abbr}</li>
        <li>{reminder.enabled ? `Reminder at ${formatClock(reminder.time)}` : 'No reminder'}</li>
      </motion.ul>
      <SceneActions>
        <Button
          variant="primary"
          size="lg"
          onClick={onFinish}
          iconRight={<ArrowRight size={18} strokeWidth={1.8} aria-hidden />}
        >
          Open today’s reading
        </Button>
      </SceneActions>
    </SceneBody>
  );
}
