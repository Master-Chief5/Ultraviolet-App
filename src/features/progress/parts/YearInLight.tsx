import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { to } from '@/app/routes';
import { formatChapter, parseChapterKey } from '@/lib/canon';
import { formatTime, type DayKey } from '@/lib/dates';
import type { ReadEvent } from '@/store';
import { MotionGlass, cx, fadeUp } from '@/ui';
import { useElementWidth } from './useElementWidth';
import {
  buildCalendar,
  cellPosition,
  dayLabel,
  formatDayName,
  isMoveKey,
  localeWeekStart,
  moveDay,
  sessionsByDay,
  type Calendar,
} from '../lib/calendar';

const GAP = 3;
const WEEKS = 53;

const Grid = memo(function Grid({
  calendar,
  cell,
  active,
  selected,
  today,
  onPick,
  onMove,
}: {
  calendar: Calendar;
  cell: number;
  active: DayKey;
  selected: DayKey | null;
  today: DayKey;
  onPick: (day: DayKey) => void;
  onMove: (e: KeyboardEvent<HTMLButtonElement>, day: DayKey) => void;
}) {
  const pitch = cell + GAP;
  return (
    <div className="progress-year__grid" style={{ width: calendar.weeks.length * pitch - GAP }}>
      <div className="progress-year__months" aria-hidden>
        {calendar.months.map((m) => (
          <span key={`${m.week}-${m.label}`} style={{ left: m.week * pitch }}>
            {m.label}
          </span>
        ))}
      </div>
      <div
        className="progress-year__cells"
        style={{ gridTemplateRows: `repeat(7, ${cell}px)`, gridAutoColumns: `${cell}px`, gap: GAP }}
      >
        {calendar.weeks.flatMap((w) =>
          w.days.map((d, row) =>
            d ? (
              <button
                key={d.day}
                type="button"
                data-day={d.day}
                className={cx(
                  'progress-day',
                  `progress-day--l${d.level}`,
                  d.today && 'progress-day--today',
                  selected === d.day && 'progress-day--selected',
                )}
                tabIndex={d.day === active ? 0 : -1}
                aria-label={dayLabel(d.count, d.day, today)}
                aria-pressed={selected === d.day}
                onClick={() => onPick(d.day)}
                onKeyDown={(e) => onMove(e, d.day)}
              />
            ) : (
              <span key={`${w.index}-${row}`} className="progress-day progress-day--future" aria-hidden />
            ),
          ),
        )}
      </div>
    </div>
  );
});

export const YearInLight = memo(function YearInLight({ log, today }: { log: readonly ReadEvent[]; today: DayKey }) {
  const counts = useMemo(() => {
    const m = new Map<DayKey, number>();
    for (const e of log) if (e.source !== 'manual') m.set(e.day, (m.get(e.day) ?? 0) + 1);
    return m;
  }, [log]);
  const weekStart = useMemo(() => localeWeekStart(), []);
  const calendar = useMemo(() => buildCalendar(counts, { today, weeks: WEEKS, weekStart }), [counts, today, weekStart]);
  const byDay = useMemo(() => sessionsByDay(log), [log]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(bodyRef);
  // Cells grow to fill a wide card (up to a year in view) and stay a comfortable 13 px on phones.
  const cell = width ? Math.max(12, Math.min(16, Math.floor((width - 36 + GAP) / WEEKS) - GAP)) : 13;

  const [active, setActive] = useState<DayKey>(today);
  const [selected, setSelected] = useState<DayKey | null>(null);
  const activeDay = active > today || active < calendar.start ? today : active;

  // Start scrolled to today.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [cell, calendar.start]);

  const onMove = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, day: DayKey) => {
      if (!isMoveKey(e.key)) return;
      e.preventDefault();
      const next = moveDay(day, e.key, calendar.start, calendar.end);
      setActive(next);
      requestAnimationFrame(() => {
        const btn = scrollRef.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`);
        btn?.focus();
        btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    },
    [calendar.start, calendar.end],
  );
  const onPick = useCallback((d: DayKey) => {
    setActive(d);
    setSelected((s) => (s === d ? null : d));
  }, []);

  const sessions = selected ? (byDay.get(selected) ?? []) : [];
  const pos = selected ? cellPosition(selected, calendar.start) : null;

  return (
    <MotionGlass as="section" variants={fadeUp} className="progress-card progress-year" aria-labelledby="progress-year-title">
      <header className="progress-card__header">
        <div>
          <span className="eyebrow">Your days</span>
          <h2 id="progress-year-title" className="display display--sm">
            The year in <em>light</em>
          </h2>
        </div>
        <p className="progress-card__aside tabular">
          {calendar.activeDays} {calendar.activeDays === 1 ? 'day' : 'days'} · {calendar.chapters}{' '}
          {calendar.chapters === 1 ? 'chapter' : 'chapters'} this year
        </p>
      </header>

      <div ref={bodyRef} className="progress-year__body">
        <div className="progress-year__weekdays" aria-hidden style={{ gridTemplateRows: `repeat(7, ${cell}px)`, gap: GAP }}>
          {calendar.weekdays.map((w, i) => (
            <span key={w}>{i % 2 === 0 ? w.slice(0, 3) : ''}</span>
          ))}
        </div>
        <div
          ref={scrollRef}
          className="progress-year__scroll no-scrollbar"
          role="group"
          aria-label="Reading activity, one square per day. Use the arrow keys to move between days."
        >
          <Grid
            calendar={calendar}
            cell={cell}
            active={activeDay}
            selected={selected}
            today={today}
            onPick={onPick}
            onMove={onMove}
          />
        </div>
      </div>

      <div className="progress-year__foot">
        <span className="progress-year__scale" aria-hidden>
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`progress-day progress-day--l${l} progress-day--key`} />
          ))}
          More
        </span>
        {!selected && <span className="progress-year__hint">Tap a day to see what you read.</span>}
      </div>

      <div aria-live="polite" className="progress-year__detail-wrap">
        <AnimatePresence mode="wait" initial={false}>
          {selected && (
            <motion.div
              key={selected}
              className="progress-year__detail"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.28 }}
              data-week={pos?.week}
            >
              <h3 className="progress-year__detail-title">{formatDayName(selected, today)}</h3>
              {sessions.length ? (
                <ul className="progress-year__list">
                  {sessions.map((s) => {
                    const ref = parseChapterKey(s.key);
                    if (!ref) return null;
                    return (
                      <li key={`${s.key}-${s.at}`}>
                        <Link className="progress-link" to={to.read(ref.bookId, ref.chapter)}>
                          <span className="progress-link__title">{formatChapter(ref.bookId, ref.chapter)}</span>
                          <span className="progress-link__meta">
                            {s.source === 'daily' ? 'Daily reading' : 'In the reader'} · {formatTime(s.at)}
                          </span>
                          <ChevronRight className="progress-link__chev" strokeWidth={1.7} aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="progress-year__none">A quiet day. Nothing was read.</p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionGlass>
  );
});
