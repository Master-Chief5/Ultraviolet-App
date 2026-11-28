import { memo } from 'react';
import type { Book } from '@/lib/canon';
import { cx } from '@/ui';

export interface ChapterGridProps {
  book: Book;
  /** Read flag per chapter (index 0 = chapter 1) */
  readFlags: readonly boolean[];
  /** The chapter currently open, if any */
  current?: number;
  onPick: (chapter: number) => void;
}

/** A grid of chapter numbers; read chapters carry a warm fill, the open one a gold ring. */
export const ChapterGrid = memo(function ChapterGrid({ book, readFlags, current, onPick }: ChapterGridProps) {
  return (
    <ol className="reader-chgrid" aria-label={`Chapters of ${book.name}`}>
      {book.verses.map((_, i) => {
        const n = i + 1;
        const read = Boolean(readFlags[i]);
        const here = current === n;
        return (
          <li key={n}>
            <button
              type="button"
              className={cx('reader-chcell', read && 'reader-chcell--read', here && 'reader-chcell--current')}
              aria-current={here ? 'true' : undefined}
              aria-label={`Chapter ${n}${read ? ', read' : ''}${here ? ', open now' : ''}`}
              onClick={() => onPick(n)}
            >
              {n}
            </button>
          </li>
        );
      })}
    </ol>
  );
});
