import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, CheckCheck, Eraser } from 'lucide-react';
import { to } from '@/app/routes';
import { chapterKey, getBook } from '@/lib/canon';
import { formatPercent, type BookProgress } from '@/lib/stats';
import { haptic } from '@/lib/platform';
import { useProgress } from '@/store';
import { Button, ProgressBar, Segmented, Sheet, cx, toast } from '@/ui';
import { nextUnreadChapter } from '../lib/journey';

type Mode = 'mark' | 'open';

export interface BookSheetProps {
  /** The open book's progress, or undefined when closed */
  progress: BookProgress | undefined;
  /** Chapter the sheet was opened from (from the mosaic), highlighted briefly */
  focusChapter?: number;
  onClose: () => void;
}

/**
 * A book's chapters. Tap to tick off reading done outside the app (no streak credit),
 * or switch to "Open" to go to a chapter in the reader — the two never share a gesture.
 */
export function BookSheet({ progress, focusChapter, onClose }: BookSheetProps) {
  const navigate = useNavigate();
  const markMany = useProgress((s) => s.markMany);
  const unmark = useProgress((s) => s.unmark);
  const [mode, setMode] = useState<Mode>('mark');
  const [confirmClear, setConfirmClear] = useState(false);
  const open = Boolean(progress);
  const bookId = progress?.book.id;

  useEffect(() => {
    setConfirmClear(false);
    setMode('mark');
  }, [bookId]);

  const book = progress?.book;
  const keys = book ? book.verses.map((_, i) => chapterKey(book.id, i + 1)) : [];

  const toggle = (chapter: number) => {
    if (!progress || !book) return;
    const key = chapterKey(book.id, chapter);
    if (progress.chapters[chapter - 1]) unmark([key]);
    else markMany([key]);
    haptic(8);
  };

  const openChapter = (chapter: number) => {
    if (!book) return;
    // Leave the sheet in history so Back returns to it.
    navigate(to.read(book.id, chapter));
  };

  const markAll = () => {
    if (!progress || !book) return;
    const missing = keys.filter((_, i) => !progress.chapters[i]);
    if (!missing.length) return;
    markMany(missing);
    haptic(12);
    toast(`${book.name} marked as read`, { action: { label: 'Undo', onClick: () => unmark(missing) } });
  };

  const clearAll = () => {
    if (!progress || !book) return;
    const had = keys.filter((_, i) => progress.chapters[i]);
    unmark(had);
    setConfirmClear(false);
    haptic(12);
    toast(`${book.name} cleared`, { action: { label: 'Undo', onClick: () => markMany(had) } });
  };

  return (
    <Sheet open={open} onClose={onClose} title={book?.name} className="progress-sheet" width={600}>
      {progress && book && (
        <div className="progress-sheet__body">
          <div className="progress-sheet__summary">
            <p className="progress-sheet__stat tabular" aria-live="polite">
              <strong>{progress.chaptersRead}</strong> of {progress.chaptersTotal} chapters read
              <span className="faint"> · {formatPercent(progress.fraction)} of the book</span>
            </p>
            <ProgressBar value={progress.chapterFraction} label={`${book.name} progress`} />
          </div>

          <div className="progress-sheet__mode">
            <span className="ui-caption" id="progress-sheet-mode">
              Tap a chapter to
            </span>
            <Segmented
              label="Tap a chapter to"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'mark', label: 'Tick off' },
                { value: 'open', label: 'Open' },
              ]}
            />
          </div>

          <ul className={cx('progress-chapters', mode === 'open' && 'progress-chapters--open')} data-testid="progress-chapters">
            {progress.chapters.map((done, i) => {
              const n = i + 1;
              return (
                <li key={n}>
                  <button
                    type="button"
                    className={cx('progress-chapter', done && 'progress-chapter--read', focusChapter === n && 'progress-chapter--focus')}
                    aria-pressed={mode === 'mark' ? done : undefined}
                    aria-label={mode === 'mark' ? `Chapter ${n}${done ? ', read' : ''}` : `Open chapter ${n} in the reader${done ? ' (read)' : ''}`}
                    onClick={() => (mode === 'mark' ? toggle(n) : openChapter(n))}
                    data-autofocus={focusChapter === n ? true : undefined}
                  >
                    {n}
                  </button>
                </li>
              );
            })}
          </ul>

          <p className="progress-sheet__note">
            Ticking chapters here records reading you did elsewhere. It does not count toward your streak.
          </p>

          <div className="progress-sheet__actions">
            <Button
              variant="primary"
              icon={<BookOpen strokeWidth={1.7} />}
              onClick={() => openChapter(nextUnreadChapter(progress.chapters))}
            >
              {progress.complete ? 'Open in reader' : `Read chapter ${nextUnreadChapter(progress.chapters)}`}
            </Button>
            {!progress.complete && (
              <Button variant="outline" icon={<CheckCheck strokeWidth={1.7} />} onClick={markAll}>
                Mark whole book as read
              </Button>
            )}
            {progress.chaptersRead > 0 && !confirmClear && (
              <Button variant="ghost" icon={<Eraser strokeWidth={1.7} />} onClick={() => setConfirmClear(true)}>
                Clear this book
              </Button>
            )}
          </div>

          {confirmClear && (
            <div className="progress-sheet__confirm" role="alertdialog" aria-labelledby="progress-clear-q">
              <p id="progress-clear-q">
                Clear all {progress.chaptersRead} read {progress.chaptersRead === 1 ? 'chapter' : 'chapters'} of {book.name}?
              </p>
              <div className="row">
                <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
                  Keep them
                </Button>
                <Button variant="danger" size="sm" onClick={clearAll} data-autofocus>
                  Clear
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Resolve a ?book= param into a known book id (or undefined). */
export function validBookId(id: string | null): string | undefined {
  return id ? getBook(id)?.id : undefined;
}
