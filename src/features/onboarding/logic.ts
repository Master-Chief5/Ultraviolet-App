/**
 * Pure helpers for the welcome flow (no React, no DOM): the order of the title cards, how their
 * titles split into words, name and clock-time tidying, what a key press or a swipe means, and
 * which reminder path a device can take. Unit-tested in logic.test.ts.
 */

// ───────────────────────────── Steps ─────────────────────────────

export const STEP_IDS = ['title', 'scope', 'name', 'translation', 'reminder', 'ready'] as const;
export type StepId = (typeof STEP_IDS)[number];
export const STEP_COUNT = STEP_IDS.length;

/** sessionStorage key that remembers the current card across a refresh. */
export const STEP_STORAGE_KEY = 'selah:welcome:step';

export function isStepId(value: unknown): value is StepId {
  return typeof value === 'string' && (STEP_IDS as readonly string[]).includes(value);
}

/** The card to resume on; anything unknown starts from the title. */
export function parseStoredStep(raw: string | null | undefined): StepId {
  return isStepId(raw) ? raw : 'title';
}

export function stepIndex(id: StepId): number {
  return STEP_IDS.indexOf(id);
}

export function nextStepId(id: StepId): StepId | undefined {
  return STEP_IDS[stepIndex(id) + 1];
}

export function prevStepId(id: StepId): StepId | undefined {
  const i = stepIndex(id);
  return i > 0 ? STEP_IDS[i - 1] : undefined;
}

/** What happened after "Remind me" — each outcome other than 'ask' is its own small card. */
export type ReminderPhase = 'ask' | 'denied' | 'dismissed' | 'ios-install' | 'unsupported';

// ───────────────────────────── Titles ─────────────────────────────

/** A run of a title; `em` runs are set in gold italic. */
export interface TitlePart {
  text: string;
  em?: boolean;
}

export interface TitleWord {
  text: string;
  em: boolean;
  /** Whether a space follows this word (false inside "re-" + "joined" style joins and at the end) */
  space: boolean;
}

/** Split title runs into words for the word-by-word reveal, keeping the emphasis and the spacing. */
export function titleWords(parts: readonly TitlePart[]): TitleWord[] {
  const out: TitleWord[] = [];
  for (const part of parts) {
    const em = part.em === true;
    const tokens = part.text.split(/(\s+)/);
    for (const token of tokens) {
      if (!token) continue;
      if (/^\s+$/.test(token)) {
        if (out.length) out[out.length - 1].space = true;
        continue;
      }
      out.push({ text: token, em, space: false });
    }
  }
  if (out.length) out[out.length - 1].space = false;
  return out;
}

/** The plain sentence a title spells (for aria-label and document outlines). */
export function titleText(parts: readonly TitlePart[]): string {
  return parts
    .map((p) => p.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

// ───────────────────────────── Name ─────────────────────────────

export const NAME_MAX = 32;

/** What is kept while typing: no control characters or line breaks, no leading space, capped length. */
export function draftName(raw: string): string {
  const flat = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/^\s+/, '').replace(/\s{2,}/g, ' ');
  return Array.from(flat).slice(0, NAME_MAX).join('');
}

/** What is stored when the step is left: trimmed and tidy. */
export function cleanName(raw: string): string {
  return draftName(raw).trim();
}

/** "Good morning, Ana." — or just "Good morning." when no name was given. */
export function greetingLine(greeting: string, name: string): string {
  const who = cleanName(name);
  return who ? `${greeting}, ${who}.` : `${greeting}.`;
}

// ───────────────────────────── Clock time ─────────────────────────────

export const DEFAULT_REMINDER_TIME = '07:30';

export function isClockTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Accepts "7:30", "07:30", "07:30:00" → "07:30"; anything else gives the fallback. */
export function normalizeTime(value: unknown, fallback: string = DEFAULT_REMINDER_TIME): string {
  if (typeof value !== 'string') return fallback;
  const m = /^\s*(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*$/.exec(value);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export interface TimePreset {
  time: string;
  label: string;
}

/** One-tap choices beside the time field. */
export const TIME_PRESETS: readonly TimePreset[] = [
  { time: '06:00', label: 'First light' },
  { time: '07:30', label: 'Morning' },
  { time: '12:30', label: 'Midday' },
  { time: '21:00', label: 'Evening' },
];

/** A soft phrase for a time of day: "before the day begins", "in the evening"… */
export function timeOfDayPhrase(hhmm: string): string {
  const h = Number(normalizeTime(hhmm).slice(0, 2));
  if (h < 4) return 'in the still of the night';
  if (h < 7) return 'before the day begins';
  if (h < 11) return 'in the morning';
  if (h < 14) return 'around midday';
  if (h < 17) return 'in the afternoon';
  if (h < 21) return 'in the evening';
  return 'before you sleep';
}

// ───────────────────────────── Reminders ─────────────────────────────

export interface ReminderEnv {
  /** iPhone / iPad */
  ios: boolean;
  /** Launched from the Home Screen */
  standalone: boolean;
  /** `Notification` exists in this browser */
  hasNotification: boolean;
}

export type ReminderSupport = 'ready' | 'ios-install' | 'unsupported';

/**
 * Which path "Remind me" can take here. iOS only offers notifications to web apps that were
 * added to the Home Screen, so in Safari proper the answer is "install first".
 */
export function reminderSupport(env: ReminderEnv): ReminderSupport {
  if (env.ios && !env.standalone) return 'ios-install';
  return env.hasNotification ? 'ready' : 'unsupported';
}

export type PermissionOutcome = 'granted' | 'denied' | 'dismissed' | 'unsupported';

/** Normalise whatever Notification.requestPermission() gave back. */
export function outcomeFromPermission(permission: unknown): PermissionOutcome {
  if (permission === 'granted') return 'granted';
  if (permission === 'denied') return 'denied';
  if (permission === 'default') return 'dismissed';
  return 'unsupported';
}

/** The card to show after asking, or undefined when the flow should simply move on. */
export function phaseForOutcome(outcome: PermissionOutcome): ReminderPhase | undefined {
  return outcome === 'granted' ? undefined : outcome;
}

// ───────────────────────────── Keyboard & touch ─────────────────────────────

export type NavIntent = 'primary' | 'next' | 'back' | 'blur';

export interface KeyLike {
  key: string;
  repeat?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
}

export interface KeyContext {
  /** Focus is in a text-like field (input, textarea, select) */
  field: boolean;
  /** Focus is inside a radio group, where the arrow keys move the selection */
  choice: boolean;
  /** Focus is on a button or link, which handles Enter itself */
  control: boolean;
  /** A dialog is open on top of the flow */
  dialog: boolean;
}

/**
 * What a key press means for the flow, or undefined when the focused control should keep it:
 *  Enter → the card's primary action, → → the next card, ← / Esc → the previous one.
 * Fields keep their own keys (Esc first leaves the field); radio groups keep the arrows but
 * hand Enter back, so "arrow to a choice, Enter" continues.
 */
export function keyIntent(e: KeyLike, ctx: KeyContext): NavIntent | undefined {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || ctx.dialog) return undefined;
  switch (e.key) {
    case 'Enter':
      if (e.repeat || e.shiftKey || ctx.field || ctx.control) return undefined;
      return 'primary';
    case 'ArrowRight':
      if (e.repeat || e.shiftKey || ctx.field || ctx.choice) return undefined;
      return 'next';
    case 'ArrowLeft':
      if (e.repeat || e.shiftKey || ctx.field || ctx.choice) return undefined;
      return 'back';
    case 'Escape':
      if (e.repeat) return undefined;
      return ctx.field ? 'blur' : 'back';
    default:
      return undefined;
  }
}

export const SWIPE_MIN_DISTANCE = 64;
export const SWIPE_MAX_MS = 700;

/** A deliberate, mostly-horizontal flick: left → next, right → back. */
export function swipeIntent(dx: number, dy: number, ms: number): 'next' | 'back' | undefined {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || ms > SWIPE_MAX_MS) return undefined;
  if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2.2) return undefined;
  return dx < 0 ? 'next' : 'back';
}

/** Move within a list of choices with the arrow keys / Home / End (wraps). */
export function rovingIndex(key: string, current: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (current + 1 + count) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

// ───────────────────────────── Copy ─────────────────────────────

export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** The toast after a backup has been restored. */
export function restoreMessage(summary: { chapters: number; entries: number }): string {
  const parts: string[] = [];
  if (summary.chapters > 0) parts.push(plural(summary.chapters, 'chapter'));
  if (summary.entries > 0) parts.push(plural(summary.entries, 'reflection'));
  if (!parts.length) return 'Welcome back. Your backup is restored.';
  return `Welcome back. ${parts.join(' and ')} restored.`;
}

/** A kind sentence for a backup that could not be read. */
export function restoreErrorMessage(error: unknown): string {
  const detail = error instanceof Error && error.message ? error.message : 'The file could not be read.';
  return `${detail} Nothing was changed. You can try another file.`;
}

/** Backups are small JSON files; anything huge is certainly something else. */
export const BACKUP_MAX_BYTES = 64 * 1024 * 1024;
