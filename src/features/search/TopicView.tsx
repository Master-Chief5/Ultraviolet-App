import { ArrowLeft, Search } from 'lucide-react';
import { Button, EmptyState, Loader } from '@/ui';
import type { TranslationData } from '@/lib/bible';
import type { SearchHit } from '@/search/types';
import type { TopicState } from './hooks';
import { HitList, ErrorCard } from './Results';

export function TopicView({
  topic,
  state,
  abbr,
  savedKeys,
  onToggleSave,
  data,
  onBack,
  onSearch,
}: {
  topic: string;
  state: TopicState;
  abbr: string;
  savedKeys: Set<string>;
  onToggleSave: (hit: SearchHit) => void;
  data?: TranslationData;
  onBack: () => void;
  onSearch: (q: string) => void;
}) {
  const back = (
    <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} strokeWidth={1.7} aria-hidden />} onClick={onBack}>
      Back
    </Button>
  );
  if (state.loading) {
    return (
      <div className="stack">
        {back}
        <Loader label="Gathering passages…" />
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="stack">
        {back}
        <ErrorCard message={state.error.message} onRetry={state.retry} />
      </div>
    );
  }
  const d = state.detail;
  if (!d) {
    return (
      <div className="stack">
        {back}
        <EmptyState
          icon={<Search size={28} strokeWidth={1.5} />}
          title="That topic is not in the index"
          action={
            <Button variant="primary" onClick={() => onSearch(topic)}>
              Search for “{topic}”
            </Button>
          }
        >
          You can still search for the words.
        </EmptyState>
      </div>
    );
  }
  return (
    <section className="stack search-topicview" aria-labelledby="search-topic-title">
      {back}
      <header className="search-topicview__head">
        <div className="eyebrow">Topic</div>
        <h2 id="search-topic-title" className="display display--md">
          {d.title}
        </h2>
        <p className="muted">
          {d.passages.length} {d.passages.length === 1 ? 'passage' : 'passages'}, ranked by community votes ·{' '}
          <button type="button" className="search-link" onClick={() => onSearch(d.name)}>
            Search the words instead
          </button>
        </p>
        <p className="ui-caption faint">Topical index: OpenBible.info, CC-BY</p>
      </header>
      <HitList hits={d.passages} abbr={abbr} savedKeys={savedKeys} onToggleSave={onToggleSave} data={data} animateFirst showSources={false} />
    </section>
  );
}
