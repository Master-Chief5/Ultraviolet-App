/**
 * /journal/new — the writing room. Write or speak what you heard; drafts save themselves.
 * ?book=JHN&chapter=3&v=16&ev=18&daily=1&kind=prayer&voice=1&edit=<id>
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, RefreshCw, X } from 'lucide-react';
import { Button, IconButton, Page, PageSection, Segmented, blurIn, toast } from '@/ui';
import { composeParams, to } from '@/app/routes';
import {
  draftKey,
  useJournal,
  wordCount,
  type EntryKind,
  type InputVia,
  type JournalEntry,
  type Mood,
  type PassageRef,
} from '@/store';
import { formatLongDate } from '@/lib/dates';
import { haptic } from '@/lib/platform';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import { composePiece, insertDictation } from './transcript';
import { useDictation } from './useDictation';
import { DictationDock } from './DictationDock';
import { MoodPicker, NotFound, PassageContext, TagInput } from './parts';
import { passageFromParams, refLabel, tagCounts } from './lib';
import { KIND_LABEL, pickPrompt, placeholderFor } from './prompts';
import './journal.css';

const KINDS: Array<{ value: EntryKind; label: string }> = [
  { value: 'reflection', label: 'Reflection' },
  { value: 'prayer', label: 'Prayer' },
  { value: 'note', label: 'Note' },
];

const AUTOSAVE_MS = 700;

export default function ComposePage() {
  const [sp] = useSearchParams();
  const params = useMemo(() => composeParams(sp), [sp]);
  const entry = useJournal((s) =>
    params.edit ? s.entries.find((e) => e.id === params.edit) : undefined,
  );
  const passage = useMemo(() => passageFromParams(params), [params]);

  if (params.edit && !entry) {
    return (
      <Page immersive dim={0.55} docTitle="Entry not found">
        <NotFound
          title="This entry is not here"
          text="It may have been deleted. Your other entries are safe in the journal."
        />
      </Page>
    );
  }
  if (passage === 'invalid') {
    return (
      <Page immersive dim={0.55} docTitle="Passage not found">
        <NotFound
          title="That passage could not be found"
          text="The link points to a book or chapter that does not exist. You can still write from the journal."
        />
      </Page>
    );
  }
  const ref = entry ? entry.ref : passage;
  const key = entry ? `edit.${entry.id}` : draftKey(ref);
  return (
    <Composer
      key={key}
      draftId={key}
      entry={entry}
      passage={ref}
      daily={entry ? entry.daily : !!params.daily}
      initialKind={params.kind ?? 'reflection'}
      voice={!!params.voice}
    />
  );
}

interface ComposerProps {
  draftId: string;
  entry?: JournalEntry;
  passage?: PassageRef;
  daily: boolean;
  initialKind: EntryKind;
  voice: boolean;
}

interface Fields {
  title: string;
  body: string;
  kind: EntryKind;
  mood?: Mood;
  tags: string[];
  prompt: string;
}

function viaOf(typed: boolean, spoken: boolean): InputVia {
  return spoken ? (typed ? 'mixed' : 'voice') : 'typed';
}

function Composer({ draftId, entry, passage, daily, initialKind, voice }: ComposerProps) {
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const add = useJournal((s) => s.add);
  const update = useJournal((s) => s.update);
  const saveDraft = useJournal((s) => s.saveDraft);
  const clearDraft = useJournal((s) => s.clearDraft);
  const entries = useJournal((s) => s.entries);
  const known = useMemo(() => tagCounts(entries), [entries]);
  const hasPassage = !!passage;

  // What the page starts from (the entry being edited, or a blank page) and any saved draft.
  const base = useMemo<Fields>(
    () =>
      entry
        ? {
            title: entry.title,
            body: entry.body,
            kind: entry.kind,
            mood: entry.mood,
            tags: entry.tags,
            prompt: entry.prompt ?? pickPrompt(entry.kind, hasPassage, Math.random),
          }
        : {
            title: '',
            body: '',
            kind: initialKind,
            tags: [],
            prompt: pickPrompt(initialKind, hasPassage, Math.random),
          },
    [],
  );
  const [restored] = useState(() => useJournal.getState().drafts[draftId]);
  const start: Fields = restored
    ? {
        title: restored.title,
        body: restored.body,
        kind: restored.kind,
        mood: restored.mood,
        tags: restored.tags,
        prompt: restored.prompt ?? base.prompt,
      }
    : base;

  const [title, setTitle] = useState(start.title);
  const [body, setBodyState] = useState(start.body);
  const [kind, setKind] = useState<EntryKind>(start.kind);
  const [mood, setMood] = useState<Mood | undefined>(start.mood);
  const [tags, setTags] = useState<string[]>(start.tags);
  const [prompt, setPrompt] = useState(start.prompt);
  const [armed, setArmed] = useState(voice);
  const [hint, setHint] = useState('');
  const [draftState, setDraftState] = useState<'idle' | 'saved'>(restored ? 'saved' : 'idle');
  const [kept, setKept] = useState(false);

  const bodyRef = useRef(start.body);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const selRef = useRef<{ start: number; end: number } | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const initialVia = restored?.via ?? entry?.via;
  const typedRef = useRef(initialVia === 'typed' ? !!start.body.trim() : initialVia === 'mixed');
  const spokenRef = useRef(initialVia === 'voice' || initialVia === 'mixed');
  const doneRef = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<Fields>(start);
  latest.current = { title, body, kind, mood, tags, prompt };

  const setBody = useCallback((v: string) => {
    bodyRef.current = v;
    setBodyState(v);
  }, []);

  // ── voice typing ──
  const onFinal = useCallback(
    (text: string) => {
      const cur = bodyRef.current;
      const ta = taRef.current;
      let a = cur.length;
      let b = cur.length;
      if (ta && document.activeElement === ta) {
        a = ta.selectionStart;
        b = ta.selectionEnd;
      } else if (selRef.current) {
        a = selRef.current.start;
        b = selRef.current.end;
      }
      const r = insertDictation(cur, a, b, text);
      if (r.text === cur) return;
      spokenRef.current = true;
      selRef.current = { start: r.caret, end: r.caret };
      pendingCaret.current = r.caret;
      setHint('');
      setBody(r.text);
    },
    [setBody],
  );
  const d = useDictation({ onFinal });

  useLayoutEffect(() => {
    const ta = taRef.current;
    const c = pendingCaret.current;
    if (ta && c !== null && document.activeElement === ta) ta.setSelectionRange(c, c);
    pendingCaret.current = null;
  }, [body]);

  // ── drafts ──
  const persist = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (doneRef.current) return;
    const f = latest.current;
    const changed =
      f.title !== base.title ||
      f.body !== base.body ||
      f.kind !== base.kind ||
      f.mood !== base.mood ||
      f.tags.join() !== base.tags.join();
    if (changed && (f.body.trim() || f.title.trim())) {
      saveDraft(draftId, { ...f, via: viaOf(typedRef.current, spokenRef.current) });
      setDraftState('saved');
    } else if (useJournal.getState().drafts[draftId]) {
      clearDraft(draftId);
      setDraftState('idle');
    }
  }, [base, clearDraft, draftId, saveDraft]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(persist, AUTOSAVE_MS);
  }, [title, body, kind, mood, tags, persist]);

  useEffect(() => {
    const flush = () => timer.current !== undefined && persist();
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (timer.current === undefined || doneRef.current) return;
      persist();
      e.preventDefault();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', beforeUnload);
      flush();
    };
  }, [persist]);

  // Tell the writer their unfinished words came back.
  const toasted = useRef(false);
  useEffect(() => {
    if (!restored || toasted.current) return;
    toasted.current = true;
    toast('Draft restored', {
      action: {
        label: 'Discard',
        onClick: () => {
          clearDraft(draftId);
          setTitle(base.title);
          setBody(base.body);
          setKind(base.kind);
          setMood(base.mood);
          setTags(base.tags);
          setPrompt(base.prompt);
          typedRef.current = entry?.via === 'typed' || entry?.via === 'mixed';
          spokenRef.current = entry?.via === 'voice' || entry?.via === 'mixed';
          window.clearTimeout(timer.current);
          timer.current = undefined;
          setDraftState('idle');
        },
      },
    });
  }, [restored, base, clearDraft, draftId, entry, setBody]);

  // ── actions ──
  const changeKind = (k: EntryKind) => {
    setKind(k);
    setPrompt((p) => pickPrompt(k, hasPassage, Math.random, p));
  };

  const close = () => {
    d.cancel(true);
    persist();
    if (useJournal.getState().drafts[draftId]) toast('Your draft is kept');
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(entry ? to.journalEntry(entry.id) : to.journal());
  };

  const save = () => {
    if (kept) return;
    d.cancel(true); // settle any words still being heard
    const text = bodyRef.current.trim();
    if (!text) {
      setHint('Write a few words first. Even one line is enough.');
      taRef.current?.focus();
      return;
    }
    doneRef.current = true;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    clearDraft(draftId);
    const via = viaOf(typedRef.current, spokenRef.current);
    const fields = { title: title.trim(), body: text, kind, mood, tags, prompt, via };
    let id: string;
    if (entry) {
      update(entry.id, fields);
      id = entry.id;
    } else {
      id = add({ ...fields, ref: passage, daily }).id;
    }
    haptic([10, 60, 18]);
    setKept(true);
    window.setTimeout(
      () => navigate(daily && !entry ? to.today() : to.journalEntry(id), { replace: true }),
      reduced ? 380 : 1050,
    );
  };

  // ── ghost of words still being heard ──
  const interim = d.snap.interim;
  const ta = taRef.current;
  const at =
    ta && document.activeElement === ta
      ? ta.selectionStart
      : (selRef.current?.start ?? body.length);
  const inline = interim && !body.slice(at).trim();
  const before = body.slice(0, at);
  const ghost = inline ? composePiece(before, interim) : '';
  const words = wordCount(body);
  const label = refLabel(passage);
  const heading = entry
    ? `Edit ${KIND_LABEL[kind].toLowerCase()}`
    : `New ${KIND_LABEL[kind].toLowerCase()}`;

  return (
    <Page immersive dim={0.55} width="wide" docTitle={heading} className="journal-compose">
      <PageSection as="header" className="journal-compose__bar">
        <IconButton
          label={entry ? 'Close without saving changes' : 'Close'}
          variant="glass"
          onClick={close}
        >
          <X strokeWidth={1.7} />
        </IconButton>
        <div className="journal-compose__where">
          <h1 className="sr-only">{heading}</h1>
          <span className="eyebrow">
            {label ? `${KIND_LABEL[kind]} · ${label}` : KIND_LABEL[kind]}
          </span>
          <span className="ui-caption" aria-live="polite">
            {draftState === 'saved' ? 'Draft saved on this device' : formatLongDate(new Date())}
          </span>
        </div>
        <Button
          variant="primary"
          onClick={save}
          icon={<Check aria-hidden strokeWidth={1.8} />}
          disabled={kept}
        >
          Save
        </Button>
      </PageSection>

      <PageSection className="journal-compose__grid">
        <div className="journal-compose__main">
          {passage && <PassageContext passage={passage} />}

          <div className="journal-prompt">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={prompt}
                className="journal-prompt__text"
                variants={blurIn}
                initial="hidden"
                animate="show"
                exit="exit"
                aria-live="polite"
              >
                {prompt}
              </motion.p>
            </AnimatePresence>
            <IconButton
              label="Another prompt"
              size="sm"
              onClick={() => setPrompt((p) => pickPrompt(kind, hasPassage, Math.random, p))}
            >
              <RefreshCw strokeWidth={1.7} />
            </IconButton>
          </div>

          <input
            className="journal-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="A title, if you like"
            aria-label="Title (optional)"
            maxLength={120}
            enterKeyHint="next"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                taRef.current?.focus();
              }
            }}
          />

          <div className="journal-page">
            <textarea
              ref={taRef}
              className="journal-page__input"
              value={body}
              placeholder={placeholderFor(kind)}
              aria-label={`Your ${KIND_LABEL[kind].toLowerCase()}`}
              aria-describedby={hint ? 'journal-hint' : undefined}
              onChange={(e) => {
                typedRef.current = true;
                setHint('');
                setBody(e.target.value);
              }}
              onSelect={(e) => {
                const t = e.currentTarget;
                selRef.current = { start: t.selectionStart, end: t.selectionEnd };
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  save();
                }
              }}
              rows={6}
              spellCheck
              autoCapitalize="sentences"
            />
            <div className="journal-page__mirror" aria-hidden>
              {inline ? (
                <>
                  <span className="journal-page__under">{before}</span>
                  <span className="journal-page__ghost">{ghost}</span>
                </>
              ) : (
                <span className="journal-page__under">{body}</span>
              )}{' '}
            </div>
          </div>
          {hint && (
            <p id="journal-hint" className="journal-hint" role="alert">
              {hint}
            </p>
          )}
        </div>

        <aside className="journal-compose__aside" aria-label="About this entry">
          <div className="journal-field">
            <span className="eyebrow eyebrow--muted" id="journal-kind-label">
              Kind
            </span>
            <Segmented
              label="Kind of entry"
              options={KINDS}
              value={kind}
              onChange={changeKind}
              block
            />
          </div>
          <div className="journal-field">
            <span className="eyebrow eyebrow--muted">How did it land?</span>
            <MoodPicker value={mood} onChange={setMood} />
          </div>
          <TagInput tags={tags} onChange={setTags} known={known} />
        </aside>
      </PageSection>

      <PageSection as="div" className="journal-compose__dockwrap">
        <DictationDock
          d={d}
          words={words}
          armed={armed}
          onDisarm={() => setArmed(false)}
          floatingInterim={!inline && interim ? interim : undefined}
          onUseKeyboard={() => taRef.current?.focus()}
        />
      </PageSection>

      <AnimatePresence>
        {kept && (
          <motion.div
            className="journal-kept"
            role="status"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <motion.span
              className="journal-kept__bloom"
              aria-hidden
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.p
              className="journal-kept__text display display--md"
              variants={blurIn}
              initial="hidden"
              animate="show"
            >
              <em>Kept.</em>
            </motion.p>
            <motion.p
              className="journal-kept__sub muted"
              variants={blurIn}
              initial="hidden"
              animate="show"
              transition={{ delay: 0.2 }}
            >
              {daily && !entry ? 'Today’s reflection is written.' : 'It is in your journal.'}
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>
    </Page>
  );
}
