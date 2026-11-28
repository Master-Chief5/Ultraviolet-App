import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CircleHelp, SlidersHorizontal, X } from 'lucide-react';
import { Button, Chip, IconButton, Page, PageSection, Segmented, cx, toast } from '@/ui';
import { useSettings, useSaved } from '@/store';
import { useTranslation } from '@/hooks/useBible';
import { useMediaQuery, useReducedMotionPref } from '@/hooks/useMotionPref';
import { BOOKS, GROUPS, type BookGroup } from '@/lib/canon';
import { TRANSLATIONS, translationInfo, type TranslationId } from '@/lib/bible';
import { getSearchClient } from '@/search/client';
import type { SearchHit, SearchMode, Suggestion } from '@/search/types';
import { SearchField, type SearchFieldHandle } from './SearchField';
import { Discovery } from './Discovery';
import { Distribution, ErrorCard, HitList, NoResults, PassageCard, Skeletons, TopicRow } from './Results';
import { TopicView } from './TopicView';
import { FiltersSheet, TipsSheet } from './Sheets';
import { useEngineStatus, useFeaturedTopics, useRecentSearches, useSearchResults, useTopic } from './hooks';
import { MODE_INFO } from './lib/discovery';
import { describeStatus } from './lib/status';
import { clearFilters, hasFilters, parseSearchState, toSearchParams, type SearchState } from './lib/url';
import './search.css';

const DEBOUNCE_MS = 220;
const MODES: SearchMode[] = ['smart', 'all', 'any', 'phrase'];

export default function SearchPage() {
  const [sp, setSp] = useSearchParams();
  const state = useMemo(() => parseSearchState(sp), [sp]);
  const translation = useSettings((s) => s.translation);
  const semantic = useSettings((s) => s.semanticSearch);
  const updateSettings = useSettings((s) => s.update);
  const savedVerses = useSaved((s) => s.verses);
  const toggleSaved = useSaved((s) => s.toggle);
  const reduced = useReducedMotionPref();
  const wide = useMediaQuery('(min-width: 900px)');
  const narrow = useMediaQuery('(max-width: 479px)');
  const desktopPointer = useMediaQuery('(hover: hover) and (pointer: fine)');
  const client = useMemo(() => getSearchClient(), []);
  const status = useEngineStatus(client);
  const featured = useFeaturedTopics(client);
  const { recent, add: addRecent, remove: removeRecent, clear: clearRecent } = useRecentSearches();
  const bible = useTranslation();
  const fieldRef = useRef<SearchFieldHandle>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);

  // engine setup
  useEffect(() => {
    client.setSemanticEnabled(semantic);
  }, [client, semantic]);
  useEffect(() => {
    client.warm(translation).catch(() => undefined);
  }, [client, translation]);

  // ── URL writes ──
  const stateRef = useRef(state);
  stateRef.current = state;
  const commit = useCallback(
    (patch: Partial<SearchState>, opts: { replace?: boolean } = {}) => {
      const next = { ...stateRef.current, ...patch };
      setSp(toSearchParams(next), { replace: opts.replace });
    },
    [setSp],
  );

  // ── the text box (debounced into the URL) ──
  const [text, setText] = useState(state.q);
  const lastWritten = useRef(state.q);
  useEffect(() => {
    // URL changed from outside (back/forward, chip, suggestion): mirror it
    if (state.q !== lastWritten.current) {
      lastWritten.current = state.q;
      setText(state.q);
    }
  }, [state.q]);
  useEffect(() => {
    if (text === stateRef.current.q) return;
    const t = window.setTimeout(() => {
      const prevQ = stateRef.current.q;
      lastWritten.current = text;
      // first keystroke from an empty box pushes; refinements replace
      commit({ q: text, topic: undefined, force: false }, { replace: prevQ.trim() !== '' });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [text, commit]);

  const runQuery = useCallback(
    (q: string, extra: Partial<SearchState> = {}) => {
      lastWritten.current = q;
      setText(q);
      commit({ q, topic: undefined, force: false, ...extra });
      if (q.trim()) addRecent(q);
    },
    [commit, addRecent],
  );

  const submit = (q: string) => {
    if (!q.trim()) return;
    const sameAsUrl = q === state.q;
    lastWritten.current = q;
    if (!sameAsUrl) commit({ q, topic: undefined, force: false }, { replace: state.q.trim() !== '' });
    addRecent(q);
  };

  const pickSuggestion = (s: Suggestion) => {
    if (s.kind === 'topic') {
      // a topic: open its passages (the query stays in the box for Back / refinement)
      lastWritten.current = s.value;
      setText(s.value);
      commit({ q: s.value, topic: s.value, force: false });
      addRecent(s.value);
      return;
    }
    runQuery(s.value);
  };

  const openTopic = useCallback((name: string) => commit({ topic: name }), [commit]);

  // ── results ──
  const results = useSearchResults(client, state, translation);
  const topic = useTopic(client, state.topic, translation);
  const resp = results.resp;
  const q = state.q.trim();

  // remember a typed query once it has settled on results
  useEffect(() => {
    if (!resp || resp.total === 0 || results.stale || results.loading) return;
    const t = window.setTimeout(() => addRecent(resp.query), 2500);
    return () => window.clearTimeout(t);
  }, [resp, results.stale, results.loading, addRecent]);

  const savedKeys = useMemo(() => new Set(savedVerses.map((v) => `${v.startOrd}-${v.endOrd}`)), [savedVerses]);
  const onToggleSave = useCallback(
    (hit: SearchHit) => {
      const now = toggleSaved(hit.startOrd, hit.endOrd);
      toast(now ? `Treasured ${hit.ref}` : `Removed ${hit.ref}`, now ? { kind: 'success' } : undefined);
    },
    [toggleSaved],
  );

  const abbr = translationInfo(translation).abbr;
  const line = describeStatus(status, translation);
  const filtersActive = hasFilters(state);
  const filterCount = (state.testament ? 1 : 0) + state.groups.length + state.books.length + (state.sort !== 'relevance' ? 1 : 0);
  const firstLoad = Boolean(q) && !resp && !results.error;
  const showDiscovery = !q && !state.topic;

  // announce counts
  const announcement = useMemo(() => {
    if (state.topic) return topic.detail ? `Topic ${topic.detail.title}: ${topic.detail.passages.length} passages` : '';
    if (!q) return '';
    if (results.error) return 'Search failed';
    if (!resp || results.stale) return 'Searching';
    if (resp.kind === 'reference') return `Showing ${resp.reference?.label ?? 'passage'}`;
    return resp.total === 0 ? `No results for ${resp.query}` : `${resp.total} ${resp.total === 1 ? 'passage' : 'passages'} found for ${resp.query}`;
  }, [state.topic, topic.detail, q, results.error, results.stale, resp]);

  const autoFocus = desktopPointer && !state.q && !state.topic;
  const toggleSavedRange = (a: number, b: number) => {
    const now = toggleSaved(a, b);
    toast(now ? 'Treasured' : 'Removed from treasured', now ? { kind: 'success' } : undefined);
  };

  return (
    <Page width="wide" docTitle={q ? `“${q}”` : 'Search'} className="search-page">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <PageSection className="search-hero" as="header">
        <AnimatePresence initial={false}>
          {showDiscovery && (
            <motion.div
              key="title"
              className="search-hero__titles"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6, transition: { duration: 0.18 } }}
              transition={{ duration: 0.6 }}
            >
              <div className="eyebrow">Search the Scriptures</div>
              <h1 className="display display--lg search-hero__title">
                What are you <em>looking for?</em>
              </h1>
            </motion.div>
          )}
        </AnimatePresence>
        {!showDiscovery && <h1 className="sr-only">Search</h1>}

        <SearchField
          ref={fieldRef}
          value={text}
          onChange={setText}
          onSubmit={submit}
          onPick={pickSuggestion}
          client={client}
          translation={translation}
          autoFocus={autoFocus}
          reducedMotion={reduced}
        />

        <div className="search-status">
          <span className={cx('search-status__dot', line.busy && 'search-status__dot--busy', `search-status__dot--${line.tone}`)} aria-hidden />
          <span className="search-status__text" role="status">
            {line.text}
          </span>
          <span className="grow" />
          <div className="search-tr" role="radiogroup" aria-label="Translation to search">
            {TRANSLATIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={t.id === translation}
                className={cx('search-tr__opt', t.id === translation && 'search-tr__opt--on')}
                title={t.name}
                onClick={() => updateSettings({ translation: t.id as TranslationId })}
              >
                {t.abbr}
              </button>
            ))}
          </div>
        </div>

        {!showDiscovery && !state.topic && (
          <div className="search-tools">
            <Segmented<SearchMode>
              label="Search mode"
              className="search-tools__modes"
              value={state.mode}
              onChange={(mode) => commit({ mode }, { replace: true })}
              options={MODES.map((m) => ({ value: m, label: narrow ? MODE_INFO[m].short : MODE_INFO[m].label, ariaLabel: MODE_INFO[m].label }))}
            />
            <div className="search-tools__row">
              <p className="ui-caption muted search-tools__blurb">{MODE_INFO[state.mode].blurb}</p>
              <Button
                size="sm"
                variant={filterCount ? 'outline' : 'ghost'}
                icon={<SlidersHorizontal size={16} strokeWidth={1.7} aria-hidden />}
                onClick={() => setFiltersOpen(true)}
                aria-haspopup="dialog"
              >
                Filters{filterCount ? ` · ${filterCount}` : ''}
              </Button>
              <IconButton label="Search tips" onClick={() => setTipsOpen(true)} aria-haspopup="dialog">
                <CircleHelp size={19} strokeWidth={1.7} aria-hidden />
              </IconButton>
            </div>
          </div>
        )}
      </PageSection>

      {showDiscovery && (
        <>
          <Discovery
            recent={recent}
            featured={featured}
            onQuery={(x) => runQuery(x)}
            onTopic={openTopic}
            onRemoveRecent={removeRecent}
            onClearRecent={clearRecent}
          />
          <div className="search-discover__tips">
            <button type="button" className="search-link" onClick={() => setTipsOpen(true)}>
              <CircleHelp size={15} strokeWidth={1.7} aria-hidden /> Search tips: phrases, books, exclusions
            </button>
          </div>
        </>
      )}

      {state.topic && (
        <TopicView
          topic={state.topic}
          state={topic}
          abbr={abbr}
          savedKeys={savedKeys}
          onToggleSave={onToggleSave}
          data={bible.data}
          onBack={() => commit({ topic: undefined })}
          onSearch={(x) => runQuery(x)}
        />
      )}

      {q && !state.topic && (
        <section className="search-results" aria-label="Results">
          {(filtersActive || state.sort !== 'relevance') && (
            <div className="row row--wrap search-active" aria-label="Active filters" role="group">
              {state.testament && (
                <ActiveChip label={state.testament === 'OT' ? 'Old Testament' : 'New Testament'} onRemove={() => commit({ testament: undefined })} />
              )}
              {state.groups.map((g) => (
                <ActiveChip
                  key={g}
                  label={GROUPS.find((x) => x.id === g)?.name ?? g}
                  onRemove={() => commit({ groups: state.groups.filter((x) => x !== g) })}
                />
              ))}
              {state.books.map((b) => (
                <ActiveChip key={b} label={BOOKS[b].name} onRemove={() => commit({ books: state.books.filter((x) => x !== b) })} />
              ))}
              {state.sort !== 'relevance' && <ActiveChip label="Bible order" onRemove={() => commit({ sort: 'relevance' })} />}
              {filterCount > 1 && (
                <button type="button" className="search-link" onClick={() => commit({ ...clearFilters(state), sort: 'relevance' })}>
                  Clear all
                </button>
              )}
            </div>
          )}

          {results.error && !results.loading ? (
            <ErrorCard message={results.error.message} onRetry={results.retry} />
          ) : firstLoad ? (
            <Skeletons count={wide ? 4 : 3} />
          ) : resp ? (
            resp.kind === 'reference' ? (
              <PassageCard
                resp={resp}
                abbr={abbr}
                saved={Boolean(resp.reference && savedKeys.has(`${resp.reference.startOrd}-${resp.reference.endOrd}`))}
                onToggleSave={toggleSavedRange}
                onSearchWords={() => commit({ force: true })}
              />
            ) : (
              <ResultsBody
                key={results.key}
                state={state}
                results={results}
                abbr={abbr}
                wide={wide}
                savedKeys={savedKeys}
                onToggleSave={onToggleSave}
                bibleData={bible.data}
                onTopic={openTopic}
                onQuery={(x) => runQuery(x)}
                commit={commit}
              />
            )
          ) : null}
        </section>
      )}

      <FiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        state={state}
        onChange={(patch) => commit(patch, { replace: true })}
        semantic={semantic}
        onSemantic={(v) => updateSettings({ semanticSearch: v })}
        semanticState={
          !semantic ? '' : status.semantic === 'ready' ? 'Ready.' : status.semantic === 'loading' ? 'Downloading…' : status.semantic === 'error' ? 'Could not load.' : ''
        }
        total={resp && !results.stale ? resp.total : undefined}
      />
      <TipsSheet
        open={tipsOpen}
        onClose={() => setTipsOpen(false)}
        onExample={(x) => {
          setTipsOpen(false);
          runQuery(x, { mode: 'smart', testament: undefined, groups: [], books: [] });
        }}
      />
    </Page>
  );
}

function ActiveChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Chip size="sm" selected className="search-active__chip" onClick={onRemove} aria-label={`Remove filter: ${label}`}>
      {label}
      <X size={13} strokeWidth={1.9} aria-hidden />
    </Chip>
  );
}

function ResultsBody({
  state,
  results,
  abbr,
  wide,
  savedKeys,
  onToggleSave,
  bibleData,
  onTopic,
  onQuery,
  commit,
}: {
  state: SearchState;
  results: ReturnType<typeof useSearchResults>;
  abbr: string;
  wide: boolean;
  savedKeys: Set<string>;
  onToggleSave: (hit: SearchHit) => void;
  bibleData: ReturnType<typeof useTranslation>['data'];
  onTopic: (name: string) => void;
  onQuery: (q: string) => void;
  commit: (patch: Partial<SearchState>, opts?: { replace?: boolean }) => void;
}) {
  const resp = results.resp!;
  const hits = results.hits;
  const more = resp.total - hits.length;
  const ms = Math.max(1, Math.round(resp.timings.totalMs));

  if (resp.total === 0) {
    return (
      <NoResults
        resp={resp}
        canTrySmart={state.mode !== 'smart'}
        hasFilters={hasFilters(state)}
        related={resp.topics}
        onQuery={onQuery}
        onSmart={() => commit({ mode: 'smart' })}
        onClearFilters={() => commit(clearFilters(state))}
        onTopic={onTopic}
      />
    );
  }

  const narrowTo = (patch: Partial<SearchState>) => commit(patch);

  return (
    <div className={cx('search-body', results.stale && 'search-body--stale')}>
      <div className="search-summary">
        <p className="search-summary__count">
          <span className="search-summary__n tabular">{resp.total.toLocaleString()}</span>{' '}
          <span className="muted">
            {resp.total === 1 ? 'passage' : 'passages'} · {abbr} · {ms} ms
          </span>
        </p>
        {resp.didYouMean && (
          <p className="search-summary__dym">
            Did you mean{' '}
            <button type="button" className="search-link search-link--accent" onClick={() => onQuery(resp.didYouMean ?? '')}>
              {resp.didYouMean}
            </button>
            ?
          </p>
        )}
        {resp.parsed.unknownScopes.length > 0 && (
          <p className="ui-caption faint">Ignored unknown scope: {resp.parsed.unknownScopes.join(', ')}</p>
        )}
        {resp.notices.map((n) => (
          <p key={n} className="ui-caption faint">
            {n}
          </p>
        ))}
      </div>

      <TopicRow topics={resp.topics} onOpen={onTopic} />

      <Distribution
        histogram={resp.histogram}
        wide={wide}
        onBook={(i) => narrowTo({ books: [i], groups: [], testament: undefined })}
        onGroup={(g: BookGroup) => narrowTo({ groups: [g], books: [], testament: undefined })}
      />

      <HitList
        hits={hits}
        abbr={abbr}
        savedKeys={savedKeys}
        onToggleSave={onToggleSave}
        data={bibleData}
        stale={results.stale}
        animateFirst
      />

      {more > 0 && (
        <div className="search-more">
          {results.moreError && <p className="ui-caption" role="alert">Could not load more. </p>}
          <Button variant="glass" loading={results.loadingMore} onClick={results.loadMore}>
            {results.moreError ? 'Try again' : `Show more · ${more.toLocaleString()} left`}
          </Button>
        </div>
      )}
      {more <= 0 && hits.length > 6 && <div className="ornament search-end" aria-hidden>✦</div>}
    </div>
  );
}
