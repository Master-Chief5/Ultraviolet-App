import { memo, useMemo } from 'react';
import { Check } from 'lucide-react';
import { GROUPS } from '@/lib/canon';
import type { BookProgress } from '@/lib/stats';
import { Chip, MotionGlass, cx, fadeUp } from '@/ui';
import { BOOK_FILTERS, matchesFilter, type BookFilter } from '../lib/journey';

export interface BooksProps {
  books: readonly BookProgress[];
  filter: BookFilter;
  onFilter: (f: BookFilter) => void;
  onOpenBook: (bookId: string) => void;
}

const BookRow = memo(function BookRow({ p, onOpen }: { p: BookProgress; onOpen: (id: string) => void }) {
  const pct = Math.round(p.chapterFraction * 100);
  return (
    <li>
      <button
        type="button"
        className={cx('progress-book', p.complete && 'progress-book--done', p.chaptersRead === 0 && 'progress-book--none')}
        onClick={() => onOpen(p.book.id)}
        aria-label={`${p.book.name}: ${p.chaptersRead} of ${p.chaptersTotal} chapters read${p.complete ? ', complete' : ''}`}
      >
        <span className="progress-book__top">
          <span className="progress-book__name">{p.book.name}</span>
          {p.complete ? (
            <Check className="progress-book__check" strokeWidth={1.8} aria-hidden />
          ) : (
            <span className="progress-book__count tabular" aria-hidden>
              {p.chaptersRead}/{p.chaptersTotal}
            </span>
          )}
        </span>
        <span className="progress-book__bar" aria-hidden>
          <span style={{ transform: `scaleX(${pct / 100})` }} />
        </span>
      </button>
    </li>
  );
});

export const Books = memo(function Books({ books, filter, onFilter, onOpenBook }: BooksProps) {
  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({
        ...g,
        items: books.filter((b) => b.book.group === g.id && matchesFilter(filter, b.chaptersRead, b.chaptersTotal)),
      })).filter((g) => g.items.length > 0),
    [books, filter],
  );
  const shown = groups.reduce((n, g) => n + g.items.length, 0);
  const complete = books.filter((b) => b.complete).length;

  return (
    <MotionGlass as="section" variants={fadeUp} className="progress-card progress-books" aria-labelledby="progress-books-title">
      <header className="progress-card__header">
        <div>
          <span className="eyebrow">Sixty-six books</span>
          <h2 id="progress-books-title" className="display display--sm">
            Book by <em>book</em>
          </h2>
        </div>
        <p className="progress-card__aside tabular">{complete} complete</p>
      </header>

      <div className="progress-books__filter" role="group" aria-label="Show books">
        {BOOK_FILTERS.map((f) => (
          <Chip key={f.id} selected={filter === f.id} onClick={() => onFilter(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>

      <p className="sr-only" aria-live="polite">
        {shown} {shown === 1 ? 'book' : 'books'} shown
      </p>

      {groups.length ? (
        <div className="progress-books__groups">
          {groups.map((g) => (
            <section key={g.id} className="progress-books__group" aria-label={g.name}>
              <h3 className="progress-books__group-title">
                <span className="eyebrow eyebrow--muted">{g.name}</span>
                <span className="progress-books__testament">{g.testament === 'OT' ? 'Old Testament' : 'New Testament'}</span>
              </h3>
              <ul className="progress-books__list">
                {g.items.map((p) => (
                  <BookRow key={p.book.id} p={p} onOpen={onOpenBook} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="progress-books__empty">
          {filter === 'complete'
            ? 'No book is finished yet. The first one is closer than it looks.'
            : filter === 'progress'
              ? 'No book is part-way through right now.'
              : 'Every book has been begun.'}
        </p>
      )}
    </MotionGlass>
  );
});
