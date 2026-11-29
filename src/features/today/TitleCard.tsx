import { useMemo, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { BookOpen, Check, ChevronRight, Layers, Mic, PenLine, RotateCcw, Shuffle } from 'lucide-react';
import { Button, MotionGlass, Segmented, SplitText, cx, fade, fadeUp, cineReveal, pop, EASE_OUT, EASE_CINE } from '@/ui';
import { to } from '@/app/routes';
import { formatVerse, type Book } from '@/lib/canon';
import type { Verse } from '@/lib/bible';
import { LENGTHS, type ReadingLength } from '@/lib/daily';
import type { DailyEntry, JournalEntry } from '@/store';
import { buildExcerpt, clip, fitEms, groupName, plural, unbreakable } from './helpers';

export interface TitleCardProps {
  entry: DailyEntry;
  book: Book;
  chapter: number;
  /** Verses of the chapter once the translation has loaded */
  verses?: Verse[];
  minutes?: number;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  reduced: boolean;
  /** First showing of the day: play the unveiling */
  unveil: boolean;
  rerollsLeft: number;
  onReroll: () => void;
  length: ReadingLength;
  onLength: (length: ReadingLength) => void;
  scopeName: string;
  unread: number;
  onOpenScope: () => void;
  reflection?: JournalEntry;
  streakLine: string;
}

/** The leaving passage dissolves (text only, so a filter here never touches glass). */
const leave = { opacity: 0, y: -10, filter: 'blur(10px)', transition: { duration: 0.32, ease: EASE_CINE } };

/** The once-a-day unveiling: the reference resolves out of a deep blur after the light sweep. */
const unveilTitle: Variants = {
  hidden: { opacity: 0, scale: 1.04, filter: 'blur(22px)' },
  show: {
    opacity: 1,
    scale: 1,
    filter: 'blur(0px)',
    transition: { duration: 1.05, delay: 0.38, ease: EASE_OUT },
    transitionEnd: { filter: 'none' },
  },
  exit: leave,
};

const titleVariants: Variants = { ...cineReveal, exit: leave };
const titleReduced: Variants = { ...fade, exit: { opacity: 0, transition: { duration: 0.15 } } };

export function TitleCard(p: TitleCardProps) {
  const { entry, book, chapter, verses, reduced } = p;
  const navigate = useNavigate();
  const done = Boolean(entry.completedAt);
  const displayName = book.id === 'PSA' ? 'Psalm' : book.name;
  const verseCount = book.verses[chapter - 1] ?? 0;
  const excerpt = useMemo(() => (verses ? buildExcerpt(verses, { bookId: book.id }) : undefined), [verses, book.id]);
  const variants = reduced ? titleReduced : p.unveil ? unveilTitle : titleVariants;

  return (
    <section className={cx('today-hero', done && 'today-hero--done')} aria-labelledby="today-title">
      <motion.div className="today-label" variants={fadeUp}>
        <span className="today-label__rule" aria-hidden />
        <span className="eyebrow">{done ? 'Read today' : 'Today’s reading'}</span>
      </motion.div>

      <div className="today-titlebox">
        {p.unveil && !reduced && (
          <div className="today-sweep" aria-hidden>
            <span />
          </div>
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={entry.key} className="today-title" variants={variants} initial="hidden" animate="show" exit="exit">
            <h1 id="today-title" className="today-title__name" style={{ '--today-fit': fitEms(displayName) } as CSSProperties}>
              <span className="sr-only">Today’s reading: </span>
              {unbreakable(displayName)}
              <span className="sr-only"> {chapter}</span>
            </h1>
            <div className="today-title__row">
              <span className="today-title__num" aria-hidden>
                {chapter}
              </span>
              <dl className="today-meta">
                <div>
                  <dt className="sr-only">Section</dt>
                  <dd className="today-meta__group">{groupName(book)}</dd>
                </div>
                <div>
                  <dt className="sr-only">Length</dt>
                  <dd>{plural(verseCount, 'verse')}</dd>
                </div>
                <div>
                  <dt className="sr-only">Reading time</dt>
                  <dd>
                    {p.minutes ? (
                      `${p.minutes} min read`
                    ) : p.loading ? (
                      <span className="today-shimmer today-shimmer--word" aria-label="Loading reading time" />
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <MotionGlass className="today-card" sheen variants={fadeUp} radius="xl">
        {done ? (
          <Completed {...p} />
        ) : (
          <>
            <div className="today-quote" aria-live="polite" aria-busy={p.loading}>
              <AnimatePresence mode="wait" initial={false}>
                {excerpt ? (
                  <motion.blockquote key={`${entry.key}-q`} className="today-quote__block" exit={reduced ? { opacity: 0 } : leave}>
                    {reduced ? (
                      <p className="scripture--quote today-quote__text">{excerpt.text}</p>
                    ) : (
                      <SplitText
                        as="p"
                        className="scripture--quote today-quote__text"
                        text={excerpt.text}
                        each={Math.min(0.03, 0.8 / Math.max(1, excerpt.text.split(' ').length))}
                        delay={p.unveil ? 0.75 : 0.25}
                        replayKey={entry.key}
                      />
                    )}
                    <footer className="today-quote__cite">
                      {formatVerse(book.id, chapter, excerpt.fromVerse, excerpt.toVerse)}
                    </footer>
                  </motion.blockquote>
                ) : p.error ? (
                  <motion.div key="err" className="today-quote__error" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <span className="muted">The text could not be opened just now.</span>
                    <Button variant="ghost" size="sm" icon={<RotateCcw size={16} strokeWidth={1.7} />} onClick={p.onRetry}>
                      Try again
                    </Button>
                  </motion.div>
                ) : (
                  <motion.div key="load" className="today-quote__loading" exit={{ opacity: 0 }}>
                    <span className="sr-only">Loading the opening verses</span>
                    <span className="today-shimmer" />
                    <span className="today-shimmer" />
                    <span className="today-shimmer today-shimmer--short" />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <Button
              variant="primary"
              size="lg"
              block
              className="today-begin"
              icon={<BookOpen size={19} strokeWidth={1.7} />}
              onClick={() => navigate(to.read(book.id, chapter, { daily: true }))}
            >
              Begin reading
            </Button>

            <div className="today-draw">
              <Segmented
                label="Reading length"
                block
                value={p.length}
                onChange={p.onLength}
                options={LENGTHS.map((l) => ({ value: l.id, label: l.label, ariaLabel: `${l.name}: ${l.blurb.toLowerCase()}` }))}
              />
              <div className="today-draw__row">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Shuffle size={16} strokeWidth={1.7} />}
                  onClick={p.onReroll}
                  disabled={p.rerollsLeft <= 0}
                  aria-describedby="today-draw-note"
                >
                  Draw another
                </Button>
                <button type="button" className="today-pool" onClick={p.onOpenScope} aria-haspopup="dialog">
                  <Layers size={15} strokeWidth={1.7} aria-hidden />
                  <span>
                    Drawn from <strong>{p.scopeName}</strong>
                  </span>
                </button>
              </div>
              <p id="today-draw-note" className="today-draw__note ui-caption faint">
                {p.rerollsLeft > 0
                  ? `${plural(p.rerollsLeft, 'draw')} left today · ${plural(p.unread, 'chapter')} unread in this pool`
                  : `No draws left today. Tomorrow brings a new one · ${plural(p.unread, 'chapter')} unread`}
              </p>
            </div>
          </>
        )}
      </MotionGlass>
    </section>
  );
}

function Completed(p: TitleCardProps) {
  const { book, chapter, reflection } = p;
  const navigate = useNavigate();
  return (
    <div className="today-done">
      <div className="today-done__head">
        <motion.span className="today-seal" variants={pop} initial="hidden" animate="show" aria-hidden>
          <span className="today-seal__bloom" />
          <Check size={22} strokeWidth={1.8} />
        </motion.span>
        <div>
          <h2 className="display display--sm today-done__title">
            Today’s reading is <em>complete</em>
          </h2>
          {p.streakLine && <p className="muted today-done__streak">{p.streakLine}</p>}
        </div>
      </div>

      {reflection ? (
        <Link to={to.journalEntry(reflection.id)} className="today-reflection glass glass--subtle glass--interactive glass--flat">
          <span className="eyebrow eyebrow--muted">Your reflection</span>
          {reflection.title && <span className="today-reflection__title">{reflection.title}</span>}
          {reflection.body && <span className="today-reflection__body">{clip(reflection.body, 150)}</span>}
          <ChevronRight className="today-reflection__chev" size={18} strokeWidth={1.7} aria-hidden />
        </Link>
      ) : (
        <div className="today-invite">
          <p className="today-invite__q">What did you hear?</p>
          <div className="today-invite__actions">
            <Button
              variant="primary"
              icon={<PenLine size={17} strokeWidth={1.7} />}
              onClick={() => navigate(to.compose({ bookId: book.id, chapter, daily: true }))}
            >
              Write your reflection
            </Button>
            <Button
              variant="glass"
              icon={<Mic size={17} strokeWidth={1.7} />}
              onClick={() => navigate(to.compose({ bookId: book.id, chapter, daily: true, voice: true }))}
            >
              Speak it
            </Button>
          </div>
        </div>
      )}

      <Button
        variant="ghost"
        size="sm"
        className="today-again"
        icon={<RotateCcw size={16} strokeWidth={1.7} />}
        onClick={() => navigate(to.read(book.id, chapter))}
      >
        Read again
      </Button>
    </div>
  );
}
