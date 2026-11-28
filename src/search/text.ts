/**
 * Text processing shared by the index, the query parser and the topic matcher:
 * Unicode folding, tokenisation with character offsets, a light English + KJV stemmer,
 * stop words and a bounded edit distance.
 */

/** A token of a verse or query, with offsets into the original string. */
export interface Token {
  /** inclusive start offset (UTF-16) in the source string */
  start: number;
  /** exclusive end offset */
  end: number;
  /** folded surface form: lower-case, accents removed, possessive removed ("God’s" → "god") */
  word: string;
  /** stem used for matching ("loveth" → "lov") */
  stem: string;
}

const WORD_RE = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’ʼ‘][\p{L}\p{M}]+)*/gu;
const PLAIN_RE = /^[a-z0-9]+$/;

/**
 * Fold one raw word: NFKD + strip marks, lower-case, unify apostrophes, drop possessive "'s",
 * then drop remaining apostrophes ("don't" → "dont").
 */
export function foldWord(raw: string): string {
  let w = raw.toLowerCase();
  if (PLAIN_RE.test(w)) return w;
  w = w.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’ʼ‘`´]/g, "'");
  w = w.replace(/'s$/, '').replace(/'/g, '');
  return w;
}

/** Normalise free text for comparisons: folded words joined by single spaces. */
export function normalizeText(s: string): string {
  return tokenize(s)
    .map((t) => t.word)
    .join(' ');
}

const stemCache = new Map<string, string>();

/** Tokenise a string into words with offsets, folded forms and stems. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  if (!text) return out;
  WORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WORD_RE.exec(text))) {
    const word = foldWord(m[0]);
    if (!word) continue;
    out.push({ start: m.index, end: m.index + m[0].length, word, stem: stem(word) });
  }
  return out;
}

/** Iterate folded words of a text without allocating Token objects (index build hot path). */
export function forEachWord(text: string, cb: (word: string) => void): void {
  WORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WORD_RE.exec(text))) {
    const w = foldWord(m[0]);
    if (w) cb(w);
  }
}

// ───────────────────────────── stop words ─────────────────────────────

/** Function words: indexed (so phrases work) but ignored for ranking. Includes archaic forms. */
export const STOP_WORDS: ReadonlySet<string> = new Set(
  (
    'a about above after again against all am an and any are aren as at be because been before being below ' +
    'between both but by can cannot could did do does doing down during each few for from further had has ' +
    'have having he her here hers herself him himself his how i if in into is it its itself just let me more ' +
    'most my myself no nor not of off on once only or other our ours ourselves out over own same she should ' +
    'so some such than that the their theirs them themselves then there these they this those through to too ' +
    'under until up very was we were what when where which while who whom why will with would you your yours ' +
    'yourself yourselves us also may might must shall upon unto thee thou thy thine ye hath hast doth dost ' +
    'art wast shalt wilt unto thereof therefore wherefore whereby yea lo o oh hence thus whose whosoever ' +
    'whatsoever whoever whatever every one ones get got make made someone something anything things thing ' +
    'say said says saith verse verses bible scripture scriptures passage passages'
  ).split(/\s+/),
);

/** Whether a folded word is a stop word. */
export function isStopWord(word: string): boolean {
  return STOP_WORDS.has(word);
}

// ───────────────────────────── stemmer ─────────────────────────────

/** Irregular and archaic forms → base word (then stemmed by the rules). */
const IRREGULAR: Record<string, string> = {
  hath: 'have', hast: 'have', has: 'have', hadst: 'have', had: 'have',
  doth: 'do', doeth: 'do', dost: 'do', did: 'do', didst: 'do', does: 'do', done: 'do',
  saith: 'say', said: 'say', sayest: 'say', says: 'say',
  spake: 'speak', spoke: 'speak', spoken: 'speak',
  thee: 'you', thou: 'you', ye: 'you', thy: 'your', thine: 'your',
  shalt: 'shall', wilt: 'will', canst: 'can', couldest: 'could', wouldest: 'would',
  art: 'art', wast: 'was', wert: 'was', were: 'was',
  gave: 'give', given: 'give', givest: 'give',
  came: 'come', went: 'go', gone: 'go', goes: 'go', going: 'go', goest: 'go', goeth: 'go', doing: 'do',
  knew: 'know', known: 'know', taught: 'teach', brought: 'bring', sought: 'seek', fled: 'flee',
  slain: 'slay', slew: 'slay', sware: 'swear', sworn: 'swear',
  forgave: 'forgive', forgiven: 'forgive', forgivest: 'forgive',
  ate: 'eat', eaten: 'eat', fell: 'fall', fallen: 'fall', risen: 'rise', arose: 'arise', arisen: 'arise',
  wept: 'weep', kept: 'keep', slept: 'sleep', found: 'find', made: 'make', built: 'build', sat: 'sit',
  stood: 'stand', understood: 'understand', written: 'write', wrote: 'write', chose: 'choose', chosen: 'choose',
  sent: 'send', heard: 'hear', told: 'tell', sold: 'sell', sang: 'sing', sung: 'sing', ran: 'run',
  drank: 'drink', drunk: 'drink', began: 'begin', begun: 'begin', led: 'lead', fought: 'fight',
  took: 'take', taken: 'take', saw: 'see', seen: 'see', lost: 'lose', paid: 'pay', laid: 'lay',
  smote: 'smite', smitten: 'smite', abode: 'abide', forsook: 'forsake', forsaken: 'forsake',
  drew: 'draw', drawn: 'draw', grew: 'grow', grown: 'grow', threw: 'throw', thrown: 'throw',
  dwelt: 'dwell', felt: 'feel', met: 'meet', spent: 'spend', caught: 'catch', bought: 'buy',
  hid: 'hide', hidden: 'hide', shook: 'shake', shaken: 'shake', awoke: 'awake', begat: 'beget',
  children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth', brethren: 'brother',
  oxen: 'ox', mice: 'mouse', lives: 'life', wives: 'wife', knives: 'knife', leaves: 'leaf', loaves: 'loaf',
  thieves: 'thief', sheaves: 'sheaf', fed: 'feed', fathers: 'father', mothers: 'mother',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', greater: 'great', greatest: 'great',
  died: 'die', dying: 'die', lying: 'lie', lied: 'lie', lies: 'lie', dies: 'die', tied: 'tie',
};

/** Words the suffix rules must leave alone. */
const KEEP = new Set(
  (
    'rest test nest west chest guest quest forest honest harvest interest priest feast beast least east ' +
    'breast conquest request behest manifest modest earnest protest invest arrest wrest unrest bequest ' +
    'contest digest midst amidst against host ghost post most almost lest blest just must dust trust ' +
    'evening thing king nothing anything something everything during spring ceiling sling string bring ' +
    'cling wing sting swing offspring ring sing morning wedding pudding ' +
    'family supply apply reply multiply assembly comply butterfly ugly belly jelly rally ally lily holy ' +
    'only fly july italy early daily ' +
    'witness wilderness business harness ' +
    'is was has his this us thus jesus its yes gas less bless press dress cross loss moses ' +
    'red bed shed need seed feed deed weed reed breed creed speed bleed freed indeed exceed proceed succeed ' +
    'hundred kindred'
  ).split(/\s+/),
);

const VOWEL = /[aeiouy]/;

function undouble(w: string): string {
  const n = w.length;
  if (n >= 4 && w[n - 1] === w[n - 2] && !'lsz'.includes(w[n - 1]) && !VOWEL.test(w[n - 1])) {
    return w.slice(0, -1);
  }
  return w;
}

function ok(rest: string): boolean {
  return rest.length >= 3 && VOWEL.test(rest);
}

/**
 * Light stemmer for English Bible text. Conflates plurals, tense, -ing, -ly, -ness and the KJV
 * verb endings -eth/-est ("loveth", "lovest" → "lov"), plus a table of irregular and archaic forms
 * ("hath" → "hav", "saith" → "say", "spake" → "speak"). Deliberately conservative: it never
 * shortens a word below three letters.
 */
export function stem(word: string): string {
  const hit = stemCache.get(word);
  if (hit !== undefined) return hit;
  const s = computeStem(word);
  if (stemCache.size < 200_000) stemCache.set(word, s);
  return s;
}

function computeStem(input: string): string {
  let w = IRREGULAR[input] ?? input;
  if (w.length <= 3 || KEEP.has(w) || /\d/.test(w)) return w;
  let changed = false;

  // -ness: "forgiveness" → "forgive", "happiness" → "happy"
  if (w.endsWith('iness') && w.length > 7) {
    w = w.slice(0, -5) + 'y';
  } else if (w.endsWith('ness') && w.length - 4 >= 4) {
    w = w.slice(0, -4);
  }
  // plurals / 3rd person
  if (w.endsWith('ies') && w.length > 4) {
    w = w.length > 5 ? w.slice(0, -3) + 'y' : w.slice(0, -1);
  } else if (/(?:ch|sh|x|ss|zz)es$/.test(w)) {
    w = w.slice(0, -2);
  } else if (w.endsWith('s') && !/(?:ss|us|is|ous)$/.test(w) && w.length > 3) {
    w = w.slice(0, -1);
  }
  // KJV verb endings and -ing/-ed
  if (w.endsWith('ieth') && w.length > 6) {
    w = w.slice(0, -4) + 'y';
  } else if (w.endsWith('ied') && w.length > 4) {
    w = w.length > 5 ? w.slice(0, -3) + 'y' : w.slice(0, -1);
  } else {
    for (const suf of ['eth', 'est', 'ing', 'ed']) {
      if (w.endsWith(suf) && !KEEP.has(w)) {
        const rest = w.slice(0, -suf.length);
        if (ok(rest) && !(suf === 'ed' && rest.endsWith('e'))) {
          w = undouble(rest);
          changed = true;
        }
        break;
      }
    }
  }
  // -ly adverbs: "quickly" → "quick", "happily" → "happy"
  if (!changed && w.endsWith('ly') && !KEEP.has(w)) {
    if (w.endsWith('ily') && w.length > 6) w = w.slice(0, -3) + 'y';
    else if (ok(w.slice(0, -2))) w = w.slice(0, -2);
  }
  // final e: "love" → "lov" (so love/loved/loving/loveth agree)
  if (w.length > 3 && w.endsWith('e') && !w.endsWith('ee')) w = w.slice(0, -1);
  // y/i agreement: "happy" vs "happi-"
  return w;
}

// ───────────────────────────── edit distance ─────────────────────────────

/**
 * Optimal-string-alignment distance (Levenshtein + adjacent transposition), or `max + 1` as soon
 * as it is certain to exceed `max`.
 */
export function editDistance(a: string, b: string, max = 2): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (a === b) return 0;
  let prev2 = new Array<number>(lb + 1).fill(0);
  let prev = new Array<number>(lb + 1);
  let cur = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca === cb ? 0 : 1));
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prev2;
    prev2 = prev;
    prev = cur;
    cur = t;
  }
  return prev[lb] <= max ? prev[lb] : max + 1;
}

/** Title-case a topic name for display ("fear of the future" → "Fear of the Future"). */
export function titleCase(s: string): string {
  const small = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
  return s
    .split(' ')
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}
