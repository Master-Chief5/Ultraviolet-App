import { memo, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Bookmark, Copy, PencilLine, RotateCcw, Share2, Trash2 } from 'lucide-react';
import { to } from '@/app/routes';
import { formatOrd, verseFromOrd } from '@/lib/canon';
import { passageText, translationInfo, type TranslationData } from '@/lib/bible';
import { formatShortDate } from '@/lib/dates';
import { copyText, shareText } from '@/lib/platform';
import { useTranslation } from '@/hooks/useBible';
import { useSaved, useSettings, type SavedColor, type SavedVerse } from '@/store';
import { Button, Chip, EmptyState, Glass, IconButton, Page, PageSection, Sheet, toast, cx } from '@/ui';
import { SAVED_COLORS } from './lib/marks';
import { formatQuote } from './lib/reading';
import './saved.css';

type Filter = 'all' | SavedColor;
const ANIMATE_FIRST = 8;

export default function SavedPage() {
  const navigate = useNavigate();
  const verses = useSaved((s) => s.verses);
  const tid = useSettings((s) => s.translation);
  const { data, loading, error, retry } = useTranslation();
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<SavedVerse | null>(null);

  const sorted = useMemo(() => [...verses].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [verses]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const v of verses) c[v.color] = (c[v.color] ?? 0) + 1;
    return c;
  }, [verses]);
  const shown = filter === 'all' ? sorted : sorted.filter((v) => v.color === filter);

  return (
    <Page
      eyebrow="Your treasury"
      title={
        <>
          Treasured <em>verses</em>
        </>
      }
      docTitle="Treasured verses"
      actions={
        <Button variant="ghost" size="sm" icon={<BookOpen />} onClick={() => navigate(to.bible())}>
          Bible
        </Button>
      }
    >
      {verses.length === 0 ? (
        <PageSection>
          <Glass pad={28}>
            <EmptyState
              icon={<Bookmark strokeWidth={1.6} />}
              title="Nothing treasured yet"
              action={
                <Button variant="primary" onClick={() => navigate(to.bible())}>
                  Open the Bible
                </Button>
              }
            >
              While reading, tap a verse (tap another to make it a passage), then choose Treasure. It will be kept here,
              with room for a note.
            </EmptyState>
          </Glass>
        </PageSection>
      ) : (
        <>
          <PageSection className="reader-saved-filter" aria-label="Filter by colour">
            <div className="row row--wrap" role="group" aria-label="Colour">
              <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>
                All <span className="faint tabular">{verses.length}</span>
              </Chip>
              {SAVED_COLORS.map((c) => (
                <Chip
                  key={c.id}
                  selected={filter === c.id}
                  onClick={() => setFilter(filter === c.id ? 'all' : c.id)}
                  icon={<span className={`reader-saved-dot reader-saved-dot--${c.id}`} aria-hidden />}
                  disabled={!counts[c.id] && filter !== c.id}
                >
                  {c.name} <span className="faint tabular">{counts[c.id] ?? 0}</span>
                </Chip>
              ))}
            </div>
          </PageSection>

          <PageSection aria-label="Treasured verses">
            <div aria-live="polite" className="sr-only">
              {loading ? 'Loading verse text' : ''}
            </div>
            {error && (
              <Glass pad={18} className="row row--between reader-saved-err">
                <span className="muted">The {translationInfo(tid).name} could not be opened.</span>
                <Button variant="outline" size="sm" icon={<RotateCcw />} onClick={retry}>
                  Try again
                </Button>
              </Glass>
            )}
            {shown.length === 0 ? (
              <p className="muted reader-saved-none">No verses with this colour.</p>
            ) : (
              <ul className="reader-saved-list">
                {shown.map((v, i) => (
                  <SavedCard key={v.id} v={v} data={data} loading={loading} index={i < ANIMATE_FIRST ? i : -1} onEdit={setEditing} />
                ))}
              </ul>
            )}
          </PageSection>
        </>
      )}

      <NoteSheet item={editing} onClose={() => setEditing(null)} />
    </Page>
  );
}

const SavedCard = memo(function SavedCard({
  v,
  data,
  loading,
  index,
  onEdit,
}: {
  v: SavedVerse;
  data: TranslationData | undefined;
  loading: boolean;
  index: number;
  onEdit: (v: SavedVerse) => void;
}) {
  const navigate = useNavigate();
  const update = useSaved((s) => s.update);
  const remove = useSaved((s) => s.remove);
  const restore = useSaved((s) => s.restore);
  const ref = formatOrd(v.startOrd, v.endOrd);
  const text = data ? passageText(data, v.startOrd, v.endOrd) : '';
  const abbr = data?.abbr ?? '';

  const open = () => {
    const a = verseFromOrd(v.startOrd);
    const b = verseFromOrd(v.endOrd);
    const same = a.bookIndex === b.bookIndex && a.chapter === b.chapter;
    navigate(to.read(a.bookId, a.chapter, { verse: a.verse, endVerse: same && b.verse > a.verse ? b.verse : undefined }));
  };
  const onRemove = () => {
    const gone = remove(v.id);
    if (gone) toast(`${ref} removed`, { action: { label: 'Undo', onClick: () => restore(gone) } });
  };
  const onCopy = async () => {
    if (!text) return;
    if (await copyText(formatQuote(text, ref, abbr))) toast.success('Copied');
    else toast.error('Could not copy');
  };
  const onShare = async () => {
    if (!text) return;
    const r = await shareText({ title: ref, text: formatQuote(text, ref, abbr) });
    if (r === 'copied') toast.success('Copied to share');
    else if (r === 'failed') toast.error('Could not share');
  };

  return (
    <li
      className={cx('glass reader-saved-card', `reader-saved-card--${v.color}`, index >= 0 && 'reader-saved-card--enter')}
      style={index >= 0 ? ({ '--i': index } as CSSProperties) : undefined}
    >
      <div className="reader-saved-card__head">
        <h2 className="reader-saved-card__ref">
          <button type="button" onClick={open} className="reader-saved-card__open">
            {ref}
          </button>
        </h2>
        <span className="ui-caption faint">{formatShortDate(new Date(v.createdAt))}</span>
      </div>
      <blockquote className="scripture scripture--quote reader-saved-card__text">
        {text || (loading ? <span className="faint">…</span> : <span className="faint">Text unavailable</span>)}
      </blockquote>
      {v.note && (
        <p className="reader-saved-card__note">
          <span className="sr-only">Note: </span>
          {v.note}
        </p>
      )}
      <div className="reader-saved-card__foot">
        <div className="reader-saved-swatches" role="radiogroup" aria-label={`Colour for ${ref}`}>
          {SAVED_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={v.color === c.id}
              aria-label={c.name}
              title={c.name}
              className={cx('reader-saved-swatch', v.color === c.id && 'is-on')}
              onClick={() => update(v.id, { color: c.id })}
            >
              <span className={`reader-saved-dot reader-saved-dot--${c.id}`} aria-hidden />
            </button>
          ))}
        </div>
        <div className="reader-saved-card__actions">
          <IconButton label={v.note ? 'Edit note' : 'Add a note'} size="sm" onClick={() => onEdit(v)}>
            <PencilLine strokeWidth={1.7} />
          </IconButton>
          <IconButton label="Copy" size="sm" onClick={onCopy} disabled={!text}>
            <Copy strokeWidth={1.7} />
          </IconButton>
          <IconButton label="Share" size="sm" onClick={onShare} disabled={!text}>
            <Share2 strokeWidth={1.7} />
          </IconButton>
          <IconButton label="Open in reader" size="sm" onClick={open}>
            <BookOpen strokeWidth={1.7} />
          </IconButton>
          <IconButton label="Remove" size="sm" onClick={onRemove}>
            <Trash2 strokeWidth={1.7} />
          </IconButton>
        </div>
      </div>
    </li>
  );
});

function NoteSheet({ item, onClose }: { item: SavedVerse | null; onClose: () => void }) {
  const update = useSaved((s) => s.update);
  const [draft, setDraft] = useState('');
  const [forId, setForId] = useState<string | null>(null);
  if (item && forId !== item.id) {
    setForId(item.id);
    setDraft(item.note ?? '');
  }
  const save = () => {
    if (!item) return;
    update(item.id, { note: draft.trim() || undefined });
    toast.success(draft.trim() ? 'Note saved' : 'Note removed');
    onClose();
  };
  return (
    <Sheet
      open={!!item}
      onClose={() => {
        setForId(null);
        onClose();
      }}
      title={item ? `Note · ${formatOrd(item.startOrd, item.endOrd)}` : 'Note'}
      width={520}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Save note
          </Button>
        </div>
      }
    >
      <label className="sr-only" htmlFor="reader-saved-note">
        Note
      </label>
      <textarea
        id="reader-saved-note"
        className="field reader-saved-notefield"
        rows={4}
        maxLength={280}
        placeholder="Why does this verse matter to you?"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        data-autofocus
      />
      <p className="ui-caption faint tabular" style={{ textAlign: 'right', marginTop: 6 }}>
        {draft.length}/280
      </p>
    </Sheet>
  );
}
