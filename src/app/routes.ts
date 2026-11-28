/** Every route in the app, with typed builders. Navigate with these — never hand-write paths. */
import type { BookId } from '@/lib/canon';

export const ROUTES = {
  today: '/',
  welcome: '/welcome',
  bible: '/bible',
  read: '/read/:bookId/:chapter',
  search: '/search',
  journal: '/journal',
  journalNew: '/journal/new',
  journalEntry: '/journal/:id',
  progress: '/progress',
  saved: '/saved',
  settings: '/settings',
  /** Sign-in page opened in the system browser by the Android app */
  authApp: '/auth/app',
} as const;

export interface ReadOptions {
  /** Scroll to and highlight this verse */
  verse?: number;
  /** Highlight through this verse */
  endVerse?: number;
  /** Open as today's daily reading (shows the "complete today's reading" flow at the end) */
  daily?: boolean;
}

export interface ComposeOptions {
  bookId?: BookId;
  chapter?: number;
  verse?: number;
  endVerse?: number;
  /** Written as part of today's daily reading */
  daily?: boolean;
  /** 'prayer' | 'note' | 'reflection' (default) */
  kind?: 'reflection' | 'prayer' | 'note';
  /** Start listening for voice dictation immediately */
  voice?: boolean;
  /** Edit an existing entry (id) instead of creating a new one */
  edit?: string;
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === false || v === '') continue;
    sp.set(k, v === true ? '1' : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const to = {
  today: () => ROUTES.today,
  welcome: () => ROUTES.welcome,
  /** Book browser; optionally opened on a book's chapter list */
  bible: (bookId?: BookId) => `${ROUTES.bible}${qs({ book: bookId })}`,
  /** The reader: /read/JHN/3?v=16&daily=1 */
  read: (bookId: BookId, chapter: number, o: ReadOptions = {}) =>
    `/read/${bookId}/${chapter}${qs({ v: o.verse, ev: o.endVerse, daily: o.daily })}`,
  /** Search, optionally with a query: /search?q=anxiety */
  search: (query?: string) => `${ROUTES.search}${qs({ q: query })}`,
  journal: () => ROUTES.journal,
  /** New reflection: /journal/new?book=JHN&chapter=3&v=16&daily=1 */
  compose: (o: ComposeOptions = {}) =>
    `${ROUTES.journalNew}${qs({
      book: o.bookId,
      chapter: o.chapter,
      v: o.verse,
      ev: o.endVerse,
      daily: o.daily,
      kind: o.kind && o.kind !== 'reflection' ? o.kind : undefined,
      voice: o.voice,
      edit: o.edit,
    })}`,
  journalEntry: (id: string) => `/journal/${id}`,
  progress: () => ROUTES.progress,
  saved: () => ROUTES.saved,
  settings: (section?: string) => `${ROUTES.settings}${section ? `#${section}` : ''}`,
};

/** Parse the reader's query string. */
export function readParams(sp: URLSearchParams): Required<Pick<ReadOptions, 'daily'>> & Omit<ReadOptions, 'daily'> {
  const num = (k: string) => {
    const n = Number(sp.get(k));
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  return { verse: num('v'), endVerse: num('ev'), daily: sp.get('daily') === '1' };
}

/** Parse the composer's query string. */
export function composeParams(sp: URLSearchParams): ComposeOptions {
  const num = (k: string) => {
    const n = Number(sp.get(k));
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  const kind = sp.get('kind');
  return {
    bookId: sp.get('book') ?? undefined,
    chapter: num('chapter'),
    verse: num('v'),
    endVerse: num('ev'),
    daily: sp.get('daily') === '1',
    kind: kind === 'prayer' || kind === 'note' ? kind : 'reflection',
    voice: sp.get('voice') === '1',
    edit: sp.get('edit') ?? undefined,
  };
}
