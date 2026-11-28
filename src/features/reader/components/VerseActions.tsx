import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { BookmarkCheck, Bookmark, Copy, Feather, Link2, Share2, X } from 'lucide-react';
import { passageText, verseTextByOrd, type TranslationData } from '@/lib/bible';
import { formatOrd } from '@/lib/canon';
import { loadXrefs, type CrossRef } from '@/lib/xrefs';
import { Button, Loader, Sheet, SPRING_SNAPPY } from '@/ui';

interface BarProps {
  open: boolean;
  label: string;
  saved: boolean;
  onTreasure: () => void;
  onCopy: () => void;
  onShare: () => void;
  onReflect: () => void;
  onRelated: () => void;
  onClear: () => void;
}

/** Floating glass action bar for the current verse selection (portalled, so `fixed` is never trapped). */
export function VerseActionBar({ open, label, saved, onTreasure, onCopy, onShare, onReflect, onRelated, onClear }: BarProps) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="bar"
          className="glass glass--strong reader-actions"
          role="toolbar"
          aria-label={`Actions for ${label}`}
          initial={{ opacity: 0, y: 28, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.97, transition: { duration: 0.18 } }}
          transition={SPRING_SNAPPY}
        >
          <div className="reader-actions__head">
            <span className="reader-actions__ref" aria-live="polite">
              {label}
            </span>
            <button type="button" className="reader-actions__close" aria-label="Clear selection" onClick={onClear}>
              <X size={16} strokeWidth={1.8} aria-hidden />
            </button>
          </div>
          <div className="reader-actions__row">
            <ActionBtn icon={saved ? <BookmarkCheck /> : <Bookmark />} label={saved ? 'Treasured' : 'Treasure'} onClick={onTreasure} active={saved} />
            <ActionBtn icon={<Copy />} label="Copy" onClick={onCopy} />
            <ActionBtn icon={<Share2 />} label="Share" onClick={onShare} />
            <ActionBtn icon={<Feather />} label="Reflect" onClick={onReflect} />
            <ActionBtn icon={<Link2 />} label="Related" onClick={onRelated} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function ActionBtn({ icon, label, onClick, active }: { icon: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" className={active ? 'reader-actions__btn is-active' : 'reader-actions__btn'} onClick={onClick} aria-pressed={active === undefined ? undefined : active}>
      <span className="reader-actions__icon" aria-hidden>
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

interface RelatedProps {
  open: boolean;
  onClose: () => void;
  /** Verse ordinal range of the selection */
  startOrd: number;
  endOrd: number;
  translation: TranslationData;
  onOpen: (ref: CrossRef) => void;
}

const MAX_REFS = 24;

/** Cross references (Treasury of Scripture Knowledge via OpenBible.info) for the selection. */
export function RelatedSheet({ open, onClose, startOrd, endOrd, translation, onOpen }: RelatedProps) {
  const [state, setState] = useState<{ refs?: CrossRef[]; error?: boolean }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setState({});
    loadXrefs().then(
      (idx) => {
        if (!alive) return;
        const seen = new Set<string>();
        const refs: CrossRef[] = [];
        for (let o = startOrd; o <= endOrd && refs.length < MAX_REFS; o++) {
          for (const r of idx.refs(o)) {
            const k = `${r.startOrd}-${r.endOrd}`;
            if (seen.has(k) || (r.startOrd >= startOrd && r.endOrd <= endOrd)) continue;
            seen.add(k);
            refs.push(r);
            if (refs.length >= MAX_REFS) break;
          }
        }
        setState({ refs });
      },
      () => alive && setState({ error: true }),
    );
    return () => {
      alive = false;
    };
  }, [open, startOrd, endOrd, attempt]);

  return (
    <Sheet open={open} onClose={onClose} title={`Related to ${formatOrd(startOrd, endOrd)}`} width={600}>
      <div aria-live="polite">
        {state.error ? (
          <div className="stack center reader-related__msg">
            <p className="muted">Cross references could not be opened.</p>
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : !state.refs ? (
          <Loader label="Finding related passages" />
        ) : state.refs.length === 0 ? (
          <p className="muted reader-related__msg">No cross references for this passage.</p>
        ) : (
          <ul className="reader-related">
            {state.refs.map((r) => {
              const end = Math.min(r.endOrd, r.startOrd + 3);
              const text = r.endOrd > r.startOrd ? passageText(translation, r.startOrd, end) : verseTextByOrd(translation, r.startOrd);
              return (
                <li key={`${r.startOrd}-${r.endOrd}`}>
                  <button type="button" className="reader-related__item" onClick={() => onOpen(r)}>
                    <span className="reader-related__ref">{formatOrd(r.startOrd, r.endOrd)}</span>
                    <span className="scripture reader-related__text">
                      {text}
                      {end < r.endOrd ? ' …' : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

