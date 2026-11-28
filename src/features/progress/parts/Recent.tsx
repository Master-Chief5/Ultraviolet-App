import { memo, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight, Sun } from 'lucide-react';
import { to } from '@/app/routes';
import { formatChapter, parseChapterKey } from '@/lib/canon';
import { formatRelativeDay, type DayKey } from '@/lib/dates';
import type { ReadEvent } from '@/store';
import { MotionGlass, fadeUp } from '@/ui';

export const Recent = memo(function Recent({ log, today }: { log: readonly ReadEvent[]; today: DayKey }) {
  const items = useMemo(() => {
    const out: Array<ReadEvent & { bookId: string; chapter: number }> = [];
    for (let i = log.length - 1; i >= 0 && out.length < 10; i--) {
      const e = log[i];
      if (e.source === 'manual') continue;
      const ref = parseChapterKey(e.key);
      if (ref) out.push({ ...e, bookId: ref.book.id, chapter: ref.chapter });
    }
    return out;
  }, [log]);

  return (
    <MotionGlass as="section" variants={fadeUp} className="progress-card progress-recent" aria-labelledby="progress-recent-title">
      <header className="progress-card__header">
        <div>
          <span className="eyebrow">Lately</span>
          <h2 id="progress-recent-title" className="display display--sm">
            Recent <em>readings</em>
          </h2>
        </div>
      </header>
      {items.length ? (
        <ul className="progress-recent__list">
          {items.map((e) => (
            <li key={`${e.key}-${e.at}`}>
              <Link className="progress-link" to={to.read(e.bookId, e.chapter)}>
                <span className="progress-link__icon" aria-hidden>
                  {e.source === 'daily' ? <Sun strokeWidth={1.7} /> : <BookOpen strokeWidth={1.7} />}
                </span>
                <span className="progress-link__text">
                  <span className="progress-link__title">{formatChapter(e.bookId, e.chapter)}</span>
                  <span className="progress-link__meta">
                    {formatRelativeDay(e.day, today)} · {e.source === 'daily' ? 'Daily reading' : 'In the reader'}
                  </span>
                </span>
                <ChevronRight className="progress-link__chev" strokeWidth={1.7} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="progress-recent__empty">Chapters you finish in the app will gather here.</p>
      )}
    </MotionGlass>
  );
});
