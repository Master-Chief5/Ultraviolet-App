import { memo } from 'react';
import { Check } from 'lucide-react';
import { chapterKey, type Book } from '@/lib/canon';
import { cx } from '@/ui';

interface Props {
  book: Book;
  read: Record<string, unknown>;
  current?: number;
  onPick: (chapter: number) => void;
}

/** A grid of chapter numbers; read chapters carry a quiet gold mark. Plain buttons (Psalms has 150). */
export const ChapterGrid = memo(function ChapterGrid({ book, read, current, onPick }: Props) {
  const nums = Array.from({ length: book.chapterCount }, (_, i) => i + 1);
  return (
    <ol className="reader-chgrid" aria-label={`${book.name} chapters`}>
      {nums.map((n) => {
        const done = Object.prototype.hasOwnProperty.call(read, chapterKey(book.id, n));
        const here = n === current;
        return (
          <li key={n}>
            <button
              type="button"
              className={cx('reader-chgrid__btn', done && 'is-read', here && 'is-current')}
              aria-current={here ? 'page' : undefined}
              aria-label={`Chapter ${n}${done ? ', read' : ''}${here ? ', current' : ''}`}
              onClick={() => onPick(n)}
            >
              <span className="tabular">{n}</span>
              {done && <Check className="reader-chgrid__tick" aria-hidden strokeWidth={2.2} />}
            </button>
          </li>
        );
      })}
    </ol>
  );
});
