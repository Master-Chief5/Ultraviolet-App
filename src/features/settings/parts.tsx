/** Small building blocks shared by the Settings sections. */
import { useId, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import { Glass, PageSection, SPRING_SNAPPY, cx } from '@/ui';

export const ICON = { size: 18, strokeWidth: 1.7 } as const;

/** One titled group: tracked-caps heading, optional note, then a glass card of rows. */
export function Section({
  id,
  title,
  note,
  children,
  bare,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  children: ReactNode;
  /** Render children without the glass card (they bring their own) */
  bare?: boolean;
}) {
  const headingId = `settings-h-${id}`;
  return (
    <PageSection className="settings-section" aria-labelledby={headingId}>
      <span id={id} className="settings-anchor" aria-hidden />
      <h2 id={headingId} className="eyebrow settings-section__title">
        {title}
      </h2>
      {bare ? children : <Glass pad={0} className="settings-card">{children}</Glass>}
      {note && <p className="ui-caption faint settings-section__note">{note}</p>}
    </PageSection>
  );
}

/** A labelled block inside a card that is not a simple row (sliders, pickers, previews). */
export function Block({ label, hint, children, className }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('settings-block', className)}>
      {(label || hint) && (
        <div className="settings-block__head">
          {label && <span className="settings-block__label">{label}</span>}
          {hint && <span className="settings-block__hint">{hint}</span>}
        </div>
      )}
      {children}
    </div>
  );
}

export interface Choice<T extends string> {
  value: T;
  title: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
}

/** A vertical radio list (keyboard: arrows move, like a native radio group). */
export function ChoiceList<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<Choice<T>>;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="settings-choices">
      {options.map((o, i) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={cx('settings-choice', checked && 'is-checked')}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = options[(i + step + options.length) % options.length];
              onChange(next.value);
              const group = e.currentTarget.parentElement;
              requestAnimationFrame(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
            }}
          >
            {checked && <motion.span layoutId={`choice-${id}`} className="settings-choice__glow" transition={SPRING_SNAPPY} aria-hidden />}
            <span className="settings-choice__mark" aria-hidden>
              {checked && <Check size={14} strokeWidth={2.2} />}
            </span>
            <span className="settings-choice__text">
              <span className="settings-choice__title">{o.title}</span>
              {o.description && <span className="settings-choice__desc">{o.description}</span>}
            </span>
            {o.trailing && <span className="settings-choice__trail">{o.trailing}</span>}
          </button>
        );
      })}
    </div>
  );
}
