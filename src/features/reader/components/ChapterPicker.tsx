import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { BOOKS, GROUPS, getBook, type Book } from '@/lib/canon';
import { useProgress } from '@/store';
import { Button, Sheet } from '@/ui';
import { ChapterGrid } from './ChapterGrid';

interface Props {
  open: boolean;
  onClose: () => void;
  book: Book;
  chapter: number;
  onPick: (book: Book, chapter: number) => void;
}

/** Book list → chapter grid. Opens on the current book's chapters. */
export function ChapterPicker({ open, onClose, book, chapter, onPick }: Props) {
  const read = useProgress((s) => s.read);
  const [view, setView] = useState<string>(book.id);
  useEffect(() => {
    if (open) setView(book.id);
  }, [open, book.id]);
  const shown = view === 'books' ? undefined : getBook(view);

  return (
    <Sheet open={open} onClose={onClose} title={shown ? shown.name : 'Choose a book'} width={560}>
      {shown ? (
        <div className="stack" style={{ gap: 'var(--s-4)' }}>
          <Button variant="ghost" size="sm" icon={<ChevronLeft />} onClick={() => setView('books')} className="reader-picker__back">
            All books
          </Button>
          <ChapterGrid
            book={shown}
            read={read}
            current={shown.id === book.id ? chapter : undefined}
            onPick={(n) => onPick(shown, n)}
          />
        </div>
      ) : (
        <div className="reader-picker__books">
          {GROUPS.map((g) => (
            <section key={g.id} aria-label={g.name}>
              <h3 className="eyebrow reader-picker__group">{g.name}</h3>
              <ul className="reader-picker__list">
                {BOOKS.filter((b) => b.group === g.id).map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      className="reader-picker__book"
                      aria-current={b.id === book.id ? 'true' : undefined}
                      onClick={() => setView(b.id)}
                    >
                      <span className="grow truncate">{b.name}</span>
                      <span className="faint tabular ui-caption">{b.chapterCount}</span>
                      <ChevronRight aria-hidden size={16} strokeWidth={1.7} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Sheet>
  );
}
