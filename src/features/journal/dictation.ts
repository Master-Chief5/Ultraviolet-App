/**
 * Voice typing engine: a small state machine over the Web Speech API.
 *
 * The browser recogniser is treated as an unreliable stream that stops whenever it likes
 * (Chrome ends a session after a silence or about a minute; iOS Safari ends after every phrase).
 * This controller keeps one logical "listening" run alive across those stops, hands each finished
 * phrase to the caller exactly once, and turns every failure into a state the UI can explain.
 *
 * It only knows the tiny `RecognizerLike` interface, so tests drive it with a fake recogniser
 * (dictation.test.ts) and the app passes the real one (useDictation.ts). No DOM, no React.
 */
import { normalizeChunk } from './transcript';

// ───────────────────────────── recogniser interface ─────────────────────────────

export interface RecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}
export interface RecognitionResultLike {
  isFinal: boolean;
  readonly length?: number;
  [index: number]: RecognitionAlternativeLike | undefined;
}
export interface RecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<RecognitionResultLike>;
}
export interface RecognitionErrorLike {
  error: string;
  message?: string;
}

/** The slice of SpeechRecognition this app uses. */
export interface RecognizerLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: RecognitionErrorLike) => void) | null;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onspeechstart?: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type RecognizerFactory = () => RecognizerLike;

// ───────────────────────────── public state ─────────────────────────────

export type DictationStatus = 'idle' | 'requesting' | 'listening' | 'paused' | 'error';

export type DictationErrorCode =
  | 'unsupported'
  | 'not-allowed'
  | 'service-not-allowed'
  | 'audio-capture'
  | 'network'
  | 'language-not-supported'
  | 'unknown';

/** Why listening paused without anything being wrong. */
export type PauseReason =
  /** Several silences in a row */
  | 'silence'
  /** The browser took the microphone away (another app, a call, the engine aborting) */
  | 'interrupted'
  /** The browser will only start again from a tap (iOS) */
  | 'needs-tap'
  /** The engine keeps stopping straight away */
  | 'stalled'
  /** The app went to the background */
  | 'away';

export interface DictationSnapshot {
  status: DictationStatus;
  /** Words heard but not yet settled — show them, never save them */
  interim: string;
  error?: DictationErrorCode;
  pause?: PauseReason;
  /** Clock time (ms) at which this listening run began */
  since?: number;
}

export interface DictationQuirks {
  /**
   * Android Chrome marks interim results as final but with confidence 0, and can repeat earlier
   * words inside later finals. Treat the former as interim and trim the latter.
   */
  android?: boolean;
}

export interface DictationOptions {
  /** Undefined when the browser has no speech recognition */
  createRecognizer?: RecognizerFactory;
  /** BCP-47 tag, read at the start of every session */
  lang: () => string;
  /** A finished phrase. Called once per phrase, in order. */
  onFinal: (text: string) => void;
  onChange: (snapshot: DictationSnapshot) => void;
  /** 0..1 pulse each time the engine reports speech (drives the listening light) */
  onActivity?: (level: number) => void;
  quirks?: DictationQuirks;
  /** Consecutive silent sessions tolerated before pausing (default 4 ≈ half a minute of thinking) */
  maxSilentRestarts?: number;
  /** Consecutive instant failures tolerated before pausing (default 4) */
  maxFailures?: number;
}

/** A session that lasted at least this long is treated as healthy, whatever it heard. */
const HEALTHY_SESSION_MS = 2500;
const RESTART_MS = 200;
const BACKOFF_BASE_MS = 300;
const BACKOFF_MAX_MS = 4000;
/** After stop(), how long to wait for the engine to hand over its last words before cutting it off. */
const STOP_GRACE_MS = 1500;

interface Session {
  rec: RecognizerLike;
  /** Started by the controller rather than by a tap */
  auto: boolean;
  startedAt: number;
  /** Result indexes already handed to onFinal */
  committed: Set<number>;
  /** Lower-cased words committed in this session (Android repeat trimming) */
  words: string[];
  interim: string;
  heard: boolean;
  noSpeech: boolean;
  pause?: PauseReason;
  fatal?: DictationErrorCode;
}

const now = () => Date.now();

export class DictationController {
  private readonly opts: DictationOptions;
  private snap: DictationSnapshot = { status: 'idle', interim: '' };
  private session: Session | null = null;
  /** The user wants to be listening (survives the engine's own stops) */
  private wanted = false;
  private silent = 0;
  private failures = 0;
  /** A session in this run reached "listening" at least once */
  private everListened = false;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(opts: DictationOptions) {
    this.opts = opts;
  }

  get supported(): boolean {
    return !!this.opts.createRecognizer;
  }

  get snapshot(): DictationSnapshot {
    return this.snap;
  }

  /** Begin (or resume) listening. Call from a tap: browsers only open the microphone on a gesture. */
  start(): void {
    if (this.disposed) return;
    if (!this.opts.createRecognizer) {
      this.set({ status: 'error', interim: '', error: 'unsupported' });
      return;
    }
    if (this.wanted && (this.snap.status === 'listening' || this.snap.status === 'requesting'))
      return;
    this.wanted = true;
    this.silent = 0;
    this.failures = 0;
    this.everListened = false;
    this.set({ status: 'requesting', interim: '' });
    this.begin(false);
  }

  /**
   * Finish gracefully: the engine is asked to stop and given a moment to deliver its last words.
   * The status becomes idle straight away; any late words still arrive through onFinal.
   */
  stop(): void {
    if (this.disposed) return;
    this.wanted = false;
    this.clearRestart();
    const s = this.session;
    if (!s) {
      this.set({ status: 'idle', interim: '' });
      return;
    }
    this.set({ status: 'idle', interim: this.snap.interim, since: undefined });
    try {
      s.rec.stop();
    } catch {
      this.retire(true);
      return;
    }
    this.clearStop();
    this.stopTimer = setTimeout(() => {
      if (this.session === s) this.retire(true);
    }, STOP_GRACE_MS);
  }

  /**
   * Stop at once and release the microphone. With `flush` (default) the words on screen that the
   * engine had not settled yet are kept; without it they are dropped.
   */
  cancel(flush = true): void {
    if (this.disposed) return;
    this.wanted = false;
    this.clearRestart();
    this.retire(flush);
    this.set({ status: 'idle', interim: '' });
  }

  /** The app is going to the background: keep the words, drop the microphone, wait for a tap. */
  suspend(): void {
    if (this.disposed) return;
    const active = this.wanted || this.session !== null;
    if (!active) return;
    const wasListening = this.wanted;
    this.wanted = false;
    this.clearRestart();
    this.retire(true);
    this.set(
      wasListening
        ? { status: 'paused', interim: '', pause: 'away' }
        : { status: 'idle', interim: '' },
    );
  }

  /** Clear an error or a pause without starting. */
  dismiss(): void {
    if (this.disposed) return;
    if (this.snap.status === 'error' || this.snap.status === 'paused')
      this.set({ status: 'idle', interim: '' });
  }

  /** Release everything. The controller is inert afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.wanted = false;
    this.clearRestart();
    this.retire(false);
    this.disposed = true;
  }

  // ───────────────────────────── internals ─────────────────────────────

  private set(next: DictationSnapshot): void {
    const a = this.snap;
    if (
      a.status === next.status &&
      a.interim === next.interim &&
      a.error === next.error &&
      a.pause === next.pause &&
      a.since === next.since
    ) {
      return;
    }
    this.snap = next;
    this.opts.onChange(next);
  }

  private clearRestart(): void {
    if (this.restartTimer !== undefined) clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
  }

  private clearStop(): void {
    if (this.stopTimer !== undefined) clearTimeout(this.stopTimer);
    this.stopTimer = undefined;
  }

  /** Hand a phrase to the caller. */
  private emit(text: string): void {
    const clean = normalizeChunk(text);
    if (clean) this.opts.onFinal(clean);
  }

  /** Drop the current session: optionally keep its unsettled words, then silence and abort it. */
  private retire(flush: boolean): void {
    this.clearStop();
    const s = this.session;
    if (!s) return;
    this.session = null;
    if (flush && s.interim) this.emit(s.interim);
    s.rec.onstart = s.rec.onend = s.rec.onerror = s.rec.onresult = null;
    if ('onspeechstart' in s.rec) s.rec.onspeechstart = null;
    try {
      s.rec.abort();
    } catch {
      /* already stopped */
    }
  }

  private begin(auto: boolean): void {
    const create = this.opts.createRecognizer;
    if (!create) return;
    // A previous session may still be winding down after stop(): keep its words, then replace it.
    this.retire(true);

    let rec: RecognizerLike;
    try {
      rec = create();
      rec.lang = this.opts.lang();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
    } catch {
      this.fail('unknown');
      return;
    }

    const s: Session = {
      rec,
      auto,
      startedAt: now(),
      committed: new Set(),
      words: [],
      interim: '',
      heard: false,
      noSpeech: false,
    };
    this.session = s;
    const live = () => this.session === s;

    rec.onstart = () => {
      if (!live()) return;
      s.startedAt = now();
      this.everListened = true;
      if (this.wanted)
        this.set({
          status: 'listening',
          interim: this.snap.interim,
          since: this.snap.since ?? now(),
        });
    };
    rec.onspeechstart = () => {
      if (live() && this.wanted) this.opts.onActivity?.(0.45);
    };
    rec.onresult = (e) => {
      if (live()) this.onResult(s, e);
    };
    rec.onerror = (e) => {
      if (live()) this.onError(s, e.error);
    };
    rec.onend = () => {
      if (live()) this.onEnd(s);
    };

    try {
      rec.start();
    } catch (err) {
      this.session = null;
      const name = err instanceof Error ? err.name : '';
      if (auto && this.everListened) this.pause('needs-tap');
      else
        this.fail(
          name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : 'unknown',
        );
    }
  }

  private onResult(s: Session, e: RecognitionEventLike): void {
    s.heard = true;
    this.silent = 0;
    this.failures = 0;
    const android = !!this.opts.quirks?.android;
    const pending: string[] = [];

    // Walk every result, not just those from resultIndex: Safari reports resultIndex 0 throughout.
    for (let i = 0; i < e.results.length; i++) {
      const result = e.results[i];
      const alt = result?.[0];
      if (!result || !alt) continue;
      if (s.committed.has(i)) continue;
      const settled = result.isFinal && !(android && alt.confidence === 0);
      if (!settled) {
        pending.push(alt.transcript);
        continue;
      }
      s.committed.add(i);
      let text = normalizeChunk(alt.transcript);
      if (android) text = trimRepeat(s.words, text);
      if (text) {
        s.words.push(...wordsOf(text));
        this.emit(text);
      }
    }

    const interim = normalizeChunk(pending.join(' '));
    const grew = Math.max(0, interim.length - s.interim.length);
    s.interim = interim;
    this.opts.onActivity?.(Math.min(1, 0.35 + grew / 14));
    // Late words after stop() are delivered but no longer shown as "being heard".
    this.set({ ...this.snap, interim: this.wanted ? interim : '' });
  }

  private onError(s: Session, code: string): void {
    switch (code) {
      case 'no-speech':
        s.noSpeech = true;
        return;
      case 'aborted':
        // We never abort a live session ourselves (retire() detaches first), so the browser did.
        s.pause = 'interrupted';
        return;
      case 'not-allowed':
      case 'service-not-allowed':
        // iOS refuses to reopen the microphone without a tap: that is a pause, not a denial.
        if (s.auto && this.everListened) s.pause = 'needs-tap';
        else s.fatal = code;
        break;
      case 'audio-capture':
      case 'network':
      case 'language-not-supported':
        s.fatal = code;
        break;
      default:
        s.fatal = 'unknown';
    }
    if (s.fatal) {
      this.wanted = false;
      this.clearRestart();
      this.set({ status: 'error', interim: this.snap.interim, error: s.fatal });
    }
  }

  private onEnd(s: Session): void {
    this.clearStop();
    this.session = null;
    // The session is over: nothing will settle these words now, so keep them as heard.
    if (s.interim) {
      const words = s.interim;
      s.interim = '';
      this.emit(words);
    }

    if (s.fatal) {
      this.set({ status: 'error', interim: '', error: s.fatal });
      return;
    }
    if (!this.wanted) {
      // Stopped by the user (or already paused / failed): settle.
      if (
        this.snap.status === 'listening' ||
        this.snap.status === 'requesting' ||
        this.snap.status === 'idle'
      ) {
        this.set({ status: 'idle', interim: '' });
      } else {
        this.set({ ...this.snap, interim: '' });
      }
      return;
    }
    if (s.pause) {
      this.pause(s.pause);
      return;
    }

    const healthy = s.heard || now() - s.startedAt >= HEALTHY_SESSION_MS;
    let delay = RESTART_MS;
    if (s.noSpeech && !s.heard) {
      this.silent++;
      if (this.silent > (this.opts.maxSilentRestarts ?? 4)) {
        this.pause('silence');
        return;
      }
    } else if (healthy) {
      this.failures = 0;
    } else {
      this.failures++;
      if (this.failures > (this.opts.maxFailures ?? 4)) {
        this.pause('stalled');
        return;
      }
      delay = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (this.failures - 1));
    }

    this.set({ ...this.snap, interim: '' });
    this.clearRestart();
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      if (this.wanted && !this.disposed) this.begin(true);
    }, delay);
  }

  private pause(reason: PauseReason): void {
    this.wanted = false;
    this.clearRestart();
    this.set({ status: 'paused', interim: '', pause: reason });
  }

  private fail(code: DictationErrorCode): void {
    this.wanted = false;
    this.clearRestart();
    this.set({ status: 'error', interim: '', error: code });
  }
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Android can deliver "hello", then "hello how are you" as two finals in one session.
 * When a final begins with everything already committed in this session, keep only what is new.
 */
export function trimRepeat(committed: string[], text: string): string {
  if (!committed.length) return text;
  const incoming = text.split(/\s+/).filter(Boolean);
  const incomingBare = incoming.map((w) => wordsOf(w)[0] ?? '');
  if (incomingBare.length <= committed.length) return text;
  for (let i = 0; i < committed.length; i++) {
    if (incomingBare[i] !== committed[i]) return text;
  }
  return incoming.slice(committed.length).join(' ');
}

// ───────────────────────────── human messages ─────────────────────────────

export interface Platform {
  ios?: boolean;
  android?: boolean;
}

export interface DictationNotice {
  /** Short line for the bar */
  title: string;
  /** One or two plain sentences */
  message: string;
  /** What the main button should offer */
  action: 'retry' | 'resume' | 'keyboard';
}

/** Explain an error in words a person can act on. */
export function describeError(code: DictationErrorCode, p: Platform = {}): DictationNotice {
  switch (code) {
    case 'unsupported':
      return {
        title: 'Voice typing is not available here',
        message: p.ios
          ? 'This browser cannot listen on its own. Tap the page and use the microphone on your keyboard instead. It writes straight onto the page.'
          : 'This browser does not offer speech recognition. Chrome, Edge and Safari do. You can also use the microphone key on your keyboard, which writes straight onto the page.',
        action: 'keyboard',
      };
    case 'not-allowed':
      return {
        title: 'The microphone is turned off',
        message: p.ios
          ? 'Selah is not allowed to listen. Open Settings, then Safari, then Microphone, and choose Allow. Or tap the “aA” in the address bar, then Website Settings. Then try again.'
          : p.android
            ? 'Selah is not allowed to listen. Tap the lock beside the address, then Permissions, and allow the microphone. Then try again.'
            : 'Selah is not allowed to listen. Click the lock or the microphone icon beside the address bar, allow the microphone for this site, and try again.',
        action: 'retry',
      };
    case 'service-not-allowed':
      return {
        title: 'Speech recognition is switched off',
        message: p.ios
          ? 'Dictation is turned off on this device. Turn on Siri & Dictation in Settings, or use the microphone on your keyboard.'
          : 'This device or browser has speech recognition switched off. You can use the microphone key on your keyboard instead.',
        action: 'keyboard',
      };
    case 'audio-capture':
      return {
        title: 'No microphone found',
        message:
          'Check that a microphone is connected and that no other app is using it, then try again.',
        action: 'retry',
      };
    case 'network':
      return {
        title: 'Voice typing needs a connection',
        message:
          'Your browser recognises speech online, and it could not reach the service. Everything you have written is safe. Keep typing, or try again when you are connected.',
        action: 'retry',
      };
    case 'language-not-supported':
      return {
        title: 'That language is not supported',
        message:
          'This browser cannot recognise the voice typing language chosen in Settings. Pick another there, then try again.',
        action: 'retry',
      };
    default:
      return {
        title: 'Voice typing stopped',
        message:
          'Something went wrong while listening. Your words are safe. Try again, or keep writing by hand.',
        action: 'retry',
      };
  }
}

/** Explain a pause. */
export function describePause(reason: PauseReason): DictationNotice {
  switch (reason) {
    case 'silence':
      return {
        title: 'Paused',
        message:
          'I did not hear anything for a while, so I stopped listening. Tap the microphone when you are ready.',
        action: 'resume',
      };
    case 'interrupted':
      return {
        title: 'Paused',
        message: 'Something else took the microphone. Tap to carry on.',
        action: 'resume',
      };
    case 'needs-tap':
      return {
        title: 'Paused',
        message:
          'Your browser stopped listening. Tap the microphone to carry on from where you were.',
        action: 'resume',
      };
    case 'stalled':
      return {
        title: 'Paused',
        message:
          'Listening kept stopping. Tap the microphone to try again, or keep writing by hand.',
        action: 'resume',
      };
    case 'away':
      return {
        title: 'Paused',
        message: 'Listening stopped while you were away. Tap the microphone to carry on.',
        action: 'resume',
      };
  }
}

/** "0:07", "12:40" */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
