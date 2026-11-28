import { memo, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronDown, Copy, Feather, Heart, RotateCcw, SearchX, Sparkles, Type } from 'lucide-react';
import { Button, Chip, Glass, MotionGlass, cx, fadeUp } from '@/ui';
import { BOOKS, GROUPS, type BookGroup } from '@/lib/canon';
import type { TranslationData } from '@/lib/bible';
import type { SearchHit, SearchResponse, TopicMatch, TopicSummary } from '@/search/types';
import { HitCard, composeLink, copyPassage, readerLink } from './HitCard';
import { barHeights, groupHistogram } from './lib/histogram';

// ───────────────────────── reference passage ─────────────────────────

export function PassageCard({
  resp,
  abbr,
  saved,
  onToggleSave,
  onSearchWords,
}: {
  resp: SearchResponse;
  abbr: string;
  saved: boolean;
  onToggleSave: (startOrd: number, endOrd: number) => void;
  onSearchWords: () => void;
}) {
  const ref = resp.reference;
  if (!ref) return null;
  const text = resp.hits.map((h) => h.text).join(' ');
  const multi = resp.hits.length > 1;
  return (
    <MotionGlass as="article" tone="strong" sheen className="search-passage" variants={fadeUp} initial="hidden" animate="show" aria-labelledby="search-passage-title">
      <div className="eyebrow">Passage · {abbr}</div>
      <h2 id="search-passage-title" className="display display--sm search-passage__title">
        {ref.label}
      </h2>
      <div className="scripture scripture--quote search-passage__text">
        {multi ? (
          <p>
            {resp.hits.map((h) => (
              <span key={h.key}>
                <sup className="search-passage__vn">{h.ref.split(':').pop()}</sup>
                {h.text}{' '}
              </span>
            ))}
          </p>
        ) : (
          <p>{text}</p>
        )}
      </div>
      {resp.notices.map((n) => (
        <p key={n} className="ui-caption faint">
          {n}
        </p>
      ))}
      <div className="row row--wrap search-passage__actions">
        <Link className="ui-btn ui-btn--primary" to={readerLink(ref.startOrd, ref.endOrd)}>
          <BookOpen size={18} strokeWidth={1.7} aria-hidden />
          Open in reader
        </Link>
        <Link className="ui-btn ui-btn--glass" to={composeLink(ref.startOrd, ref.endOrd)}>
          <Feather size={18} strokeWidth={1.7} aria-hidden />
          Reflect
        </Link>
        <Button
          variant="ghost"
          icon={<Heart size={18} strokeWidth={1.7} fill={saved ? 'currentColor' : 'none'} aria-hidden />}
          aria-pressed={saved}
          onClick={() => onToggleSave(ref.startOrd, ref.endOrd)}
        >
          {saved ? 'Treasured' : 'Treasure'}
        </Button>
        <Button variant="ghost" icon={<Copy size={18} strokeWidth={1.7} aria-hidden />} onClick={() => void copyPassage(text, ref.label, abbr)}>
          Copy
        </Button>
      </div>
      <button type="button" className="search-link search-passage__words" onClick={onSearchWords}>
        <Type size={15} strokeWidth={1.7} aria-hidden /> Search for the words “{resp.query}” instead
      </button>
    </MotionGlass>
  );
}

// ───────────────────────── topics ─────────────────────────

export function TopicRow({ topics, onOpen }: { topics: TopicMatch[]; onOpen: (name: string) => void }) {
  if (!topics.length) return null;
  return (
    <div className="search-topics" role="group" aria-label="Matching topics">
      <span className="eyebrow search-topics__label">Topics</span>
      <div className="search-topics__list no-scrollbar">
        {topics.slice(0, 8).map((t, i) => (
          <Chip
            key={t.id}
            className={cx('search-topic', i === 0 && t.confidence >= 0.5 && 'search-topic--lead')}
            icon={<Sparkles size={14} strokeWidth={1.7} aria-hidden />}
            onClick={() => onOpen(t.name)}
            aria-label={`Open topic ${t.title}, ${t.size} passages`}
          >
            {t.title}
          </Chip>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────── distribution ─────────────────────────

export const Distribution = memo(function Distribution({
  histogram,
  wide,
  onBook,
  onGroup,
}: {
  histogram: number[];
  wide: boolean;
  onBook: (i: number) => void;
  onGroup: (g: BookGroup) => void;
}) {
  const groups = useMemo(() => groupHistogram(histogram), [histogram]);
  const bookH = useMemo(() => barHeights(histogram), [histogram]);
  const groupH = useMemo(() => barHeights(groups.map((g) => g.count)), [groups]);
  const [open, setOpen] = useState(false);
  const nonZero = histogram.some((c) => c > 0);
  if (!nonZero) return null;
  const total = groups.reduce((a, g) => a + g.count, 0) || 1;
  const top = [...groups].sort((a, b) => b.count - a.count).filter((g) => g.count > 0).slice(0, 2);

  return (
    <Glass as="section" className="search-dist" tone="subtle" flat aria-label="Where the results are">
      {wide ? (
        <div className="row row--between search-dist__head">
          <span className="eyebrow">Across the Bible</span>
          <span className="ui-caption faint">Tap to narrow</span>
        </div>
      ) : (
        <button type="button" className="search-dist__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="search-dist__toggletext">
            <span className="eyebrow">Across the Bible</span>
            <span className="ui-caption muted truncate">Most in {top.map((g) => g.name).join(' and ')}</span>
          </span>
          <span className="search-dist__mini" aria-hidden>
            {groups.map((g) => (
              <span key={g.id} style={{ flexGrow: g.count / total }} />
            ))}
          </span>
          <ChevronDown className={cx('search-dist__chev', open && 'search-dist__chev--open')} size={18} strokeWidth={1.7} aria-hidden />
        </button>
      )}
      {wide ? (
        <div className="search-dist__books" role="group" aria-label="Results per book">
          {histogram.map((c, i) => (
            <button
              key={i}
              type="button"
              className={cx('search-dist__bar', BOOKS[i].testament === 'NT' && 'search-dist__bar--nt')}
              disabled={c === 0}
              aria-label={`${BOOKS[i].name}: ${c} ${c === 1 ? 'result' : 'results'}`}
              title={`${BOOKS[i].name} · ${c}`}
              onClick={() => onBook(i)}
            >
              <span className="search-dist__fill" style={{ transform: `scaleY(${bookH[i]})` }} />
            </button>
          ))}
          <div className="search-dist__axis" aria-hidden>
            <span>Genesis</span>
            <span>Matthew</span>
            <span>Revelation</span>
          </div>
        </div>
      ) : (
        open && (
        <div className="search-dist__groups" role="group" aria-label="Results per section">
          {groups.map((g, i) => (
            <button
              key={g.id}
              type="button"
              className="search-dist__group"
              disabled={g.count === 0}
              aria-label={`${g.name}: ${g.count} ${g.count === 1 ? 'result' : 'results'}`}
              onClick={() => onGroup(g.id)}
            >
              <span className="search-dist__gname truncate">{GROUPS[i].name}</span>
              <span className="search-dist__track" aria-hidden>
                <span className="search-dist__gfill" style={{ transform: `scaleX(${groupH[i]})` }} />
              </span>
              <span className="search-dist__gcount tabular">{g.count}</span>
            </button>
          ))}
        </div>
        )
      )}
    </Glass>
  );
});

// ───────────────────────── list ─────────────────────────

export function HitList({
  hits,
  abbr,
  savedKeys,
  onToggleSave,
  data,
  stale,
  animateFirst,
  showSources,
}: {
  hits: SearchHit[];
  abbr: string;
  savedKeys: Set<string>;
  onToggleSave: (hit: SearchHit) => void;
  data?: TranslationData;
  stale?: boolean;
  /** animate the first page in */
  animateFirst: boolean;
  showSources?: boolean;
}) {
  return (
    <ol className={cx('search-list', stale && 'search-list--stale')} aria-busy={stale || undefined}>
      {hits.map((h, i) => (
        <li key={h.key} className="search-list__item">
          <HitCard
            hit={h}
            abbr={abbr}
            saved={savedKeys.has(`${h.startOrd}-${h.endOrd}`)}
            onToggleSave={onToggleSave}
            data={data}
            enterIndex={animateFirst && i < 12 ? i : -1}
            showSources={showSources}
          />
        </li>
      ))}
    </ol>
  );
}

export function Skeletons({ count = 4 }: { count?: number }) {
  return (
    <div className="search-list" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <Glass key={i} className="search-hit search-skel">
          <span className="search-skel__line search-skel__line--ref" />
          <span className="search-skel__line" />
          <span className="search-skel__line" />
          <span className="search-skel__line search-skel__line--short" />
        </Glass>
      ))}
    </div>
  );
}

// ───────────────────────── zero / error ─────────────────────────

export function NoResults({
  resp,
  canTrySmart,
  hasFilters,
  related,
  onQuery,
  onSmart,
  onClearFilters,
  onTopic,
}: {
  resp: SearchResponse;
  canTrySmart: boolean;
  hasFilters: boolean;
  related: Array<TopicMatch | TopicSummary>;
  onQuery: (q: string) => void;
  onSmart: () => void;
  onClearFilters: () => void;
  onTopic: (name: string) => void;
}) {
  return (
    <Glass className="search-zero" pad="28px 24px">
      <SearchX className="search-zero__icon" size={30} strokeWidth={1.5} aria-hidden />
      <h2 className="display display--sm">
        Nothing found for <em>“{resp.query}”</em>
      </h2>
      <p className="muted">Try fewer or simpler words, or let one of these lead you.</p>
      <div className="row row--wrap search-zero__actions">
        {resp.didYouMean && (
          <Button variant="primary" onClick={() => onQuery(resp.didYouMean ?? '')}>
            Search “{resp.didYouMean}”
          </Button>
        )}
        {canTrySmart && (
          <Button variant="glass" icon={<Sparkles size={16} strokeWidth={1.7} aria-hidden />} onClick={onSmart}>
            Try Smart search
          </Button>
        )}
        {hasFilters && (
          <Button variant="glass" icon={<RotateCcw size={16} strokeWidth={1.7} aria-hidden />} onClick={onClearFilters}>
            Remove filters
          </Button>
        )}
      </div>
      {related.length > 0 && (
        <div className="stack search-zero__related">
          <span className="eyebrow">Related topics</span>
          <div className="row row--wrap search-chips">
            {related.slice(0, 8).map((t) => (
              <Chip key={t.id} onClick={() => onTopic(t.name)}>
                {t.title}
              </Chip>
            ))}
          </div>
        </div>
      )}
    </Glass>
  );
}

export function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Glass className="search-zero" pad="28px 24px" role="alert">
      <h2 className="display display--sm">Search paused</h2>
      <p className="muted">{message || 'Something went wrong while searching.'}</p>
      <Button variant="primary" icon={<RotateCcw size={16} strokeWidth={1.7} aria-hidden />} onClick={onRetry}>
        Try again
      </Button>
    </Glass>
  );
}
