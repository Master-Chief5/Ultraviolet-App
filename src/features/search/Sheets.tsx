import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Button, Chip, Segmented, Sheet, Switch } from '@/ui';
import { BOOKS, GROUPS, type BookGroup, type Testament } from '@/lib/canon';
import { QUERY_SYNTAX, type SearchSort } from '@/search/types';
import { SEMANTIC_BYTES } from '@/search/semantic';
import { formatBytes } from './lib/status';
import type { SearchState } from './lib/url';

type TestamentOpt = 'all' | 'OT' | 'NT';

export function FiltersSheet({
  open,
  onClose,
  state,
  onChange,
  semantic,
  onSemantic,
  semanticState,
  total,
}: {
  open: boolean;
  onClose: () => void;
  state: SearchState;
  onChange: (patch: Partial<SearchState>) => void;
  semantic: boolean;
  onSemantic: (v: boolean) => void;
  semanticState: string;
  total?: number;
}) {
  const [bookQuery, setBookQuery] = useState('');
  const testament: TestamentOpt = state.testament ?? 'all';
  const groups = GROUPS.filter((g) => !state.testament || g.testament === state.testament);
  const books = useMemo(() => {
    const q = bookQuery.trim().toLowerCase();
    return BOOKS.filter(
      (b) =>
        (!state.testament || b.testament === state.testament) &&
        (!q || b.name.toLowerCase().includes(q) || b.abbr.toLowerCase().startsWith(q) || b.id.toLowerCase().startsWith(q)),
    );
  }, [bookQuery, state.testament]);

  const toggleGroup = (g: BookGroup) =>
    onChange({ groups: state.groups.includes(g) ? state.groups.filter((x) => x !== g) : [...state.groups, g] });
  const toggleBook = (i: number) =>
    onChange({ books: state.books.includes(i) ? state.books.filter((x) => x !== i) : [...state.books, i].sort((a, b) => a - b) });
  const setTestament = (t: TestamentOpt) => {
    const tt: Testament | undefined = t === 'all' ? undefined : t;
    onChange({
      testament: tt,
      groups: tt ? state.groups.filter((g) => GROUPS.find((x) => x.id === g)?.testament === tt) : state.groups,
      books: tt ? state.books.filter((i) => BOOKS[i].testament === tt) : state.books,
    });
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Refine"
      footer={
        <div className="row row--between">
          <Button
            variant="ghost"
            onClick={() => onChange({ testament: undefined, groups: [], books: [], sort: 'relevance' })}
          >
            Clear all
          </Button>
          <Button variant="primary" onClick={onClose} data-autofocus>
            {total === undefined ? 'Done' : `Show ${total.toLocaleString()} ${total === 1 ? 'result' : 'results'}`}
          </Button>
        </div>
      }
    >
      <div className="stack search-filters">
        <section className="stack search-filters__sec" aria-labelledby="sf-t">
          <h3 id="sf-t" className="eyebrow">Testament</h3>
          <Segmented<TestamentOpt>
            label="Testament"
            block
            value={testament}
            onChange={setTestament}
            options={[
              { value: 'all', label: 'Whole Bible' },
              { value: 'OT', label: 'Old' },
              { value: 'NT', label: 'New' },
            ]}
          />
        </section>

        <section className="stack search-filters__sec" aria-labelledby="sf-g">
          <h3 id="sf-g" className="eyebrow">Sections</h3>
          <div className="row row--wrap search-chips">
            {groups.map((g) => (
              <Chip key={g.id} size="sm" selected={state.groups.includes(g.id)} onClick={() => toggleGroup(g.id)}>
                {g.name}
              </Chip>
            ))}
          </div>
        </section>

        <section className="stack search-filters__sec" aria-labelledby="sf-b">
          <div className="row row--between">
            <h3 id="sf-b" className="eyebrow">Books</h3>
            {state.books.length > 0 && (
              <span className="ui-caption accent">{state.books.length} chosen</span>
            )}
          </div>
          <label className="search-filters__find">
            <Search size={16} strokeWidth={1.7} aria-hidden />
            <input
              className="field"
              type="search"
              placeholder="Find a book"
              aria-label="Find a book"
              value={bookQuery}
              onChange={(e) => setBookQuery(e.target.value)}
            />
          </label>
          <div className="search-filters__books" role="group" aria-label="Books">
            {books.map((b) => (
              <Chip key={b.id} size="sm" selected={state.books.includes(b.index)} onClick={() => toggleBook(b.index)}>
                {b.name}
              </Chip>
            ))}
            {books.length === 0 && <p className="ui-caption faint">No book by that name.</p>}
          </div>
        </section>

        <section className="stack search-filters__sec" aria-labelledby="sf-s">
          <h3 id="sf-s" className="eyebrow">Order</h3>
          <Segmented<SearchSort>
            label="Order results by"
            block
            value={state.sort}
            onChange={(sort) => onChange({ sort })}
            options={[
              { value: 'relevance', label: 'Best match' },
              { value: 'canonical', label: 'Bible order' },
            ]}
          />
        </section>

        <section className="search-filters__sec search-filters__meaning" aria-labelledby="sf-m">
          <div className="grow stack">
            <h3 id="sf-m" className="ui-title">Search by meaning</h3>
            <p className="ui-caption muted">
              Finds verses that say the same thing in other words. Downloads a one-time {formatBytes(SEMANTIC_BYTES)} language
              pack, then works offline. {semanticState}
            </p>
          </div>
          <Switch checked={semantic} onChange={onSemantic} label="Search by meaning" />
        </section>
      </div>
    </Sheet>
  );
}

export function TipsSheet({ open, onClose, onExample }: { open: boolean; onClose: () => void; onExample: (q: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Search tips">
      <p className="muted search-tips__intro">Type the way you think. These help when you want to be precise. Tap an example to try it.</p>
      <dl className="search-tips">
        {QUERY_SYNTAX.map((e) => (
          <div key={e.syntax} className="search-tips__row">
            <dt>
              <code className="search-tips__syntax">{e.syntax}</code>
            </dt>
            <dd>
              <span className="search-tips__meaning">{e.meaning}</span>
              <button type="button" className="search-tips__example" onClick={() => onExample(e.example)} aria-label={`Try ${e.example}`}>
                {e.example}
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
