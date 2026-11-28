import { memo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, Copy, Feather, Heart, TextSelect } from 'lucide-react';
import { DUR, EASE_OUT, Glass, MotionGlass, cx, toast } from '@/ui';
import { to } from '@/app/routes';
import { verseFromOrd, BOOKS } from '@/lib/canon';
import { verseTextByOrd, type TranslationData } from '@/lib/bible';
import { copyText, haptic } from '@/lib/platform';
import type { HitSource, SearchHit } from '@/search/types';
import { segmentText } from './lib/highlight';

export function readerLink(startOrd: number, endOrd: number): string {
  const a = verseFromOrd(startOrd);
  const b = verseFromOrd(endOrd);
  const sameChapter = a.bookIndex === b.bookIndex && a.chapter === b.chapter && endOrd > startOrd;
  return to.read(a.bookId, a.chapter, { verse: a.verse, endVerse: sameChapter ? b.verse : undefined });
}

export function composeLink(startOrd: number, endOrd: number): string {
  const a = verseFromOrd(startOrd);
  const b = verseFromOrd(endOrd);
  const sameChapter = a.bookIndex === b.bookIndex && a.chapter === b.chapter && endOrd > startOrd;
  return to.compose({ bookId: a.bookId, chapter: a.chapter, verse: a.verse, endVerse: sameChapter ? b.verse : undefined });
}

export async function copyPassage(text: string, ref: string, abbr: string) {
  const ok = await copyText(`“${text}”\n— ${ref} (${abbr})`);
  if (ok) toast.success('Copied');
  else toast.error('Could not copy');
}

/** Context verses around a range, inside the same chapter. */
function contextVerses(data: TranslationData, startOrd: number, endOrd: number, n = 2) {
  const a = verseFromOrd(startOrd);
  const b = verseFromOrd(endOrd);
  const before: Array<{ v: number; text: string }> = [];
  const after: Array<{ v: number; text: string }> = [];
  for (let i = n; i >= 1; i--) {
    const v = a.verse - i;
    if (v < 1) continue;
    const text = verseTextByOrd(data, startOrd - i);
    if (text) before.push({ v, text });
  }
  const last = BOOKS[b.bookIndex].verses[b.chapter - 1];
  for (let i = 1; i <= n; i++) {
    const v = b.verse + i;
    if (v > last) break;
    const text = verseTextByOrd(data, endOrd + i);
    if (text) after.push({ v, text });
  }
  return { before, after };
}

const SOURCE_LABEL: Record<HitSource, string> = { topic: 'Topic', words: 'Words', meaning: 'Meaning' };

export function Highlighted({ text, ranges }: { text: string; ranges?: SearchHit['highlights'] }) {
  return (
    <>
      {segmentText(text, ranges).map((s, i) => (s.mark ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
    </>
  );
}

interface Props {
  hit: SearchHit;
  abbr: string;
  saved: boolean;
  onToggleSave: (hit: SearchHit) => void;
  data?: TranslationData;
  /** stagger position when animating in, or -1 for no entrance animation */
  enterIndex: number;
  showSources?: boolean;
}

export const HitCard = memo(function HitCard({ hit, abbr, saved, onToggleSave, data, enterIndex, showSources = true }: Props) {
  const [ctx, setCtx] = useState(false);
  const context = ctx && data ? contextVerses(data, hit.startOrd, hit.endOrd) : undefined;
  const badges = showSources
    ? hit.sources.map((s) => (s === 'topic' && hit.topics[0] ? `Topic: “${hit.topics[0]}”` : SOURCE_LABEL[s]))
    : [];

  const body = (
    <>
      <header className="search-hit__head">
        <h3 className="search-hit__ref">
          <Link to={readerLink(hit.startOrd, hit.endOrd)}>{hit.ref}</Link>
        </h3>
        {badges.length > 0 && (
          <span className="search-hit__why">
            <span className="sr-only">Matched by </span>
            {badges.join(' · ')}
          </span>
        )}
      </header>
      <div className="search-hit__text scripture">
        <AnimatePresence initial={false}>
          {context && context.before.length > 0 && (
            <motion.p key="before" className="search-hit__ctx" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {context.before.map((c) => (
                <span key={c.v}>
                  <sup>{c.v}</sup>
                  {c.text}{' '}
                </span>
              ))}
            </motion.p>
          )}
        </AnimatePresence>
        <p className="search-hit__main">
          <Highlighted text={hit.text} ranges={hit.highlights} />
        </p>
        <AnimatePresence initial={false}>
          {context && context.after.length > 0 && (
            <motion.p key="after" className="search-hit__ctx" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {context.after.map((c) => (
                <span key={c.v}>
                  <sup>{c.v}</sup>
                  {c.text}{' '}
                </span>
              ))}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <div className="search-hit__actions">
        <Link className="search-act" to={readerLink(hit.startOrd, hit.endOrd)} aria-label={`Open ${hit.ref} in the reader`}>
          <BookOpen size={16} strokeWidth={1.7} aria-hidden />
          <span className="search-act__label">Open</span>
        </Link>
        <button
          type="button"
          className={cx('search-act', ctx && 'search-act--on')}
          aria-expanded={ctx}
          aria-label={ctx ? `Hide context around ${hit.ref}` : `Show context around ${hit.ref}`}
          onClick={() => setCtx((v) => !v)}
          disabled={!data}
        >
          <TextSelect size={16} strokeWidth={1.7} aria-hidden />
          <span className="search-act__label">Context</span>
        </button>
        <Link className="search-act" to={composeLink(hit.startOrd, hit.endOrd)} aria-label={`Reflect on ${hit.ref}`}>
          <Feather size={16} strokeWidth={1.7} aria-hidden />
          <span className="search-act__label">Reflect</span>
        </Link>
        <span className="grow" />
        <button
          type="button"
          className="search-act search-act--icon"
          aria-label={`Copy ${hit.ref}`}
          title="Copy"
          onClick={() => void copyPassage(hit.text, hit.ref, abbr)}
        >
          <Copy size={16} strokeWidth={1.7} aria-hidden />
        </button>
        <button
          type="button"
          className={cx('search-act search-act--icon', saved && 'search-act--saved')}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${hit.ref} from treasured` : `Treasure ${hit.ref}`}
          title={saved ? 'Treasured' : 'Treasure'}
          onClick={() => {
            haptic(8);
            onToggleSave(hit);
          }}
        >
          <Heart size={16} strokeWidth={1.7} fill={saved ? 'currentColor' : 'none'} aria-hidden />
        </button>
      </div>
    </>
  );

  if (enterIndex < 0) {
    return (
      <Glass as="article" className="search-hit" aria-label={hit.ref}>
        {body}
      </Glass>
    );
  }
  return (
    <MotionGlass
      as="article"
      className="search-hit"
      aria-label={hit.ref}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.slow, ease: EASE_OUT, delay: Math.min(enterIndex, 8) * 0.05 }}
    >
      {body}
    </MotionGlass>
  );
});
