import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass, Settings2 } from 'lucide-react';
import { Button, EmptyState, IconButton, Page, PageSection } from '@/ui';
import { to } from '@/app/routes';
import { parseChapterKey } from '@/lib/canon';
import { chapterVerses, chapterWordCount, readingMinutes } from '@/lib/bible';
import { scopeInfo, unreadInScope, type ReadingLength } from '@/lib/daily';
import { formatLongDate, greeting } from '@/lib/dates';
import { activityByDay, streaks, summarize } from '@/lib/stats';
import { haptic } from '@/lib/platform';
import { useDaily, useJournal, useProgress, useSaved, useSettings } from '@/store';
import { useTranslation } from '@/hooks/useBible';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import { useTodayKey } from '@/hooks/useToday';
import {
  findReflection,
  greetingParts,
  journeyStart,
  markRevealSeen,
  pickTreasure,
  recentReadings,
  revealSeen,
  streakLine,
  weekDots,
} from './helpers';
import { TitleCard } from './TitleCard';
import { Journey, Lately, Treasury } from './Aside';
import { ScopeSheet } from './ScopeSheet';
import './today.css';

/** "/" — the poster for today's reading. */
export default function TodayPage() {
  const navigate = useNavigate();
  const day = useTodayKey();
  const reduced = useReducedMotionPref();

  const entry = useDaily((s) => s.days[day]);
  const days = useDaily((s) => s.days);
  const ensureToday = useDaily((s) => s.ensureToday);
  const reroll = useDaily((s) => s.reroll);
  const setLength = useDaily((s) => s.setLength);
  const rerollsLeft = useDaily((s) => s.rerollsLeft(day));
  const name = useSettings((s) => s.name);
  const scope = useSettings((s) => s.scope);
  const since = useSettings((s) => s.since);
  const seed = useSettings((s) => s.seed);
  const read = useProgress((s) => s.read);
  const log = useProgress((s) => s.log);
  const entries = useJournal((s) => s.entries);
  const saved = useSaved((s) => s.verses);

  // Draw today's chapter before the first paint (idempotent; also runs again at midnight).
  useLayoutEffect(() => {
    ensureToday(day);
  }, [day, ensureToday]);

  // The once-a-day unveiling.
  const unveil = useMemo(() => !reduced && !revealSeen(day), [day, reduced]);
  useEffect(() => {
    if (entry) markRevealSeen(day);
  }, [day, entry]);

  const ref = useMemo(() => (entry ? parseChapterKey(entry.key) : undefined), [entry]);
  const t = useTranslation();
  const verses = useMemo(() => (t.data && ref ? chapterVerses(t.data, ref.book.id, ref.chapter) : undefined), [t.data, ref]);
  const minutes = useMemo(
    () => (t.data && ref ? readingMinutes(chapterWordCount(t.data, ref.book.id, ref.chapter)) : undefined),
    [t.data, ref],
  );

  const summary = useMemo(() => summarize(read), [read]);
  const streak = useMemo(() => streaks(log, day), [log, day]);
  const dots = useMemo(() => {
    const firstLogDay = log.reduce<string | undefined>((min, e) => (!min || e.day < min ? e.day : min), undefined);
    return weekDots(activityByDay(log), day, journeyStart(since, firstLogDay));
  }, [log, day, since]);
  const lately = useMemo(() => recentReadings(days, day, 3), [days, day]);
  const reflection = useMemo(
    () => (ref ? findReflection(entries, day, ref.book.id, ref.chapter) : undefined),
    [entries, day, ref],
  );
  const treasure = useMemo(() => pickTreasure(saved, day, seed), [saved, day, seed]);
  const drawnScope = entry?.scope ?? scope;
  const unread = useMemo(() => unreadInScope(drawnScope, read), [drawnScope, read]);

  const [scopeOpen, setScopeOpen] = useState(false);
  const onReroll = useCallback(() => {
    if (reroll(day)) haptic(8);
  }, [reroll, day]);
  const onLength = useCallback(
    (l: ReadingLength) => {
      setLength(l, day);
      haptic(8);
    },
    [setLength, day],
  );

  const g = greetingParts(greeting(), name);

  return (
    <Page width="wide" docTitle="Today" className="today-page">
      <PageSection as="header" className="today-top">
        <div className="today-top__titles">
          <p className="eyebrow">{formatLongDate(day)}</p>
          <p className="today-greeting">
            {g.lead} <em>{g.accent}</em>
          </p>
        </div>
        <IconButton label="Settings" variant="glass" onClick={() => navigate(to.settings())}>
          <Settings2 size={20} strokeWidth={1.7} />
        </IconButton>
      </PageSection>

      {entry && !ref ? (
        <PageSection>
          <EmptyState
            icon={<Compass size={28} strokeWidth={1.6} />}
            title="Today’s reading could not be found"
            action={
              <div className="today-lost">
                {rerollsLeft > 0 && (
                  <Button variant="primary" onClick={onReroll}>
                    Draw a new chapter
                  </Button>
                )}
                <Button variant="glass" onClick={() => navigate(to.bible())}>
                  Open the Bible
                </Button>
              </div>
            }
          >
            Something went missing in today’s draw. You can draw again or choose a chapter yourself.
          </EmptyState>
        </PageSection>
      ) : entry && ref ? (
        <div className="today-grid">
          <div className="today-main">
            <TitleCard
              entry={entry}
              book={ref.book}
              chapter={ref.chapter}
              verses={verses}
              minutes={minutes}
              loading={t.loading}
              error={Boolean(t.error)}
              onRetry={t.retry}
              reduced={reduced}
              unveil={unveil}
              rerollsLeft={rerollsLeft}
              onReroll={onReroll}
              length={entry.length ?? 'any'}
              onLength={onLength}
              scopeName={scopeInfo(drawnScope).name}
              unread={unread}
              onOpenScope={() => setScopeOpen(true)}
              reflection={reflection}
              streakLine={streakLine(streak)}
            />
          </div>
          <div className="today-aside">
            <Journey streak={streak} fraction={summary.fraction} dots={dots} reduced={reduced} />
            <Lately readings={lately} entries={entries} today={day} />
            {treasure && <Treasury verse={treasure} count={saved.length} translation={t.data} loading={t.loading} />}
          </div>
        </div>
      ) : null}

      {entry && (
        <ScopeSheet
          open={scopeOpen}
          onClose={() => setScopeOpen(false)}
          drawnScope={drawnScope}
          canRedraw={rerollsLeft > 0 && !entry.completedAt}
          onRedraw={onReroll}
        />
      )}
    </Page>
  );
}
