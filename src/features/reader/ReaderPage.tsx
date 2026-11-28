import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useScroll, useSpring } from 'motion/react';
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, RotateCcw, Sparkles } from 'lucide-react';
import { readParams, to } from '@/app/routes';
import { chapterKey, chapterFirstVerseOrd, formatChapter, formatVerse, GROUPS, nextChapter, prevChapter, type Book } from '@/lib/canon';
import { chapterWordCount, passageText, readingMinutes, translationInfo } from '@/lib/bible';
import { formatShortDate } from '@/lib/dates';
import { summarize, streaks } from '@/lib/stats';
import { copyText, haptic, shareText } from '@/lib/platform';
import { useChapter } from '@/hooks/useBible';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import { useTodayKey } from '@/hooks/useToday';
import { useDaily, useProgress, useSaved, useSettings } from '@/store';
import { Button, EmptyState, Glass, IconButton, Loader, Page, PageSection, SplitText, toast, cx, pop } from '@/ui';
import { ChapterText } from './components/ChapterText';
import { ChapterPicker } from './components/ChapterPicker';
import { TextSettingsSheet, TranslationSheet } from './components/ReaderSheets';
import { RelatedSheet, VerseActionBar } from './components/VerseActions';
import { chapterMarks, refTarget } from './lib/marks';
import { CompletionMoment, type CompletionInfo } from './components/CompletionMoment';
import { barHidden, chapterStepForKey, formatQuote, isPoetry, nextSelection, rangeFromParams, resolveChapter, type VerseRange } from './lib/reading';
import './reader.css';

type SheetName = 'picker' | 'text' | 'translation' | 'related' | null;

export default function ReaderPage() {
  const params = useParams();
  const navigate = useNavigate();
  const ref = resolveChapter(params.bookId, params.chapter);
  if (!ref) {
    return (
      <Page immersive dim={0.5} docTitle="Not found">
        <PageSection>
          <Glass pad={28} className="reader-notfound">
            <EmptyState
              title="This passage could not be found"
              action={
                <Button variant="primary" onClick={() => navigate(to.bible())}>
                  Browse the Bible
                </Button>
              }
            >
              The link may be mistyped. Choose a book and chapter instead.
            </EmptyState>
          </Glass>
        </PageSection>
      </Page>
    );
  }
  return <Reader key={`${ref.book.id}.${ref.chapter}`} book={ref.book} chapter={ref.chapter} />;
}

function Reader({ book, chapter }: { book: Book; chapter: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [sp] = useSearchParams();
  const { verse, endVerse, daily: dailyParam } = readParams(sp);
  const reduced = useReducedMotionPref();

  const key = chapterKey(book.id, chapter);
  const title = formatChapter(book.id, chapter);
  const translationId = useSettings((s) => s.translation);
  const verseNumbers = useSettings((s) => s.verseNumbers);
  const tInfo = translationInfo(translationId);
  const { data, loading, error, retry } = useChapter(book.id, chapter);

  const readRecord = useProgress((s) => s.read[key]);
  const markRead = useProgress((s) => s.markRead);
  const unmark = useProgress((s) => s.unmark);
  const today = useTodayKey();
  const todayEntry = useDaily((s) => s.days[today]);
  const isDaily = dailyParam && todayEntry?.key === key;
  const dailyDone = isDaily && !!todayEntry?.completedAt;

  const savedVerses = useSaved((s) => s.verses);
  const toggleSaved = useSaved((s) => s.toggle);

  const [selection, setSelection] = useState<VerseRange | null>(null);
  const [pulse, setPulse] = useState<VerseRange | null>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [hidden, setHidden] = useState(false);
  const [done, setDone] = useState<CompletionInfo | null>(null);

  const firstOrd = chapterFirstVerseOrd(book.index, chapter);
  const count = book.verses[chapter - 1];
  const poetry = isPoetry(book);
  const group = GROUPS.find((g) => g.id === book.group);
  const prev = prevChapter(book.id, chapter);
  const next = nextChapter(book.id, chapter);

  // ── treasured marks in this chapter ──
  const marks = useMemo(() => chapterMarks(savedVerses, book, chapter), [savedVerses, book, chapter]);

  const minutes = useMemo(() => (data ? readingMinutes(chapterWordCount(data.translation, book.id, chapter)) : undefined), [data, book.id, chapter]);

  // ── ?v= scroll + pulse ──
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const range = rangeFromParams(verse, endVerse, count);
    const sig = `${location.key}:${verse}:${endVerse}`;
    if (!range || scrolledFor.current === sig) return;
    scrolledFor.current = sig;
    const t1 = window.setTimeout(() => {
      const el = document.getElementById(`v${range.start}`);
      el?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      setPulse(range);
    }, 260);
    const t2 = window.setTimeout(() => setPulse(null), 3200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [data, verse, endVerse, count, location.key, reduced]);

  // ── top bar hide on scroll ──
  useEffect(() => {
    let last = window.scrollY;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        setHidden((h) => barHidden(last, y, h));
        last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  // ── navigation ──
  const goChapter = useCallback(
    (bookId: string, ch: number) => navigate(to.read(bookId, ch)),
    [navigate],
  );
  const goBack = () => {
    if (location.key !== 'default' && window.history.length > 1) navigate(-1);
    else navigate(to.bible());
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const step = chapterStepForKey({
        key: e.key,
        tag: target?.tagName?.toLowerCase(),
        editable: !!target?.isContentEditable,
        modifier: e.altKey || e.ctrlKey || e.metaKey || e.shiftKey,
        dialogOpen: sheet !== null || done !== null || !!document.querySelector('[role="dialog"]'),
      });
      if (step === 0) return;
      const dest = step < 0 ? prev : next;
      if (!dest) return;
      e.preventDefault();
      goChapter(dest.book.id, dest.chapter);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, done, prev, next, goChapter]);

  // ── selection ──
  const onTapVerse = useCallback((n: number) => {
    haptic(6);
    setSelection((s) => nextSelection(s, n));
  }, []);
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setSelection(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection]);

  const selStartOrd = selection ? firstOrd + selection.start - 1 : -1;
  const selEndOrd = selection ? firstOrd + selection.end - 1 : -1;
  const selLabel = selection ? formatVerse(book.id, chapter, selection.start, selection.end) : '';
  const selSaved = selection ? savedVerses.some((s) => s.startOrd === selStartOrd && s.endOrd === selEndOrd) : false;

  const selText = () => (data && selection ? passageText(data.translation, selStartOrd, selEndOrd) : '');

  const onTreasure = () => {
    if (!selection) return;
    const now = toggleSaved(selStartOrd, selEndOrd);
    haptic(now ? [8, 40, 12] : 8);
    toast(now ? `${selLabel} treasured` : `${selLabel} removed from your treasury`, {
      action: now ? { label: 'View', onClick: () => navigate(to.saved()) } : undefined,
    });
  };
  const onCopy = async () => {
    const ok = await copyText(formatQuote(selText(), selLabel, tInfo.abbr));
    if (ok) toast.success('Copied');
    else toast.error('Could not copy');
  };
  const onShare = async () => {
    const r = await shareText({ title: selLabel, text: formatQuote(selText(), selLabel, tInfo.abbr) });
    if (r === 'copied') toast.success('Copied to share');
    else if (r === 'failed') toast.error('Could not share');
  };
  const onReflect = () => {
    if (!selection) return;
    navigate(to.compose({ bookId: book.id, chapter, verse: selection.start, endVerse: selection.end > selection.start ? selection.end : undefined }));
  };

  // ── read state / daily ──
  const toggleRead = () => {
    if (readRecord) {
      unmark([key]);
      toast(`${title} marked unread`);
    } else {
      markRead(key, 'reader');
      haptic([10, 60, 14]);
    }
  };

  const completeDaily = () => {
    const before = useProgress.getState();
    const streakBefore = streaks(before.log, today).current;
    const fractionBefore = summarize(before.read).fraction;
    useDaily.getState().complete(today);
    const after = useProgress.getState();
    haptic([12, 80, 20]);
    setSelection(null);
    setDone({
      reference: title,
      streakBefore,
      streakAfter: streaks(after.log, today).current,
      fractionBefore,
      fractionAfter: summarize(after.read).fraction,
    });
  };

  const closeSheet = useCallback(() => setSheet(null), []);

  return (
    <Page immersive dim={0.5} docTitle={title} className="reader-page">
      <ReadingProgress />
      <header className={cx('reader-top', hidden && !sheet && 'is-hidden')}>
        <Glass tone="strong" className="reader-top__bar">
          <IconButton label="Back" onClick={goBack}>
            <ArrowLeft strokeWidth={1.7} />
          </IconButton>
          <button type="button" className="reader-top__ref" onClick={() => setSheet('picker')} aria-haspopup="dialog" aria-label={`${title}. Choose chapter`}>
            <span className="truncate">{title}</span>
            <ChevronDown aria-hidden size={16} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="reader-top__tr"
            onClick={() => setSheet('translation')}
            aria-haspopup="dialog"
            aria-label={`Translation: ${tInfo.name}. Change`}
          >
            {loading ? <span className="ui-btn__spinner" aria-hidden /> : null}
            {tInfo.abbr}
          </button>
          <IconButton label="Text settings" onClick={() => setSheet('text')}>
            <span className="reader-top__aa" aria-hidden>
              Aa
            </span>
          </IconButton>
        </Glass>
      </header>

      <PageSection as="header" className="reader-title">
        <p className="eyebrow">{isDaily ? "Today's reading" : (group?.name ?? book.name)}</p>
        <h1 className="display display--lg reader-title__h">
          <span className="sr-only">{title}</span>
          <span aria-hidden className="reader-title__name">
            {book.id === 'PSA' ? 'Psalm' : book.name}
          </span>
          <span aria-hidden className="reader-title__num">
            <SplitText as="span" text={String(chapter)} delay={0.2} />
          </span>
        </h1>
        <p className="reader-title__meta ui-caption">
          <span className="tabular">{count} verses</span>
          {minutes !== undefined && (
            <>
              <span aria-hidden> · </span>
              <span>{minutes} min read</span>
            </>
          )}
          <span aria-hidden> · </span>
          <span>{tInfo.abbr}</span>
        </p>
        <AnimatePresence>
          {readRecord && (
            <motion.p key="seal" className="reader-seal" variants={pop} initial="hidden" animate="show" exit="exit">
              <Check size={14} strokeWidth={2.2} aria-hidden />
              Read {formatShortDate(new Date(readRecord.last))}
            </motion.p>
          )}
        </AnimatePresence>
      </PageSection>

      <PageSection className="reader-body" aria-label={`${title} text`}>
        {error ? (
          <Glass pad={24} className="stack center">
            <p className="muted">The {tInfo.name} could not be opened.</p>
            <Button variant="outline" onClick={retry} icon={<RotateCcw />}>
              Try again
            </Button>
          </Glass>
        ) : loading || !data ? (
          <Loader label={`Opening the ${tInfo.name}`} />
        ) : data.verses.length === 0 ? (
          <p className="muted">This chapter has no text in the {tInfo.abbr}.</p>
        ) : (
          <ChapterText
            verses={data.verses}
            poetry={poetry}
            verseNumbers={verseNumbers}
            selection={selection}
            pulse={pulse}
            marks={marks}
            onTapVerse={onTapVerse}
          />
        )}
      </PageSection>

      <PageSection as="footer" className="reader-foot">
        {isDaily && !dailyDone ? (
          <Button variant="primary" size="lg" block icon={<Sparkles />} onClick={completeDaily} disabled={!data}>
            Complete today's reading
          </Button>
        ) : isDaily && dailyDone ? (
          <Glass tone="accent" pad="14px 18px" className="reader-foot__done row">
            <Check aria-hidden size={18} strokeWidth={2} className="accent" />
            <span className="grow">Today's reading is complete.</span>
            <Button variant="ghost" size="sm" onClick={() => navigate(to.compose({ bookId: book.id, chapter, daily: true }))}>
              Reflect
            </Button>
          </Glass>
        ) : (
          <motion.div layout="position">
            <Button
              variant={readRecord ? 'outline' : 'glass'}
              size="lg"
              block
              className={cx('reader-mark', readRecord && 'is-read')}
              icon={readRecord ? <Check /> : undefined}
              onClick={toggleRead}
              aria-pressed={!!readRecord}
            >
              {readRecord ? (
                <span>
                  Read <span className="faint">— undo</span>
                </span>
              ) : (
                'Mark as read'
              )}
            </Button>
          </motion.div>
        )}
        <nav className="reader-foot__nav" aria-label="Chapters">
          {prev ? (
            <button type="button" className="glass glass--subtle reader-foot__step" onClick={() => goChapter(prev.book.id, prev.chapter)}>
              <ChevronLeft aria-hidden size={18} strokeWidth={1.7} />
              <span>
                <span className="eyebrow eyebrow--muted">Previous</span>
                <span className="reader-foot__ref">{formatChapter(prev.book.id, prev.chapter)}</span>
              </span>
            </button>
          ) : (
            <span />
          )}
          {next ? (
            <button type="button" className="glass glass--subtle reader-foot__step reader-foot__step--next" onClick={() => goChapter(next.book.id, next.chapter)}>
              <span>
                <span className="eyebrow eyebrow--muted">Next</span>
                <span className="reader-foot__ref">{formatChapter(next.book.id, next.chapter)}</span>
              </span>
              <ChevronRight aria-hidden size={18} strokeWidth={1.7} />
            </button>
          ) : (
            <span />
          )}
        </nav>
      </PageSection>

      <VerseActionBar
        open={!!selection && !sheet && !done}
        label={selLabel}
        saved={selSaved}
        onTreasure={onTreasure}
        onCopy={onCopy}
        onShare={onShare}
        onReflect={onReflect}
        onRelated={() => setSheet('related')}
        onClear={() => setSelection(null)}
      />

      <ChapterPicker
        open={sheet === 'picker'}
        onClose={closeSheet}
        book={book}
        chapter={chapter}
        onPick={(b, n) => {
          setSheet(null);
          if (b.id !== book.id || n !== chapter) goChapter(b.id, n);
        }}
      />
      <TextSettingsSheet open={sheet === 'text'} onClose={closeSheet} />
      <TranslationSheet open={sheet === 'translation'} onClose={closeSheet} />
      {data && selection && (
        <RelatedSheet
          open={sheet === 'related'}
          onClose={closeSheet}
          startOrd={selStartOrd}
          endOrd={selEndOrd}
          translation={data.translation}
          onOpen={(r) => {
            const t = refTarget(r);
            setSheet(null);
            navigate(to.read(t.bookId, t.chapter, { verse: t.verse, endVerse: t.endVerse }));
          }}
        />
      )}

      {done && (
        <CompletionMoment
          info={done}
          onWrite={() => navigate(to.compose({ bookId: book.id, chapter, daily: true }))}
          onSpeak={() => navigate(to.compose({ bookId: book.id, chapter, daily: true, voice: true }))}
          onLater={() => navigate(to.today())}
          onDismiss={() => setDone(null)}
        />
      )}
    </Page>
  );
}

/** Thin scroll-driven reading-progress line at the very top. */
function ReadingProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 180, damping: 32, restDelta: 0.001 });
  if (typeof document === 'undefined') return null;
  return createPortal(<motion.div className="reader-progress" style={{ scaleX }} aria-hidden />, document.body);
}
