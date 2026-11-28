import { useMemo } from 'react';
import { Check, Shuffle } from 'lucide-react';
import { Button, Sheet, cx } from '@/ui';
import { SCOPES, unreadInScope, type ReadingScope } from '@/lib/daily';
import { useProgress, useSettings } from '@/store';
import { plural } from './helpers';

export function ScopeSheet({
  open,
  onClose,
  drawnScope,
  canRedraw,
  onRedraw,
}: {
  open: boolean;
  onClose: () => void;
  /** The pool today's chapter came from */
  drawnScope: ReadingScope;
  canRedraw: boolean;
  onRedraw: () => void;
}) {
  const scope = useSettings((s) => s.scope);
  const update = useSettings((s) => s.update);
  const read = useProgress((s) => s.read);
  const counts = useMemo(() => {
    if (!open) return undefined;
    const out = {} as Record<ReadingScope, number>;
    for (const s of SCOPES) out[s.id] = unreadInScope(s.id, read);
    return out;
  }, [open, read]);
  const changed = scope !== drawnScope;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Draw from"
      width={520}
      footer={
        <div className="today-scope__footer">
          {canRedraw && changed && (
            <Button
              variant="primary"
              icon={<Shuffle size={17} strokeWidth={1.7} />}
              onClick={() => {
                onRedraw();
                onClose();
              }}
            >
              Redraw now
            </Button>
          )}
          <Button variant={canRedraw && changed ? 'ghost' : 'glass'} onClick={onClose} data-autofocus>
            Done
          </Button>
        </div>
      }
    >
      <p className="today-scope__intro muted">
        Choose where your daily chapter comes from. Unread chapters are drawn first. A new pool applies from your next draw.
      </p>
      <fieldset className="today-scope__list">
        <legend className="sr-only">Reading pool</legend>
        {SCOPES.map((s) => {
          const on = s.id === scope;
          return (
            <label key={s.id} className={cx('today-scope__opt', on && 'is-on')}>
              <input
                type="radio"
                name="today-scope"
                value={s.id}
                checked={on}
                onChange={() => update({ scope: s.id })}
                className="sr-only"
              />
              <span className="today-scope__text">
                <span className="today-scope__name">{s.name}</span>
                <span className="today-scope__blurb">{s.blurb}</span>
              </span>
              <span className="today-scope__count tabular">{counts ? `${plural(counts[s.id], 'unread', 'unread')}` : ''}</span>
              <span className="today-scope__check" aria-hidden>
                {on && <Check size={16} strokeWidth={2} />}
              </span>
            </label>
          );
        })}
      </fieldset>
      {changed && (
        <p className="today-scope__note ui-caption" role="status">
          {canRedraw ? 'Today’s chapter stays until you redraw.' : 'This applies from tomorrow’s draw.'}
        </p>
      )}
    </Sheet>
  );
}
