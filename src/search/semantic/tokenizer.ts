/**
 * WordPiece tokenizer for BERT-uncased vocabularies, written to reproduce Hugging Face `tokenizers`
 * id-for-id without any runtime dependency (works in the main thread, in workers and in node):
 *
 *   added special tokens → BertNormalizer → BertPreTokenizer → WordPiece
 *
 *   BertNormalizer    clean_text (drop NUL, U+FFFD and control/format/private-use characters, turn
 *                     every whitespace character into a space), handle_chinese_chars (CJK ideographs
 *                     become their own words), strip_accents (NFD, drop nonspacing marks), lowercase
 *   BertPreTokenizer  split on whitespace; every punctuation character (ASCII punctuation or Unicode
 *                     category P*) is a word of its own
 *   WordPiece         greedy longest-match-first with a "##" continuation prefix; a word that is
 *                     longer than `maxInputCharsPerWord` or that cannot be covered becomes [UNK]
 *
 * Like model2vec, `encode` adds no [CLS]/[SEP] and drops [UNK] ids.
 */

export interface WordPieceOptions {
  /** Lower-case the text (default true). */
  lowercase?: boolean;
  /** NFD-decompose and drop nonspacing marks (default: same as `lowercase`, as in Hugging Face). */
  stripAccents?: boolean;
  /** Remove control characters and normalise whitespace (default true). */
  cleanText?: boolean;
  /** Put spaces around CJK ideographs (default true). */
  handleChineseChars?: boolean;
  /** Default "[UNK]". */
  unkToken?: string;
  /** Default "##". */
  continuingPrefix?: string;
  /** Default 100. */
  maxInputCharsPerWord?: number;
  /**
   * Tokens matched literally in the raw text before normalisation (Hugging Face "added tokens").
   * Default: whichever of [PAD] [UNK] [CLS] [SEP] [MASK] the vocabulary contains.
   */
  specialTokens?: string[];
  /** Keep [UNK] ids in the output instead of dropping them (default false, like model2vec). */
  keepUnknown?: boolean;
}

const REMOVE = 1;
const SPACE = 2;
const PUNCT = 4;
const MARK = 8;
const CJK = 16;

const RE_CONTROL = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/u;
const RE_PUNCT = /\p{P}/u;
const RE_MARK = /\p{Mn}/u;
const DEFAULT_SPECIAL = ['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]'];

/** Unicode White_Space, which is what Rust's `char::is_whitespace` tests. */
function isUnicodeSpace(cp: number): boolean {
  return (
    cp === 0x20 ||
    (cp >= 0x09 && cp <= 0x0d) ||
    cp === 0x85 ||
    cp === 0xa0 ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0x202f ||
    cp === 0x205f ||
    cp === 0x3000
  );
}

function isAsciiPunct(cp: number): boolean {
  return (
    (cp >= 33 && cp <= 47) ||
    (cp >= 58 && cp <= 64) ||
    (cp >= 91 && cp <= 96) ||
    (cp >= 123 && cp <= 126)
  );
}

/** The ranges BERT treats as "Chinese characters". */
function isCjk(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x20000 && cp <= 0x2a6df) ||
    (cp >= 0x2a700 && cp <= 0x2b73f) ||
    (cp >= 0x2b740 && cp <= 0x2b81f) ||
    (cp >= 0x2b920 && cp <= 0x2ceaf) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x2f800 && cp <= 0x2fa1f)
  );
}

function classify(cp: number): number {
  const ch = String.fromCodePoint(cp);
  let flags = 0;
  const tabLike = cp === 0x09 || cp === 0x0a || cp === 0x0d;
  if (cp === 0 || cp === 0xfffd || (!tabLike && RE_CONTROL.test(ch))) flags |= REMOVE;
  if (isUnicodeSpace(cp)) flags |= SPACE;
  if (isAsciiPunct(cp) || RE_PUNCT.test(ch)) flags |= PUNCT;
  if (RE_MARK.test(ch)) flags |= MARK;
  if (isCjk(cp)) flags |= CJK;
  return flags;
}

/** Character classes of the Basic Multilingual Plane, built on first non-ASCII input. */
let bmpClasses: Uint8Array | undefined;

function classOf(cp: number): number {
  if (cp > 0xffff) return classify(cp);
  if (!bmpClasses) {
    const table = new Uint8Array(0x10000);
    for (let i = 0; i < 0x10000; i++) table[i] = classify(i);
    bmpClasses = table;
  }
  return bmpClasses[cp];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class WordPieceTokenizer {
  readonly vocabSize: number;
  /** Id of the unknown token, or -1 when the vocabulary has none. */
  readonly unkId: number;

  private readonly ids: Map<string, number>;
  private readonly lowercase: boolean;
  private readonly stripAccents: boolean;
  private readonly cleanText: boolean;
  private readonly handleChineseChars: boolean;
  private readonly prefix: string;
  private readonly maxChars: number;
  private readonly keepUnknown: boolean;
  private readonly specialRe: RegExp | null;

  constructor(vocab: string[], opts: WordPieceOptions = {}) {
    this.vocabSize = vocab.length;
    this.ids = new Map();
    for (let i = 0; i < vocab.length; i++) this.ids.set(vocab[i], i);
    this.lowercase = opts.lowercase ?? true;
    this.stripAccents = opts.stripAccents ?? this.lowercase;
    this.cleanText = opts.cleanText ?? true;
    this.handleChineseChars = opts.handleChineseChars ?? true;
    this.prefix = opts.continuingPrefix ?? '##';
    this.maxChars = opts.maxInputCharsPerWord ?? 100;
    this.keepUnknown = opts.keepUnknown ?? false;
    this.unkId = this.ids.get(opts.unkToken ?? '[UNK]') ?? -1;
    const special = (opts.specialTokens ?? DEFAULT_SPECIAL)
      .filter((t) => t.length > 0 && this.ids.has(t))
      .sort((a, b) => b.length - a.length);
    this.specialRe = special.length ? new RegExp(special.map(escapeRegExp).join('|'), 'g') : null;
  }

  /** Whether the vocabulary holds this exact (already normalised) token as a whole word. */
  has(token: string): boolean {
    return this.ids.has(token);
  }

  /** Token ids of a text: no special tokens added, unknown words dropped. */
  encode(text: string): number[] {
    const out: number[] = [];
    const re = this.specialRe;
    let from = 0;
    if (re !== null) {
      re.lastIndex = 0;
      for (let m = re.exec(text); m !== null; m = re.exec(text)) {
        if (m.index > from) this.encodeSegment(text.slice(from, m.index), out);
        this.push(this.ids.get(m[0]) as number, out);
        from = m.index + m[0].length;
      }
    }
    if (from === 0) this.encodeSegment(text, out);
    else if (from < text.length) this.encodeSegment(text.slice(from), out);
    return out;
  }

  /**
   * The normalised words a text is split into before WordPiece (special tokens are not treated
   * specially here). Mostly useful for debugging and highlighting.
   */
  words(text: string): string[] {
    const out: string[] = [];
    this.split(text, (word) => out.push(word));
    return out;
  }

  private push(id: number, out: number[]): void {
    if (id !== this.unkId || (this.keepUnknown && id >= 0)) out.push(id);
  }

  private encodeSegment(segment: string, out: number[]): void {
    this.split(segment, (word, chars) => this.wordPiece(word, chars, out));
  }

  /** Normalise + pre-tokenise, calling `emit(word, lengthInCodePoints)` for every word. */
  private split(text: string, emit: (word: string, chars: number) => void): void {
    const n = text.length;
    let ascii = true;
    for (let i = 0; i < n; i++) {
      if (text.charCodeAt(i) > 127) {
        ascii = false;
        break;
      }
    }
    if (ascii) this.splitAscii(text, emit);
    else this.splitUnicode(text, emit);
  }

  private splitAscii(text: string, emit: (word: string, chars: number) => void): void {
    const lower = this.lowercase;
    const clean = this.cleanText;
    const n = text.length;
    let start = -1; // start of the current run of word characters
    let dirty = false; // the run needs rebuilding (upper case or a removed character inside)
    const flush = (end: number): void => {
      if (start < 0) return;
      let word = text.slice(start, end);
      if (dirty) {
        let w = '';
        for (let j = start; j < end; j++) {
          const c = text.charCodeAt(j);
          if (clean && (c < 32 || c === 127)) continue;
          w += String.fromCharCode(lower && c >= 65 && c <= 90 ? c + 32 : c);
        }
        word = w;
      }
      if (word.length) emit(word, word.length);
      start = -1;
      dirty = false;
    };
    for (let i = 0; i < n; i++) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        flush(i);
      } else if (c < 32 || c === 127) {
        // other C0 controls and DEL: removed by clean_text; VT and FF are whitespace otherwise
        if (clean) {
          if (start >= 0) dirty = true;
        } else if (c === 11 || c === 12) {
          flush(i);
        } else if (start < 0) {
          start = i;
        }
      } else if (isAsciiPunct(c)) {
        flush(i);
        emit(text[i], 1);
      } else {
        if (start < 0) start = i;
        if (lower && c >= 65 && c <= 90) dirty = true;
      }
    }
    flush(n);
  }

  private splitUnicode(text: string, emit: (word: string, chars: number) => void): void {
    // 1. clean_text + handle_chinese_chars
    let cleaned = '';
    for (const ch of text) {
      const cp = ch.codePointAt(0) as number;
      if (cp >= 0xd800 && cp <= 0xdfff) continue; // lone surrogate: not a Unicode scalar value
      if (cp < 128) {
        if (this.cleanText) {
          if (cp === 9 || cp === 10 || cp === 13) cleaned += ' ';
          else if (cp >= 32 && cp !== 127) cleaned += ch;
        } else {
          cleaned += ch;
        }
        continue;
      }
      const cls = classOf(cp);
      if (this.cleanText) {
        if (cls & REMOVE) continue;
        if (cls & SPACE) {
          cleaned += ' ';
          continue;
        }
      }
      cleaned += this.handleChineseChars && cls & CJK ? ` ${ch} ` : ch;
    }
    // 2. strip_accents: canonical decomposition, nonspacing marks are dropped in the loop below
    const strip = this.stripAccents;
    if (strip) cleaned = cleaned.normalize('NFD');
    // 3. lowercase, then split on whitespace and around punctuation
    const lower = this.lowercase;
    let word = '';
    let chars = 0;
    for (const ch0 of cleaned) {
      const cp0 = ch0.codePointAt(0) as number;
      if (strip && cp0 > 127 && classOf(cp0) & MARK) continue;
      // per code point on purpose: no context-sensitive final sigma, exactly like the reference
      const ch = lower && (cp0 > 127 || (cp0 >= 65 && cp0 <= 90)) ? ch0.toLowerCase() : ch0;
      for (const c of ch) {
        const cp = c.codePointAt(0) as number;
        const cls =
          cp < 128 ? (isAsciiPunct(cp) ? PUNCT : isUnicodeSpace(cp) ? SPACE : 0) : classOf(cp);
        if (cls & SPACE) {
          if (chars) emit(word, chars);
          word = '';
          chars = 0;
        } else if (cls & PUNCT) {
          if (chars) emit(word, chars);
          emit(c, 1);
          word = '';
          chars = 0;
        } else {
          word += c;
          chars++;
        }
      }
    }
    if (chars) emit(word, chars);
  }

  private wordPiece(word: string, chars: number, out: number[]): void {
    if (chars > this.maxChars) {
      this.push(this.unkId, out);
      return;
    }
    const whole = this.ids.get(word);
    if (whole !== undefined) {
      this.push(whole, out);
      return;
    }
    const n = word.length;
    const first = out.length;
    let start = 0;
    while (start < n) {
      let end = n;
      let id: number | undefined;
      while (start < end) {
        const piece = start > 0 ? this.prefix + word.slice(start, end) : word.slice(start, end);
        id = this.ids.get(piece);
        if (id !== undefined) break;
        // step back one code point
        const lo = word.charCodeAt(end - 1);
        end -= lo >= 0xdc00 && lo <= 0xdfff && end - 2 >= start ? 2 : 1;
      }
      if (id === undefined) {
        out.length = first;
        this.push(this.unkId, out);
        return;
      }
      out.push(id);
      start = end;
    }
  }
}
