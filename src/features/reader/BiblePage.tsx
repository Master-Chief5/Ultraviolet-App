import { memo, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Bookmark, Check, Library, Search } from 'lucide-react';
import { to } from '@/app/routes';
import { BOOKS, GROUPS, formatChapter, getBook, type Book } from '@/lib/canon';
import { bookProgress, formatPercent } from '@/lib/stats';
import { useProgress, useSaved } from '@/store';
import { Page, PageSection, ProgressBar, Segmented, Sheet, cx } from '@/ui';
import { ChapterGrid } from './components/ChapterGrid';
import { jumpSuggestions, type JumpSuggestion } from './lib/jump';
import { continueFrom } from './lib/reading';
import './reader.css';
import './bible.css';

type Filter = 'all' | 'OT' | 'NT';
/** Tiles that take part in the entrance stagger (roughly the first screenful). */
const STAGGER_LIMIT = 12;

export default function BiblePage() {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const read = useProgress((s) => s.read);
  const log = useProgress((s) => s.log);
  const savedCount = useSaved((s) => s.verses.length);
  const [filter, setFilter] = useState<Filter>('all');
  const openedHere = useRef(false);

  const openBook = sp.get('book') ? getBook(sp.get('book') ?? '') : undefined;
  const cont = useMemo(() => continueFrom(log), [log]);
  const progress = useMemo(() => new Map(BOOKS.map((b) => [b.id, bookProgress(b, read)])), [read]);

  const showBook = (id: string) => {
    openedHere.current = true;
    setSp({ book: id });
  };
  const closeBook = () => {
    if (openedHere.current) {
      openedHere.current = false;
      navigate(-1);
    } else setSp({}, { replace: true });
  };

  const groups = GROUPS.filter((g) => filter === 'all' || g.testament === filter);
  let tileIndex = 0;

  return (
    <Page eyebrow="The Bible" title={<>Sixty-six books, <em>one story</em></>} width="wide" docTitle="Bible">
      <PageSection className="reader-bible-top">
        <JumpField
          onPassage={(s) => navigate(to.read(s.bookId, s.chapter, { verse: s.verse, endVerse: s.endVerse }))}
          onBook={(b) => showBook(b.id)}
        />
        <div className="reader-bible-top__cards">
          {cont && (
            <button
              type="button"
              className="glass glass--accent glass--interactive glass--sheen reader-bible-card"
              onClick={() => navigate(to.read(cont.book.id, cont.chapter))}
            >
              <BookOpen aria-hidden className="reader-bible-card__icon" strokeWidth={1.6} />
              <span className="grow">
                <span className="eyebrow">Continue reading</span>
                <span className="reader-bible-card__title">{formatChapter(cont.book.id, cont.chapter)}</span>
              </span>
              <ArrowRight aria-hidden size={18} strokeWidth={1.7} />
            </button>
          )}
          <button type="button" className="glass glass--interactive reader-bible-card" onClick={() => navigate(to.saved())}>
            <Bookmark aria-hidden className="reader-bible-card__icon" strokeWidth={1.6} />
            <span className="grow">
              <span className="eyebrow eyebrow--muted">Treasury</span>
              <span className="reader-bible-card__title">
                {savedCount ? `${savedCount} treasured ${savedCount === 1 ? 'verse' : 'verses'}` : 'Treasured verses'}
              </span>
            </span>
            <ArrowRight aria-hidden size={18} strokeWidth={1.7} />
          </button>
        </div>
      </PageSection>

      <PageSection className="reader-bible-filter">
        <Segmented
          block
          label="Testament"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'OT', label: 'Old' },
            { value: 'NT', label: 'New' },
          ]}
        />
      </PageSection>

      <PageSection className="reader-bible-groups" aria-label="Books">
        {groups.map((g) => (
          <section key={g.id} className="reader-bible-group" aria-labelledby={`reader-bg-${g.id}`}>
            <header className="reader-bible-group__head">
              <h2 id={`reader-bg-${g.id}`} className="display display--sm">
                {g.name}
              </h2>
              <p className="ui-caption muted">{g.blurb}</p>
            </header>
            <ul className="reader-bible-grid">
              {BOOKS.filter((b) => b.group === g.id).map((b) => {
                const i = tileIndex++;
                const p = progress.get(b.id);
                return (
                  <BookTile
                    key={b.id}
                    book={b}
                    fraction={p?.chapterFraction ?? 0}
                    complete={!!p?.complete}
                    index={i < STAGGER_LIMIT ? i : -1}
                    onOpen={showBook}
                  />
                );
              })}
            </ul>
          </section>
        ))}
      </PageSection>

      <Sheet open={!!openBook} onClose={closeBook} title={openBook?.name} width={600}>
        {openBook && (
          <BookDetail
            book={openBook}
            read={read}
            onPick={(n) => navigate(to.read(openBook.id, n), { replace: openedHere.current })}
          />
        )}
      </Sheet>
    </Page>
  );
}

const BookTile = memo(function BookTile({
  book,
  fraction,
  complete,
  index,
  onOpen,
}: {
  book: Book;
  fraction: number;
  complete: boolean;
  index: number;
  onOpen: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={cx('glass glass--interactive reader-bible-tile', index >= 0 && 'reader-bible-tile--enter', complete && 'is-complete')}
        style={index >= 0 ? ({ '--i': index } as CSSProperties) : undefined}
        onClick={() => onOpen(book.id)}
        aria-label={`${book.name}, ${book.chapterCount} ${book.chapterCount === 1 ? 'chapter' : 'chapters'}, ${complete ? 'complete' : `${Math.round(fraction * 100)}% read`}`}
      >
        <span className="reader-bible-tile__name">{book.name}</span>
        <span className="reader-bible-tile__meta">
          <span className="tabular">
            {book.chapterCount} {book.chapterCount === 1 ? 'chapter' : 'chapters'}
          </span>
          {complete && (
            <span className="reader-bible-tile__done">
              <Check size={12} strokeWidth={2.4} aria-hidden />
            </span>
          )}
        </span>
        <ProgressBar value={fraction} className="reader-bible-tile__bar" />
      </button>
    </li>
  );
});

function BookDetail({ book, read, onPick }: { book: Book; read: Record<string, unknown>; onPick: (n: number) => void }) {
  const p = useMemo(() => bookProgress(book, read), [book, read]);
  const group = GROUPS.find((g) => g.id === book.group);
  return (
    <div className="stack reader-bible-detail">
      <p className="eyebrow">
        {book.testament === 'OT' ? 'Old Testament' : 'New Testament'} · {group?.name}
      </p>
      <dl className="reader-bible-detail__facts">
        <div>
          <dt className="ui-caption muted">Chapters</dt>
          <dd className="tabular">{book.chapterCount}</dd>
        </div>
        <div>
          <dt className="ui-caption muted">Verses</dt>
          <dd className="tabular">{book.verseCount.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="ui-caption muted">Read</dt>
          <dd className="tabular">{p.chaptersRead ? formatPercent(p.fraction) : '—'}</dd>
        </div>
      </dl>
      <ChapterGrid book={book} read={read} onPick={onPick} />
    </div>
  );
}

function JumpField({ onPassage, onBook }: { onPassage: (s: Extract<JumpSuggestion, { kind: 'passage' }>) => void; onBook: (b: Book) => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const listId = useId();
  const items = useMemo(() => jumpSuggestions(q), [q]);
  const open = focused && items.length > 0;

  const choose = (s: JumpSuggestion) => {
    if (s.kind === 'passage') onPassage(s);
    else onBook(s.book);
    setQ('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      const s = items[active] ?? items[0];
      if (s) {
        e.preventDefault();
        choose(s);
      }
    } else if (e.key === 'Escape') {
      setQ('');
    }
  };

  return (
    <div className="reader-bible-jump">
      <label className="sr-only" htmlFor={`${listId}-input`}>
        Jump to a book or passage
      </label>
      <div className="glass reader-bible-jump__field">
        <Search aria-hidden size={18} strokeWidth={1.7} className="reader-bible-jump__icon" />
        <input
          id={`${listId}-input`}
          className="reader-bible-jump__input"
          type="text"
          inputMode="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Jump to… John 3:16, Psalm 23, Romans"
          value={q}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? `${listId}-${items[active].id}` : undefined}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 150)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="sr-only" aria-live="polite">
        {q.trim() ? `${items.length} ${items.length === 1 ? 'suggestion' : 'suggestions'}` : ''}
      </div>
      {open && (
        <ul id={listId} role="listbox" className="glass glass--strong reader-bible-jump__list" aria-label="Suggestions">
          {items.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${s.id}`}
              role="option"
              aria-selected={i === active}
              className={cx('reader-bible-jump__opt', i === active && 'is-active')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(s)}
              onMouseEnter={() => setActive(i)}
            >
              {s.kind === 'passage' ? <BookOpen aria-hidden size={16} strokeWidth={1.7} /> : <Library aria-hidden size={16} strokeWidth={1.7} />}
              <span className="grow">{s.label}</span>
              <span className="ui-caption faint">{s.kind === 'passage' ? 'Open' : `${s.book.chapterCount} ch.`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
