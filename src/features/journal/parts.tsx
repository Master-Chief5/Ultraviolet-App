/** Small pieces shared by the journal screens. */
import { memo, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, ChevronDown, ExternalLink, Mic, Pin, RotateCw, X } from 'lucide-react';
import { Button, Chip, Glass, Loader, cx, fadeUp } from '@/ui';
import { useChapter } from '@/hooks/useBible';
import { formatRelativeDay, formatTime } from '@/lib/dates';
import { to } from '@/app/routes';
import { MOODS, type JournalEntry, type Mood, type PassageRef } from '@/store';
import { cardText, moodInfo, normalizeTag, refLabel, suggestTags } from './lib';
import { KIND_LABEL } from './prompts';

// ───────────────────────────── passage context ─────────────────────────────

const PREVIEW_VERSES = 4;

/** The passage being written about: a chip that opens to its text, to look back while writing. */
export function PassageContext({
  passage,
  defaultOpen = false,
}: {
  passage: PassageRef;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [all, setAll] = useState(false);
  const panelId = useId();
  const chapter = useChapter(passage.bookId, passage.chapter);
  const label = refLabel(passage) ?? '';

  const verses = useMemo(() => {
    const list = (chapter.data?.verses ?? []).filter((v) => v.text);
    if (passage.verse) {
      const end =
        passage.endVerse && passage.endVerse >= passage.verse ? passage.endVerse : passage.verse;
      return { shown: list.filter((v) => v.n >= passage.verse! && v.n <= end), more: 0 };
    }
    return all
      ? { shown: list, more: 0 }
      : { shown: list.slice(0, PREVIEW_VERSES), more: Math.max(0, list.length - PREVIEW_VERSES) };
  }, [chapter.data, passage.verse, passage.endVerse, all]);

  return (
    <div className="journal-passage">
      <button
        type="button"
        className={cx('journal-passage__chip', open && 'is-open')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <BookOpen aria-hidden strokeWidth={1.7} />
        <span>{label}</span>
        <ChevronDown aria-hidden strokeWidth={1.7} className="journal-passage__chev" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panelId}
            key="panel"
            className="journal-passage__panel glass glass--subtle"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.16 } }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          >
            {chapter.error ? (
              <div className="journal-passage__state" role="alert">
                <p className="muted">The passage could not be loaded.</p>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RotateCw aria-hidden />}
                  onClick={chapter.retry}
                >
                  Try again
                </Button>
              </div>
            ) : chapter.loading || !chapter.data ? (
              <Loader label="Opening the passage" />
            ) : verses.shown.length === 0 ? (
              <p className="muted journal-passage__state">
                This passage has no text in your translation.
              </p>
            ) : (
              <>
                <p className="journal-passage__text">
                  {verses.shown.map((v) => (
                    <span key={v.n}>
                      <sup className="journal-passage__n">{v.n}</sup>
                      {v.text}{' '}
                    </span>
                  ))}
                </p>
                <div className="journal-passage__foot">
                  {verses.more > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
                      Show more
                    </Button>
                  )}
                  <Link
                    className="journal-link"
                    to={to.read(passage.bookId, passage.chapter, {
                      verse: passage.verse,
                      endVerse: passage.endVerse,
                    })}
                  >
                    Open in the reader <ExternalLink aria-hidden strokeWidth={1.7} />
                  </Link>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ───────────────────────────── mood ─────────────────────────────

export function MoodPicker({
  value,
  onChange,
}: {
  value?: Mood;
  onChange: (m: Mood | undefined) => void;
}) {
  return (
    <div className="journal-chips" role="group" aria-label="How did it land?">
      {MOODS.map((m) => (
        <Chip
          key={m.id}
          selected={value === m.id}
          onClick={() => onChange(value === m.id ? undefined : m.id)}
        >
          <span aria-hidden>{m.emoji}</span>
          {m.label}
        </Chip>
      ))}
    </div>
  );
}

export function MoodMark({ mood, withLabel }: { mood?: Mood; withLabel?: boolean }) {
  const m = moodInfo(mood);
  if (!m) return null;
  return (
    <span className="journal-mood" title={m.label}>
      <span aria-hidden>{m.emoji}</span>
      {withLabel ? <span>{m.label}</span> : <span className="sr-only">{m.label}</span>}
    </span>
  );
}

// ───────────────────────────── tags ─────────────────────────────

export function TagInput({
  tags,
  onChange,
  known,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  known: ReadonlyArray<{ tag: string }>;
}) {
  const [text, setText] = useState('');
  const inputId = useId();
  const suggestions = useMemo(() => suggestTags(known, text, tags, 6), [known, text, tags]);

  const add = (raw: string) => {
    const parts = raw.split(',').map(normalizeTag).filter(Boolean);
    if (!parts.length) return;
    onChange([...new Set([...tags, ...parts])].slice(0, 12));
    setText('');
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(text);
    } else if (e.key === 'Backspace' && !text && tags.length) {
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div className="journal-tags">
      <label htmlFor={inputId} className="eyebrow eyebrow--muted">
        Tags
      </label>
      <div className="journal-tags__box">
        {tags.map((t) => (
          <span key={t} className="ui-chip ui-chip--sm journal-tags__tag">
            #{t}
            <button
              type="button"
              className="journal-tags__remove"
              aria-label={`Remove tag ${t}`}
              onClick={() => onChange(tags.filter((x) => x !== t))}
            >
              <X aria-hidden strokeWidth={1.8} />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          className="journal-tags__input"
          value={text}
          placeholder={tags.length ? 'Add another' : 'hope, grief, gratitude…'}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(',')) add(v);
            else setText(v);
          }}
          onKeyDown={onKey}
          onBlur={() => text.trim() && add(text)}
          enterKeyHint="done"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      {suggestions.length > 0 && (
        <div
          className="journal-chips journal-chips--small"
          aria-label="Suggested tags"
          role="group"
        >
          {suggestions.map((s) => (
            <Chip key={s} size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)}>
              #{s}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── entry card ─────────────────────────────

/** One entry in the timeline. Plain elements (no motion component) so long lists stay light. */
export const EntryCard = memo(function EntryCard({
  entry,
  today,
}: {
  entry: JournalEntry;
  today: string;
}) {
  const { heading, excerpt } = cardText(entry, 220);
  const ref = refLabel(entry.ref, { short: false });
  return (
    <Link to={to.journalEntry(entry.id)} className="journal-card glass glass--interactive">
      <span className="journal-card__meta">
        <span className="journal-card__date">
          {formatRelativeDay(entry.day, today)} · {formatTime(entry.createdAt)}
        </span>
        {entry.kind !== 'reflection' && (
          <span className="journal-card__kind">{KIND_LABEL[entry.kind]}</span>
        )}
        <span className="grow" />
        {entry.pinned && (
          <Pin aria-label="Pinned" className="journal-card__icon" strokeWidth={1.7} />
        )}
        {entry.via !== 'typed' && (
          <Mic aria-label="Spoken" className="journal-card__icon" strokeWidth={1.7} />
        )}
        <MoodMark mood={entry.mood} />
      </span>
      <span className="journal-card__title">{heading}</span>
      {excerpt && <span className="journal-card__excerpt">{excerpt}</span>}
      {(ref || entry.tags.length > 0) && (
        <span className="journal-card__foot">
          {ref && (
            <span className="journal-card__ref">
              <BookOpen aria-hidden strokeWidth={1.7} />
              {ref}
            </span>
          )}
          {entry.tags.slice(0, 4).map((t) => (
            <span key={t} className="journal-card__tag">
              #{t}
            </span>
          ))}
        </span>
      )}
    </Link>
  );
});

// ───────────────────────────── not found ─────────────────────────────

export function NotFound({ title, text }: { title: string; text: string }) {
  return (
    <motion.div variants={fadeUp} className="journal-notfound">
      <Glass pad="40px 24px" className="center">
        <p className="eyebrow eyebrow--muted">Nothing here</p>
        <h1 className="display display--sm">{title}</h1>
        <p className="muted">{text}</p>
        <div className="row row--wrap center journal-notfound__actions">
          <Link className="ui-btn ui-btn--primary" to={to.journal()}>
            Back to the journal
          </Link>
          <Link className="ui-btn ui-btn--ghost" to={to.today()}>
            Today
          </Link>
        </div>
      </Glass>
    </motion.div>
  );
}
