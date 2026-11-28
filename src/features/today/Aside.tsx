import { memo, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, Flame, Gem, PenLine } from 'lucide-react';
import { MotionGlass, ProgressRing, cx, fadeUp } from '@/ui';
import { to } from '@/app/routes';
import { formatChapter, formatOrd, verseFromOrd } from '@/lib/canon';
import { passageText, type TranslationData } from '@/lib/bible';
import { formatRelativeDay, type DayKey } from '@/lib/dates';
import { formatPercent, type StreakInfo } from '@/lib/stats';
import type { JournalEntry, SavedVerse } from '@/store';
import { clip, findReflection, plural, streakCopy, type RecentReading, type WeekDot } from './helpers';
import { useCountUp } from './useCountUp';

const DOT_LABEL: Record<WeekDot['state'], string> = {
  read: 'read',
  missed: 'not read',
  open: 'not read yet',
  idle: 'before your journey began',
};

/** "9-day" must not break at its hyphen. */
function keepTogether(text: string) {
  const m = /\d+-day/.exec(text);
  if (!m) return text;
  return (
    <>
      {text.slice(0, m.index)}
      <span className="today-nowrap">{m[0]}</span>
      {text.slice(m.index + m[0].length)}
    </>
  );
}

export const Journey = memo(function Journey({
  streak,
  fraction,
  dots,
  reduced,
}: {
  streak: StreakInfo;
  fraction: number;
  dots: WeekDot[];
  reduced: boolean;
}) {
  const shownStreak = Math.round(useCountUp(streak.current, reduced, 1.1, 0.3));
  const shownFraction = useCountUp(fraction, reduced, 1.4, 0.3);
  const copy = streakCopy(streak);
  const pct = formatPercent(fraction);

  return (
    <MotionGlass as="section" className="today-panel today-journey" variants={fadeUp} aria-labelledby="today-journey-h">
      <h2 id="today-journey-h" className="eyebrow eyebrow--muted today-panel__h">
        Your journey
      </h2>
      <div className="today-journey__top">
        <div className="today-streak">
          <div className="today-streak__num">
            <Flame className={cx('today-streak__flame', streak.current > 0 && 'is-lit')} size={22} strokeWidth={1.7} aria-hidden />
            <span className="today-big tabular" aria-hidden>
              {shownStreak}
            </span>
            <span className="today-streak__unit">{copy.unit}</span>
            <span className="sr-only">{`${streak.current} ${copy.unit}`}</span>
          </div>
          <p className={cx('today-streak__hint', streak.atRisk && 'is-risk')}>{keepTogether(copy.hint)}</p>
        </div>
        <Link to={to.progress()} className="today-ringlink" aria-label={`${pct} of the Bible read. See your progress`}>
          <ProgressRing value={fraction} size={84} stroke={5} label={`${pct} of the Bible read`} animate={!reduced}>
            <span className="today-ringlink__pct tabular">{formatPercent(shownFraction)}</span>
          </ProgressRing>
          <span className="today-ringlink__cap">
            of the Bible <ArrowRight size={13} strokeWidth={1.8} aria-hidden />
          </span>
        </Link>
      </div>
      <ol className="today-week" aria-label="The last seven days">
        {dots.map((d) => (
          <li key={d.day} className={cx('today-week__day', `is-${d.state}`, d.isToday && 'is-today')}>
            <span className="today-week__letter" aria-hidden>
              {d.letter}
            </span>
            <span className="today-week__dot" aria-hidden />
            <span className="sr-only">{`${d.isToday ? 'Today' : d.weekday}: ${DOT_LABEL[d.state]}`}</span>
          </li>
        ))}
      </ol>
    </MotionGlass>
  );
});

export const Lately = memo(function Lately({
  readings,
  entries,
  today,
}: {
  readings: RecentReading[];
  entries: JournalEntry[];
  today: DayKey;
}) {
  return (
    <MotionGlass as="section" className="today-panel today-lately" variants={fadeUp} aria-labelledby="today-lately-h">
      <h2 id="today-lately-h" className="eyebrow eyebrow--muted today-panel__h">
        Lately
      </h2>
      {readings.length ? (
        <ul className="today-lately__list">
          {readings.map((r) => {
            const note = findReflection(entries, r.day, r.book.id, r.chapter);
            return (
              <li key={r.day}>
                <Link to={to.read(r.book.id, r.chapter)} className="today-lately__row">
                  <span className="today-lately__ref">{formatChapter(r.book.id, r.chapter)}</span>
                  {note && (
                    <span className="today-lately__mark" title="You wrote about this">
                      <PenLine size={14} strokeWidth={1.7} aria-hidden />
                      <span className="sr-only">, with a reflection</span>
                    </span>
                  )}
                  <span className="today-lately__day">{formatRelativeDay(r.day, today)}</span>
                  <ChevronRight className="today-lately__chev" size={16} strokeWidth={1.7} aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="today-panel__empty">Your recent readings will gather here, one day at a time.</p>
      )}
    </MotionGlass>
  );
});

export const Treasury = memo(function Treasury({
  verse,
  count,
  translation,
  loading,
}: {
  verse: SavedVerse;
  count: number;
  translation?: TranslationData;
  loading: boolean;
}) {
  const ref = useMemo(() => {
    const a = verseFromOrd(verse.startOrd);
    const b = verseFromOrd(verse.endOrd);
    const sameChapter = a.bookIndex === b.bookIndex && a.chapter === b.chapter;
    return {
      href: to.read(a.bookId, a.chapter, { verse: a.verse, endVerse: sameChapter && b.verse > a.verse ? b.verse : undefined }),
      label: formatOrd(verse.startOrd, verse.endOrd),
    };
  }, [verse.startOrd, verse.endOrd]);
  const text = useMemo(
    () => (translation ? clip(passageText(translation, verse.startOrd, verse.endOrd), 230) : ''),
    [translation, verse.startOrd, verse.endOrd],
  );

  return (
    <MotionGlass as="section" className="today-panel today-treasury" variants={fadeUp} aria-labelledby="today-treasury-h">
      <h2 id="today-treasury-h" className="eyebrow eyebrow--muted today-panel__h">
        <Gem size={13} strokeWidth={1.8} aria-hidden /> From your treasury
      </h2>
      <Link to={ref.href} className="today-treasury__verse">
        {text ? (
          <span className="today-treasury__text">{text}</span>
        ) : loading ? (
          <span className="today-treasury__loading" aria-label="Loading verse">
            <span className="today-shimmer" />
            <span className="today-shimmer today-shimmer--short" />
          </span>
        ) : null}
        <span className="today-treasury__ref">{ref.label}</span>
      </Link>
      <Link to={to.saved()} className="today-panel__more">
        {count > 1 ? `All ${plural(count, 'saved verse')}` : 'Your saved verses'}
        <ArrowRight size={14} strokeWidth={1.8} aria-hidden />
      </Link>
    </MotionGlass>
  );
});
