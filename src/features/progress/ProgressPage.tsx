import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { activityByDay, pace, streaks, summarize } from '@/lib/stats';
import { useTodayKey } from '@/hooks/useToday';
import { useProgress } from '@/store';
import { Page } from '@/ui';
import { computeMarks } from './lib/milestones';
import { isBookFilter, type BookFilter } from './lib/journey';
import { BookSheet, validBookId } from './parts/BookSheet';
import { Books } from './parts/Books';
import { Hero } from './parts/Hero';
import { Marks } from './parts/Marks';
import { Mosaic } from './parts/Mosaic';
import { Recent } from './parts/Recent';
import { Rhythm } from './parts/Rhythm';
import { YearInLight } from './parts/YearInLight';
import './progress.css';

/**
 * Journey — how much of the Bible has been read, and the rhythm of reading.
 * URL: ?book=GEN[&ch=12] opens a book's sheet; ?filter=progress filters the book list.
 */
export default function ProgressPage() {
  const read = useProgress((s) => s.read);
  const log = useProgress((s) => s.log);
  const today = useTodayKey();

  const summary = useMemo(() => summarize(read), [read]);
  const streak = useMemo(() => streaks(log, today), [log, today]);
  const days = useMemo(() => activityByDay(log), [log]);
  const paceInfo = useMemo(() => pace(log, summary.chaptersRead, today), [log, summary.chaptersRead, today]);
  const marks = useMemo(() => computeMarks(summary, streak), [summary, streak]);

  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const rawBook = params.get('book');
  const bookId = validBookId(rawBook);
  const chParam = Number(params.get('ch'));
  const rawFilter = params.get('filter');
  const filter: BookFilter = isBookFilter(rawFilter) ? rawFilter : 'all';

  // Quietly drop parameters that do not name anything.
  useEffect(() => {
    if ((rawBook && !bookId) || (rawFilter && !isBookFilter(rawFilter))) {
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          if (rawBook && !bookId) {
            next.delete('book');
            next.delete('ch');
          }
          if (rawFilter && !isBookFilter(rawFilter)) next.delete('filter');
          return next;
        },
        { replace: true },
      );
    }
  }, [rawBook, bookId, rawFilter, setParams]);

  const openBook = useCallback(
    (id: string, chapter?: number) => {
      const next = new URLSearchParams(params);
      next.set('book', id);
      if (chapter) next.set('ch', String(chapter));
      else next.delete('ch');
      navigate({ search: `?${next.toString()}` }, { state: { progressSheet: true } });
    },
    [params, navigate],
  );

  const closeBook = useCallback(() => {
    if ((location.state as { progressSheet?: boolean } | null)?.progressSheet) {
      navigate(-1);
      return;
    }
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('book');
        next.delete('ch');
        return next;
      },
      { replace: true },
    );
  }, [location.state, navigate, setParams]);

  const setFilter = useCallback(
    (f: BookFilter) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          if (f === 'all') next.delete('filter');
          else next.set('filter', f);
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
    [setParams],
  );

  const sheetBook = bookId ? summary.books.find((b) => b.book.id === bookId) : undefined;
  const focusChapter = sheetBook && Number.isInteger(chParam) && chParam >= 1 && chParam <= sheetBook.chaptersTotal ? chParam : undefined;

  return (
    <Page
      width="wide"
      eyebrow="Journey"
      title={
        <>
          How far you have <em>come</em>
        </>
      }
      docTitle="Journey"
      className="progress-page"
    >
      <div className="progress-layout">
        <div className="progress-layout__hero">
          <Hero summary={summary} />
        </div>
        <div className="progress-layout__rhythm">
          <Rhythm summary={summary} streak={streak} pace={paceInfo} />
        </div>
        <div className="progress-layout__full">
          <Mosaic summary={summary} onOpenBook={openBook} />
        </div>
        <div className="progress-layout__full">
          <YearInLight log={log} counts={days} today={today} />
        </div>
        <div className="progress-layout__marks">
          <Marks marks={marks} />
        </div>
        <div className="progress-layout__recent">
          <Recent log={log} today={today} />
        </div>
        <div className="progress-layout__full">
          <Books books={summary.books} filter={filter} onFilter={setFilter} onOpenBook={openBook} />
        </div>
      </div>

      <BookSheet progress={sheetBook} focusChapter={focusChapter} onClose={closeBook} />
    </Page>
  );
}
