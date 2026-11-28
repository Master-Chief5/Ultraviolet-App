/** /journal — the timeline of everything written and spoken. */
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { animate, motion } from 'motion/react';
import {
  CalendarHeart,
  Download,
  FileText,
  Mic,
  NotebookPen,
  PenLine,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Button,
  Chip,
  EmptyState,
  Glass,
  IconButton,
  MotionGlass,
  Page,
  PageSection,
  Sheet,
  fadeUp,
  toast,
} from '@/ui';
import { to } from '@/app/routes';
import {
  MOODS,
  useDaily,
  useJournal,
  type Draft,
  type EntryKind,
  type JournalEntry,
  type Mood,
} from '@/store';
import { chapterKey, parseChapterKey } from '@/lib/canon';
import { todayKey } from '@/lib/dates';
import { useTodayKey } from '@/hooks/useToday';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import {
  agoLabel,
  cardText,
  excerpt,
  filterEntries,
  groupByMonth,
  hasFilters,
  haystack,
  journalStats,
  journalToMarkdown,
  journalToText,
  onThisDay,
  refLabel,
  sortEntries,
  tagCounts,
  type JournalFilters,
} from './lib';
import { EntryCard } from './parts';
import { KIND_LABEL } from './prompts';
import './journal.css';

const PAGE = 30;

function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotionPref();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced || value < 2) {
      el.textContent = value.toLocaleString();
      return;
    }
    const c = animate(0, value, {
      duration: 1.1,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => (el.textContent = Math.round(v).toLocaleString()),
    });
    return () => c.stop();
  }, [value, reduced]);
  return <span ref={ref}>{value.toLocaleString()}</span>;
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Where a saved draft continues. */
function draftLink(
  key: string,
  draft: Draft,
  dailyKey: string | undefined,
  entries: JournalEntry[],
) {
  if (key === 'free')
    return { href: to.compose({ kind: draft.kind }), label: KIND_LABEL[draft.kind] };
  if (key.startsWith('edit.')) {
    const id = key.slice(5);
    const e = entries.find((x) => x.id === id);
    if (!e) return undefined;
    return { href: to.compose({ edit: id }), label: `Editing · ${cardText(e).heading}` };
  }
  const [bookId, ch, v] = key.split('.');
  const chapter = Number(ch);
  const verse = v ? Number(v) : undefined;
  const ref = refLabel({ bookId, chapter, verse });
  if (!ref) return undefined;
  const daily = !verse && dailyKey === chapterKey(bookId, chapter);
  return { href: to.compose({ bookId, chapter, verse, daily, kind: draft.kind }), label: ref };
}

type Row = { type: 'head'; key: string; label: string } | { type: 'entry'; entry: JournalEntry };

export default function JournalPage() {
  const navigate = useNavigate();
  const today = useTodayKey();
  const entries = useJournal((s) => s.entries);
  const drafts = useJournal((s) => s.drafts);
  const dailyToday = useDaily((s) => s.days[today]);
  const [sp, setSp] = useSearchParams();
  const [exportOpen, setExportOpen] = useState(false);

  const filters: JournalFilters = useMemo(() => {
    const kind = sp.get('kind');
    const mood = sp.get('mood');
    return {
      q: sp.get('q') ?? '',
      kind: kind === 'reflection' || kind === 'prayer' || kind === 'note' ? kind : undefined,
      mood: MOODS.some((m) => m.id === mood) ? (mood as Mood) : undefined,
      tag: sp.get('tag') || undefined,
      voice: sp.get('voice') === '1' || undefined,
    };
  }, [sp]);

  const setFilter = (
    patch: Partial<Record<'q' | 'kind' | 'mood' | 'tag' | 'voice', string | undefined>>,
  ) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setSp(next, { replace: true });
  };
  const clearAll = () => setSp(new URLSearchParams(), { replace: true });

  const sorted = useMemo(() => sortEntries(entries), [entries]);
  const hayCache = useMemo(() => {
    const m = new Map<string, string>();
    return (e: JournalEntry) => {
      let h = m.get(e.id);
      if (h === undefined) m.set(e.id, (h = haystack(e)));
      return h;
    };
  }, [entries]); // eslint-disable-line react-hooks/exhaustive-deps
  const deferred = useDeferredValue(filters);
  const results = useMemo(
    () => filterEntries(sorted, deferred, hayCache),
    [sorted, deferred, hayCache],
  );
  const stats = useMemo(() => journalStats(entries), [entries]);
  const tags = useMemo(() => tagCounts(entries).slice(0, 10), [entries]);
  const memories = useMemo(() => onThisDay(sorted, today), [sorted, today]);
  const filtering = hasFilters(filters);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const pinned = results.filter((e) => e.pinned);
    const rest = results.filter((e) => !e.pinned);
    if (pinned.length) {
      out.push({ type: 'head', key: 'pinned', label: 'Pinned' });
      for (const e of pinned) out.push({ type: 'entry', entry: e });
    }
    for (const g of groupByMonth(rest)) {
      out.push({ type: 'head', key: g.key, label: g.label });
      for (const e of g.entries) out.push({ type: 'entry', entry: e });
    }
    return out;
  }, [results]);

  // Render incrementally: a page at a time as the end of the list comes into view.
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [deferred]);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = rows.length > limit;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const io = new IntersectionObserver(
      (list) => list.some((x) => x.isIntersecting) && setLimit((l) => l + PAGE * 2),
      {
        rootMargin: '800px 0px',
      },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [more, limit]);

  const draftList = useMemo(
    () =>
      Object.entries(drafts)
        .sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt))
        .map(([key, draft]) => ({
          key,
          draft,
          link: draftLink(key, draft, dailyToday?.key, entries),
        }))
        .filter((x) => x.link && (x.draft.body.trim() || x.draft.title.trim())),
    [drafts, dailyToday?.key, entries],
  );

  const todayRef = dailyToday ? parseChapterKey(dailyToday.key) : undefined;
  const needsReflection =
    !!dailyToday?.completedAt &&
    !!todayRef &&
    !entries.some(
      (e) =>
        e.day === today &&
        (e.daily || (e.ref && chapterKey(e.ref.bookId, e.ref.chapter) === dailyToday.key)),
    );

  const doExport = (format: 'md' | 'txt') => {
    const stamp = todayKey();
    if (format === 'md')
      download(
        `selah-journal-${stamp}.md`,
        journalToMarkdown(entries),
        'text/markdown;charset=utf-8',
      );
    else download(`selah-journal-${stamp}.txt`, journalToText(entries), 'text/plain;charset=utf-8');
    setExportOpen(false);
    toast.success('Your journal is downloading');
  };

  const empty = entries.length === 0;
  const hasSide = needsReflection || draftList.length > 0 || memories.length > 0;

  return (
    <Page
      eyebrow="Your journal"
      title={
        <>
          What you have <em>heard</em>
        </>
      }
      docTitle="Journal"
      width="wide"
      dim={0.25}
      actions={
        <>
          {!empty && (
            <IconButton label="Export journal" variant="glass" onClick={() => setExportOpen(true)}>
              <Download strokeWidth={1.7} />
            </IconButton>
          )}
          <Button
            variant="primary"
            icon={<PenLine aria-hidden strokeWidth={1.8} />}
            onClick={() => navigate(to.compose({ kind: 'note' }))}
          >
            New entry
          </Button>
        </>
      }
    >
      {empty ? (
        <PageSection>
          <Glass pad="8px 16px" className="journal-empty">
            <EmptyState
              icon={<NotebookPen strokeWidth={1.5} />}
              title="Your first reflection is waiting"
              action={
                <div className="row row--wrap center">
                  <Button variant="primary" onClick={() => navigate(to.today())}>
                    Begin today’s reading
                  </Button>
                  <Button variant="ghost" onClick={() => navigate(to.compose({ kind: 'note' }))}>
                    Write a note
                  </Button>
                </div>
              }
            >
              Read today’s passage, then write or speak what you heard. Everything stays on this
              device.
            </EmptyState>
          </Glass>
          {draftList.length > 0 && <Drafts list={draftList} />}
        </PageSection>
      ) : (
        <>
          <PageSection className="journal-stats" aria-label="Journal totals">
            <div className="journal-stat">
              <span className="journal-stat__n tabular">
                <CountUp value={stats.entries} />
              </span>
              <span className="eyebrow eyebrow--muted">
                {stats.entries === 1 ? 'Entry' : 'Entries'}
              </span>
            </div>
            <div className="journal-stat">
              <span className="journal-stat__n tabular">
                <CountUp value={stats.words} />
              </span>
              <span className="eyebrow eyebrow--muted">Words written</span>
            </div>
            <div className="journal-stat">
              <span className="journal-stat__n tabular">
                <CountUp value={stats.days} />
              </span>
              <span className="eyebrow eyebrow--muted">
                {stats.days === 1 ? 'Day journaled' : 'Days journaled'}
              </span>
            </div>
          </PageSection>

          <div className={hasSide ? 'journal-layout' : 'journal-layout journal-layout--solo'}>
            {hasSide && (
              <PageSection className="journal-layout__side" aria-label="Writing">
                {needsReflection && todayRef && (
                  <MotionGlass tone="accent" sheen className="journal-today" variants={fadeUp}>
                    <p className="eyebrow">Today’s reading is done</p>
                    <p className="display display--sm">
                      What did you <em>hear</em>?
                    </p>
                    <p className="muted">
                      {refLabel({ bookId: todayRef.book.id, chapter: todayRef.chapter })} is still
                      with you. A few lines are enough.
                    </p>
                    <div className="row row--wrap journal-today__actions">
                      <Button
                        variant="primary"
                        icon={<PenLine aria-hidden strokeWidth={1.8} />}
                        onClick={() =>
                          navigate(
                            to.compose({
                              bookId: todayRef.book.id,
                              chapter: todayRef.chapter,
                              daily: true,
                            }),
                          )
                        }
                      >
                        Write
                      </Button>
                      <Button
                        variant="glass"
                        icon={<Mic aria-hidden strokeWidth={1.8} />}
                        onClick={() =>
                          navigate(
                            to.compose({
                              bookId: todayRef.book.id,
                              chapter: todayRef.chapter,
                              daily: true,
                              voice: true,
                            }),
                          )
                        }
                      >
                        Speak
                      </Button>
                    </div>
                  </MotionGlass>
                )}
                {draftList.length > 0 && <Drafts list={draftList} />}
                {memories.length > 0 && (
                  <Glass className="journal-memory" pad={20}>
                    <p className="eyebrow">
                      <CalendarHeart
                        aria-hidden
                        strokeWidth={1.7}
                        className="journal-inline-icon"
                      />
                      On this day
                    </p>
                    <ul className="journal-memory__list">
                      {memories.map((m) => (
                        <li key={m.id}>
                          <Link to={to.journalEntry(m.id)} className="journal-memory__item">
                            <span className="ui-caption">{agoLabel(m.day, today)}</span>
                            <span className="journal-memory__title">{cardText(m).heading}</span>
                            <span className="journal-memory__excerpt">{excerpt(m.body, 120)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </Glass>
                )}
              </PageSection>
            )}

            <PageSection className="journal-layout__main" aria-label="Entries">
              <div className="journal-search" role="search">
                <label className="journal-search__box">
                  <Search aria-hidden strokeWidth={1.7} />
                  <span className="sr-only">Search your journal</span>
                  <input
                    type="search"
                    value={filters.q}
                    placeholder="Search words, passages, tags"
                    onChange={(e) => setFilter({ q: e.target.value })}
                    enterKeyHint="search"
                  />
                  {filters.q && (
                    <button
                      type="button"
                      className="journal-search__clear"
                      aria-label="Clear search"
                      onClick={() => setFilter({ q: undefined })}
                    >
                      <X aria-hidden strokeWidth={1.8} />
                    </button>
                  )}
                </label>
                <div className="journal-chips" role="group" aria-label="Filter entries">
                  {(['reflection', 'prayer', 'note'] as EntryKind[]).map((k) => (
                    <Chip
                      key={k}
                      size="sm"
                      selected={filters.kind === k}
                      onClick={() => setFilter({ kind: filters.kind === k ? undefined : k })}
                    >
                      {KIND_LABEL[k]}
                    </Chip>
                  ))}
                  <Chip
                    size="sm"
                    selected={!!filters.voice}
                    icon={<Mic aria-hidden strokeWidth={1.7} />}
                    onClick={() => setFilter({ voice: filters.voice ? undefined : '1' })}
                  >
                    Spoken
                  </Chip>
                  {MOODS.filter(
                    (m) => m.id === filters.mood || entries.some((e) => e.mood === m.id),
                  ).map((m) => (
                    <Chip
                      key={m.id}
                      size="sm"
                      selected={filters.mood === m.id}
                      onClick={() => setFilter({ mood: filters.mood === m.id ? undefined : m.id })}
                    >
                      <span aria-hidden>{m.emoji}</span>
                      {m.label}
                    </Chip>
                  ))}
                  {tags.map((t) => (
                    <Chip
                      key={t.tag}
                      size="sm"
                      selected={filters.tag === t.tag}
                      onClick={() => setFilter({ tag: filters.tag === t.tag ? undefined : t.tag })}
                    >
                      #{t.tag}
                    </Chip>
                  ))}
                  {filters.tag && !tags.some((t) => t.tag === filters.tag) && (
                    <Chip size="sm" selected onClick={() => setFilter({ tag: undefined })}>
                      #{filters.tag}
                    </Chip>
                  )}
                </div>
                <p className="journal-results ui-caption" aria-live="polite">
                  {filtering ? (
                    <>
                      {results.length === 0
                        ? 'No entries match'
                        : `${results.length} of ${entries.length} entries`}
                      <button
                        type="button"
                        className="journal-link journal-results__clear"
                        onClick={clearAll}
                      >
                        Clear all
                      </button>
                    </>
                  ) : (
                    ''
                  )}
                </p>
              </div>

              {results.length === 0 ? (
                <Glass pad={8} className="journal-noresults">
                  <EmptyState
                    icon={<Sparkles strokeWidth={1.5} />}
                    title="Nothing matches yet"
                    action={
                      <Button variant="ghost" onClick={clearAll}>
                        Clear search and filters
                      </Button>
                    }
                  >
                    Try fewer words, or another filter.
                  </EmptyState>
                </Glass>
              ) : (
                <Timeline rows={rows.slice(0, limit)} today={today} />
              )}
              {more && (
                <div ref={sentinel} className="journal-more">
                  <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE * 2)}>
                    Show more entries
                  </Button>
                </div>
              )}
            </PageSection>
          </div>
        </>
      )}

      <Sheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export your journal"
        width={460}
      >
        <div className="stack journal-export">
          <p className="muted">
            Download all {entries.length} {entries.length === 1 ? 'entry' : 'entries'} with their
            dates, passages, words and tags. It stays a file on your device.
          </p>
          <Button
            variant="primary"
            block
            icon={<FileText aria-hidden strokeWidth={1.7} />}
            onClick={() => doExport('md')}
            data-autofocus
          >
            Markdown (.md)
          </Button>
          <Button
            variant="glass"
            block
            icon={<FileText aria-hidden strokeWidth={1.7} />}
            onClick={() => doExport('txt')}
          >
            Plain text (.txt)
          </Button>
        </div>
      </Sheet>
    </Page>
  );
}

const Timeline = memo(function Timeline({ rows, today }: { rows: Row[]; today: string }) {
  return (
    <div className="journal-timeline">
      {rows.map((r) =>
        r.type === 'head' ? (
          <h2 key={`h-${r.key}`} className="journal-month eyebrow eyebrow--muted">
            {r.label}
          </h2>
        ) : (
          <EntryCard key={r.entry.id} entry={r.entry} today={today} />
        ),
      )}
    </div>
  );
});

function Drafts({
  list,
}: {
  list: Array<{ key: string; draft: Draft; link?: { href: string; label: string } }>;
}) {
  return (
    <motion.section className="journal-drafts" aria-label="Drafts in progress" variants={fadeUp}>
      <p className="eyebrow eyebrow--muted">Continue writing…</p>
      <div className="journal-drafts__list">
        {list.map(({ key, draft, link }) =>
          link ? (
            <Link
              key={key}
              to={link.href}
              className="journal-draft glass glass--subtle glass--interactive"
            >
              <span className="journal-draft__label">{link.label}</span>
              <span className="journal-draft__text">
                {excerpt(draft.title.trim() || draft.body, 90)}
              </span>
            </Link>
          ) : null,
        )}
      </div>
    </motion.section>
  );
}
