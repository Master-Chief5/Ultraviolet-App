import { memo, useCallback, useMemo, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { Verse } from '@/lib/bible';
import type { SavedColor } from '@/store';
import { cx } from '@/ui';
import { inRange, paragraphs, type VerseRange } from '../lib/reading';

interface Props {
  verses: Verse[];
  poetry: boolean;
  verseNumbers: boolean;
  selection: VerseRange | null;
  pulse: VerseRange | null;
  marks: ReadonlyMap<number, SavedColor>;
  onTapVerse: (n: number) => void;
}

interface VerseProps {
  v: Verse;
  first: boolean;
  num: boolean;
  selected: boolean;
  pulse: boolean;
  mark?: SavedColor;
  focusable: boolean;
}

const VerseSpan = memo(function VerseSpan({ v, first, num, selected, pulse, mark, focusable }: VerseProps) {
  let body: ReactNode = v.text;
  if (first) {
    const m = /^(\S+(?:\s+\S+)?)(\s+)([\s\S]*)$/.exec(v.text);
    if (m) {
      body = (
        <>
          <span className="reader-lead">{m[1]}</span>
          {m[2]}
          {m[3]}
        </>
      );
    }
  }
  return (
    <span
      className={cx(
        'reader-verse',
        selected && 'is-selected',
        pulse && 'is-pulse',
        mark && `is-marked reader-mark--${mark}`,
      )}
      data-v={v.n}
      id={`v${v.n}`}
      role="button"
      tabIndex={focusable ? 0 : -1}
      aria-pressed={selected}
    >
      {num && (
        <sup className="reader-vnum" aria-hidden>
          {v.n}
        </sup>
      )}
      <span className="sr-only">{`Verse ${v.n}${mark ? ', treasured' : ''}. `}</span>
      {body}{' '}
    </span>
  );
});

/**
 * The chapter's text. Prose flows in paragraphs; poetry is set one verse per line.
 * One delegated click/key handler for the whole chapter keeps Psalm 119 light.
 * Keyboard: Tab reaches one verse (roving tabindex), ↑/↓ move between verses, Enter/Space select.
 */
export const ChapterText = memo(function ChapterText({ verses, poetry, verseNumbers, selection, pulse, marks, onTapVerse }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const focusN = selection?.start ?? verses[0]?.n;

  const paras = useMemo(
    () => (poetry ? verses.map((_, i) => [i]) : paragraphs(verses.map((v) => v.text))),
    [verses, poetry],
  );

  const verseFrom = (target: EventTarget | null): number | undefined => {
    const el = (target as HTMLElement | null)?.closest<HTMLElement>('[data-v]');
    return el ? Number(el.dataset.v) : undefined;
  };

  const onClick = useCallback(
    (e: MouseEvent) => {
      // let people select text to copy without toggling the verse
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 1) return;
      const n = verseFrom(e.target);
      if (n) onTapVerse(n);
    },
    [onTapVerse],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const n = verseFrom(e.target);
      if (!n) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onTapVerse(n);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const i = verses.findIndex((v) => v.n === n);
        const next = verses[i + (e.key === 'ArrowDown' ? 1 : -1)];
        if (!next) return;
        e.preventDefault();
        const el = rootRef.current?.querySelector<HTMLElement>(`[data-v="${next.n}"]`);
        if (el) {
          rootRef.current?.querySelectorAll('[data-v][tabindex="0"]').forEach((x) => x.setAttribute('tabindex', '-1'));
          el.setAttribute('tabindex', '0');
          el.focus();
        }
      }
    },
    [onTapVerse, verses],
  );

  return (
    <div
      ref={rootRef}
      className={cx('scripture', 'reader-text', poetry ? 'reader-text--poetry' : 'reader-text--prose')}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {paras.map((idxs, pi) => (
        <p key={pi} className={poetry ? 'reader-line' : 'reader-para'}>
          {idxs.map((i) => {
            const v = verses[i];
            return (
              <VerseSpan
                key={v.n}
                v={v}
                first={i === 0}
                num={verseNumbers}
                selected={inRange(selection, v.n)}
                pulse={inRange(pulse, v.n)}
                mark={marks.get(v.n)}
                focusable={v.n === focusN}
              />
            );
          })}
        </p>
      ))}
    </div>
  );
});
