/** /journal/:id — one entry, set for reading. */
import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Mic,
  Pencil,
  Pin,
  PinOff,
  Share2,
  Trash2,
} from 'lucide-react';
import { Button, IconButton, MotionGlass, Page, PageSection, blurIn, fadeUp, toast } from '@/ui';
import { to } from '@/app/routes';
import { useJournal } from '@/store';
import { copyText, haptic, shareText } from '@/lib/platform';
import { formatLongDate, formatTime } from '@/lib/dates';
import { cardText, entryToText, neighbours, paragraphs, refLabel } from './lib';
import { MoodMark, NotFound } from './parts';
import { KIND_LABEL } from './prompts';
import './journal.css';

export default function EntryPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const entry = useJournal((s) => s.entries.find((e) => e.id === id));
  const entries = useJournal((s) => s.entries);
  const update = useJournal((s) => s.update);
  const remove = useJournal((s) => s.remove);
  const restore = useJournal((s) => s.restore);
  const near = useMemo(() => neighbours(entries, id), [entries, id]);
  const paras = useMemo(() => (entry ? paragraphs(entry.body) : []), [entry]);

  if (!entry) {
    return (
      <Page docTitle="Entry not found" dim={0.3}>
        <NotFound
          title="This entry is not here"
          text="It may have been deleted, or the link is from another device."
        />
      </Page>
    );
  }

  const ref = refLabel(entry.ref);
  const heading = entry.title.trim();
  const when = new Date(entry.createdAt);

  const onDelete = () => {
    const removed = remove(entry.id);
    if (!removed) return;
    haptic(14);
    toast('Entry deleted', { action: { label: 'Undo', onClick: () => restore(removed) } });
    navigate(to.journal(), { replace: true });
  };

  const onCopy = async () => {
    if (await copyText(entryToText(entry))) toast.success('Copied to the clipboard');
    else toast.error('Could not copy this entry');
  };

  const onShare = async () => {
    const r = await shareText({
      title: heading || cardText(entry).heading,
      text: entryToText(entry),
    });
    if (r === 'copied') toast.success('Copied to the clipboard');
    else if (r === 'failed') toast.error('Could not share this entry');
  };

  const togglePin = () => {
    update(entry.id, { pinned: !entry.pinned });
    haptic(8);
    toast(entry.pinned ? 'Unpinned' : 'Pinned to the top of your journal');
  };

  return (
    <Page docTitle={heading || 'Journal entry'} dim={0.4} className="journal-entry">
      <PageSection as="nav" className="journal-entry__top" aria-label="Entry">
        <Link to={to.journal()} className="ui-btn ui-btn--ghost ui-btn--sm journal-entry__back">
          <ArrowLeft aria-hidden strokeWidth={1.7} />
          Journal
        </Link>
        <div className="row">
          <IconButton
            label={entry.pinned ? 'Unpin' : 'Pin'}
            active={entry.pinned}
            onClick={togglePin}
          >
            {entry.pinned ? <PinOff strokeWidth={1.7} /> : <Pin strokeWidth={1.7} />}
          </IconButton>
          <IconButton label="Copy" onClick={onCopy}>
            <Copy strokeWidth={1.7} />
          </IconButton>
          <IconButton label="Share" onClick={onShare}>
            <Share2 strokeWidth={1.7} />
          </IconButton>
        </div>
      </PageSection>

      <header className="journal-entry__head">
        <motion.p className="eyebrow" variants={blurIn}>
          {formatLongDate(when)} · {formatTime(entry.createdAt)}
          {entry.kind !== 'reflection' && ` · ${KIND_LABEL[entry.kind]}`}
        </motion.p>
        <motion.h1 className="display display--md journal-entry__title" variants={blurIn}>
          {heading || <em>{cardText(entry).heading}</em>}
        </motion.h1>
        {(ref || entry.mood || entry.via !== 'typed') && (
          <motion.div className="row row--wrap journal-entry__marks" variants={fadeUp}>
            {ref && entry.ref && (
              <Link
                className="journal-passage__chip"
                to={to.read(entry.ref.bookId, entry.ref.chapter, {
                  verse: entry.ref.verse,
                  endVerse: entry.ref.endVerse,
                })}
              >
                <BookOpen aria-hidden strokeWidth={1.7} />
                <span>{ref}</span>
              </Link>
            )}
            <MoodMark mood={entry.mood} withLabel />
            {entry.via !== 'typed' && (
              <span className="journal-mood">
                <Mic aria-hidden strokeWidth={1.7} />
                {entry.via === 'voice' ? 'Spoken' : 'Spoken and typed'}
              </span>
            )}
          </motion.div>
        )}
      </header>

      <MotionGlass
        as="article"
        className="journal-entry__body"
        pad="clamp(22px, 5vw, 40px)"
        variants={fadeUp}
        sheen
      >
        {entry.prompt && <p className="journal-entry__prompt">{entry.prompt}</p>}
        <div className="scripture journal-entry__text">
          {paras.map((lines, i) => (
            <p key={i}>
              {lines.map((l, j) => (
                <span key={j}>
                  {j > 0 && <br />}
                  {l}
                </span>
              ))}
            </p>
          ))}
        </div>
        {entry.tags.length > 0 && (
          <ul className="journal-entry__tags" aria-label="Tags">
            {entry.tags.map((t) => (
              <li key={t}>
                <Link
                  className="ui-chip ui-chip--sm"
                  to={`${to.journal()}?tag=${encodeURIComponent(t)}`}
                >
                  #{t}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </MotionGlass>

      <PageSection className="journal-entry__actions" aria-label="Actions">
        <Button
          variant="glass"
          icon={<Pencil aria-hidden strokeWidth={1.7} />}
          onClick={() => navigate(to.compose({ edit: entry.id }))}
        >
          Edit
        </Button>
        <Button
          variant="ghost"
          className="journal-danger"
          icon={<Trash2 aria-hidden strokeWidth={1.7} />}
          onClick={onDelete}
        >
          Delete
        </Button>
      </PageSection>

      {(near.older || near.newer) && (
        <PageSection as="nav" className="journal-entry__nav" aria-label="More entries">
          {near.newer ? (
            <Link
              to={to.journalEntry(near.newer.id)}
              className="journal-entry__navlink glass glass--subtle glass--interactive"
            >
              <span className="ui-caption">
                <ChevronLeft aria-hidden strokeWidth={1.7} /> Newer
              </span>
              <span className="journal-entry__navtitle">{cardText(near.newer).heading}</span>
            </Link>
          ) : (
            <span />
          )}
          {near.older ? (
            <Link
              to={to.journalEntry(near.older.id)}
              className="journal-entry__navlink journal-entry__navlink--older glass glass--subtle glass--interactive"
            >
              <span className="ui-caption">
                Older <ChevronRight aria-hidden strokeWidth={1.7} />
              </span>
              <span className="journal-entry__navtitle">{cardText(near.older).heading}</span>
            </Link>
          ) : (
            <span />
          )}
        </PageSection>
      )}
    </Page>
  );
}
