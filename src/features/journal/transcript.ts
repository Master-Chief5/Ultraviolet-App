/**
 * Placing dictated words into text that is already on the page.
 *
 * Speech engines hand back bare runs of words ("what stood out today was grace") with no idea
 * where the caret is. Everything here is about making those runs land the way a person would
 * have typed them: one space between words, a capital after a full stop, nothing doubled.
 *
 * Pure functions, no DOM — unit-tested in transcript.test.ts.
 */

export interface Insertion {
  /** The whole text after the insertion */
  text: string;
  /** Where the caret belongs afterwards (just after the dictated words) */
  caret: number;
}

type Segment =
  | { type: 'text'; value: string }
  | { type: 'break'; value: 'paragraph' | 'line' }
  | { type: 'mark'; value: string };

/** Collapse every run of whitespace (engines pad results unpredictably) and trim. */
export function normalizeChunk(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** A chunk reduced to bare lower-case words, for recognising spoken commands. */
function bare(chunk: string): string {
  return chunk
    .toLowerCase()
    .replace(/^[\s.,!?;:]+|[\s.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Commands that are only obeyed when they arrive as a result of their own — the speaker paused,
 * said just this, and paused again. "A long period of time" is never touched.
 */
const WHOLE_CHUNK: Record<string, Segment> = {
  'new paragraph': { type: 'break', value: 'paragraph' },
  'next paragraph': { type: 'break', value: 'paragraph' },
  'new line': { type: 'break', value: 'line' },
  newline: { type: 'break', value: 'line' },
  'next line': { type: 'break', value: 'line' },
  period: { type: 'mark', value: '.' },
  'full stop': { type: 'mark', value: '.' },
  comma: { type: 'mark', value: ',' },
  'question mark': { type: 'mark', value: '?' },
  'exclamation mark': { type: 'mark', value: '!' },
  'exclamation point': { type: 'mark', value: '!' },
};

/** Words that, in front of "new paragraph", mean the speaker is talking about one rather than asking for one. */
const DETERMINERS = new Set([
  'a',
  'the',
  'this',
  'that',
  'another',
  'my',
  'your',
  'our',
  'his',
  'her',
  'their',
  'each',
  'every',
  'whole',
  'brand',
]);

/**
 * Split a final result into words and the commands spoken in it.
 * Only "new paragraph" is honoured in the middle of a run of speech; it is unambiguous enough
 * ("new line" is not — "a new line of thought").
 */
export function splitCommands(chunk: string): Segment[] {
  const text = normalizeChunk(chunk);
  if (!text) return [];
  const whole = WHOLE_CHUNK[bare(text)];
  if (whole) return [whole];

  const out: Segment[] = [];
  const re = /\bnew paragraph\b/gi;
  let from = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = text.slice(from, m.index);
    const prevWord = /([A-Za-z']+)[\s,]*$/.exec(before)?.[1]?.toLowerCase();
    if (prevWord && DETERMINERS.has(prevWord)) continue;
    const words = before.replace(/[\s,]+$/, '').trim();
    if (words) out.push({ type: 'text', value: words });
    out.push({ type: 'break', value: 'paragraph' });
    from = m.index + m[0].length;
    // swallow punctuation the engine attached to the command itself
    const tail = /^[\s.,]+/.exec(text.slice(from));
    if (tail) from += tail[0].length;
  }
  const rest = text.slice(from).trim();
  if (rest) out.push({ type: 'text', value: rest });
  return out;
}

const SENTENCE_END = /[.!?…]["'”’)\]]*$/;
const OPENERS = /[(\[{“‘/]$/;
const STARTS_WITH_CLOSER = /^[.,!?;:)\]}%…’”]/;

/**
 * Words an engine capitalises only because a new recognition session began. Safe to lower-case
 * mid-sentence. Deliberately leaves out "I", names, and He / Him / You — in a journal like this
 * those capitals are usually meant.
 */
const SOFT_WORDS = new Set(
  (
    'the and but so it a an in on of to for with when then because that this is was are were or if as at by from ' +
    'we they my our their there not just also what which who how why where while even still yet maybe sometimes ' +
    'today now here these those be been have has had do does did can could will would should about after before ' +
    "into over under again very really all some it's that's there's"
  ).split(' '),
);

function capitalizeFirst(s: string): string {
  const m = /^(["'“‘(\[]*)(\p{Ll})/u.exec(s);
  if (!m) return s;
  return m[1] + m[2].toLocaleUpperCase() + s.slice(m[0].length);
}

function softenFirst(s: string): string {
  const m = /^([A-Z][a-z']*)(?=$|[\s.,!?;:])/.exec(s);
  if (!m) return s;
  const word = m[1].toLowerCase();
  return SOFT_WORDS.has(word) ? word + s.slice(m[1].length) : s;
}

/** True when whatever comes next starts a sentence. */
function atSentenceStart(before: string): boolean {
  const ctx = before.replace(/[ \t]+$/, '');
  return ctx === '' || ctx.endsWith('\n') || SENTENCE_END.test(ctx);
}

/**
 * What to append to `before` so that `words` reads naturally after it: a joining space when one
 * is needed, a capital at the start of a sentence, a soft word un-capitalised in the middle of one.
 * Also used to draw the live "ghost" of words still being recognised.
 */
export function composePiece(before: string, words: string): string {
  const piece = normalizeChunk(words);
  if (!piece) return '';
  if (STARTS_WITH_CLOSER.test(piece)) return piece;
  const cased = atSentenceStart(before) ? capitalizeFirst(piece) : softenFirst(piece);
  const needsSpace = before.length > 0 && !/\s$/.test(before) && !OPENERS.test(before);
  return (needsSpace ? ' ' : '') + cased;
}

function applyBreak(out: string, kind: 'paragraph' | 'line'): string {
  const trimmed = out.replace(/[ \t]+$/, '');
  if (!trimmed) return trimmed;
  if (kind === 'line') return `${trimmed}\n`;
  const trailing = /\n*$/.exec(trimmed)?.[0].length ?? 0;
  return trimmed + '\n'.repeat(Math.max(0, 2 - trailing));
}

/**
 * Insert a finished piece of dictation into `text`, replacing the selection [start, end).
 * Returns the new text and where the caret should sit.
 */
export function insertDictation(text: string, start: number, end: number, raw: string): Insertion {
  const a = Math.max(0, Math.min(start, end, text.length));
  const b = Math.max(a, Math.min(Math.max(start, end), text.length));
  const segments = splitCommands(raw);
  if (!segments.length) return { text, caret: b };

  let out = text.slice(0, a);
  const after = text.slice(b);
  let endsWithWords = false;

  for (const seg of segments) {
    if (seg.type === 'break') {
      out = applyBreak(out, seg.value);
      endsWithWords = false;
    } else if (seg.type === 'mark') {
      const trimmed = out.replace(/[ \t]+$/, '');
      // nothing to punctuate, or already punctuated: leave it alone
      if (trimmed && !/[.,!?;:\n]$/.test(trimmed)) out = trimmed + seg.value;
      endsWithWords = true;
    } else {
      out += composePiece(out, seg.value);
      endsWithWords = true;
    }
  }

  const caret = out.length;
  const spacer =
    endsWithWords && after !== '' && !/^\s/.test(after) && !STARTS_WITH_CLOSER.test(after)
      ? ' '
      : '';
  return { text: out + spacer + after, caret };
}

/** Append dictation to the end of `text`. */
export function appendDictation(text: string, raw: string): Insertion {
  return insertDictation(text, text.length, text.length, raw);
}
