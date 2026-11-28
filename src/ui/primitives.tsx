import {
  forwardRef,
  useId,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ElementType,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { motion } from 'motion/react';
import { SPRING_SNAPPY } from './motion';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

// ───────────────────────────── Glass ─────────────────────────────

export type GlassTone = 'default' | 'strong' | 'subtle' | 'accent';

export interface GlassProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  tone?: GlassTone;
  /** Hover lift + press feedback (use for tappable cards) */
  interactive?: boolean;
  /** Soft specular highlight in the top-left corner */
  sheen?: boolean;
  /** No drop shadow */
  flat?: boolean;
  /** CSS padding shorthand, e.g. 20 or "20px 24px" */
  pad?: number | string;
  radius?: 'sm' | 'md' | 'lg' | 'xl';
}

/** The frosted, warm glass surface everything sits on. */
export const Glass = forwardRef<HTMLElement, GlassProps>(function Glass(
  { as, tone = 'default', interactive, sheen, flat, pad, radius, className, style, children, ...rest },
  ref,
) {
  const Tag = (as ?? 'div') as ElementType;
  const s: CSSProperties = { ...style };
  if (pad !== undefined) s.padding = typeof pad === 'number' ? `${pad}px` : pad;
  if (radius) s.borderRadius = `var(--r-${radius})`;
  return (
    <Tag
      ref={ref}
      className={cx(
        'glass',
        tone !== 'default' && `glass--${tone}`,
        interactive && 'glass--interactive',
        sheen && 'glass--sheen',
        flat && 'glass--flat',
        className,
      )}
      style={s}
      {...rest}
    >
      {children}
    </Tag>
  );
});

/**
 * A Glass surface that is itself a motion element — animate the glass directly
 * (`<MotionGlass variants={fadeUp} />`) rather than fading a wrapper around it, so the frosted
 * blur stays intact for the whole animation.
 */
export const MotionGlass = motion.create(Glass);

// ───────────────────────────── Button ─────────────────────────────

export type ButtonVariant = 'primary' | 'glass' | 'ghost' | 'outline' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'glass', size = 'md', block, loading, icon, iconRight, className, children, disabled, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={cx(
        'ui-btn',
        `ui-btn--${variant}`,
        size !== 'md' && `ui-btn--${size}`,
        block && 'ui-btn--block',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="ui-btn__spinner" aria-hidden /> : icon}
      {children}
      {iconRight}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name — required */
  label: string;
  variant?: 'plain' | 'glass';
  size?: 'sm' | 'md';
  active?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = 'plain', size = 'md', active, className, children, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cx(
        'ui-iconbtn',
        variant === 'glass' && 'ui-iconbtn--glass',
        size === 'sm' && 'ui-iconbtn--sm',
        active && 'ui-iconbtn--active',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

// ───────────────────────────── Chip ─────────────────────────────

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  size?: 'sm' | 'md';
  icon?: ReactNode;
}

/** A pill. Renders a toggle button (aria-pressed) when `selected` is provided. */
export function Chip({ selected, size = 'md', icon, className, children, type, ...rest }: ChipProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-pressed={selected === undefined ? undefined : selected}
      className={cx('ui-chip', selected && 'ui-chip--selected', size === 'sm' && 'ui-chip--sm', className)}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

/** A non-interactive pill label. */
export function Tag({ className, children, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={cx('ui-chip', 'ui-chip--sm', className)} {...rest}>
      {children}
    </span>
  );
}

// ───────────────────────────── Segmented ─────────────────────────────

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Accessible name when the label is not plain text */
  ariaLabel?: string;
}

export interface SegmentedProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group */
  label: string;
  block?: boolean;
  className?: string;
}

export function Segmented<T extends string>({ options, value, onChange, label, block, className }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cx('ui-seg', block && 'ui-seg--block', className)}>
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={o.ariaLabel}
            tabIndex={checked ? 0 : -1}
            className="ui-seg__item"
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const i = options.findIndex((x) => x.value === value);
              const next = options[(i + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length];
              onChange(next.value);
              const group = e.currentTarget.parentElement;
              requestAnimationFrame(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
            }}
          >
            {checked && <motion.span layoutId={`seg-${id}`} className="ui-seg__thumb" transition={SPRING_SNAPPY} />}
            <span className="ui-seg__label">
              {o.icon}
              {o.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ───────────────────────────── Switch ─────────────────────────────

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name */
  label: string;
}

export function Switch({ checked, onChange, label, className, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx('ui-switch', className)}
      onClick={() => onChange(!checked)}
      {...rest}
    />
  );
}

// ───────────────────────────── Progress ─────────────────────────────

export interface ProgressRingProps {
  /** 0..1 */
  value: number;
  size?: number;
  stroke?: number;
  /** Content rendered in the centre */
  children?: ReactNode;
  /** Accessible label, e.g. "12% of the Bible read" */
  label?: string;
  className?: string;
  /** Animate from 0 on mount */
  animate?: boolean;
}

export function ProgressRing({ value, size = 120, stroke = 8, children, label, className, animate = true }: ProgressRingProps) {
  const id = useId();
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div
      className={cx('ui-ring', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${Math.round(v * 100)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--gold-200)" />
            <stop offset="55%" stopColor="var(--amber-400)" />
            <stop offset="100%" stopColor="var(--ember-500)" />
          </linearGradient>
        </defs>
        <circle className="ui-ring__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        {v > 0 && (
          <motion.circle
            className="ui-ring__value"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            stroke={`url(#ring-${id})`}
            strokeDasharray={c}
            initial={animate ? { strokeDashoffset: c } : false}
            animate={{ strokeDashoffset: c * (1 - v) }}
            transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
          />
        )}
      </svg>
      {children !== undefined && <div className="ui-ring__center">{children}</div>}
    </div>
  );
}

export function ProgressBar({ value, label, className }: { value: number; label?: string; className?: string }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={cx('ui-bar', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      aria-label={label}
    >
      <div className="ui-bar__fill" style={{ width: `${v * 100}%` }} />
    </div>
  );
}

// ───────────────────────────── Small pieces ─────────────────────────────

/** Soft pulsing light used while something loads. */
export function Loader({ label, page }: { label?: string; page?: boolean }) {
  return (
    <div className={cx('ui-loader', page && 'ui-loader--page')} role="status" aria-live="polite">
      <div className="ui-loader__orb" aria-hidden />
      {label ? <span>{label}</span> : <span className="sr-only">Loading</span>}
    </div>
  );
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ icon, title, children, action }: EmptyStateProps) {
  return (
    <div className="ui-empty">
      {icon && <div className="ui-empty__icon">{icon}</div>}
      <h2 className="ui-empty__title">{title}</h2>
      {children && <p className="ui-empty__text">{children}</p>}
      {action}
    </div>
  );
}

export interface RowItemProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Right-hand content: a Switch, value text, chevron… */
  trailing?: ReactNode;
  onClick?: () => void;
  className?: string;
}

/** A settings-style list row. Becomes a button when onClick is given. Wrap several in a <Glass pad={0}>. */
export function RowItem({ icon, title, description, trailing, onClick, className }: RowItemProps) {
  const inner = (
    <>
      {icon && <span className="ui-rowitem__icon">{icon}</span>}
      <span className="ui-rowitem__text">
        <span className="ui-rowitem__title">{title}</span>
        {description && <span className="ui-rowitem__desc">{description}</span>}
      </span>
      {trailing && <span className="ui-rowitem__trail">{trailing}</span>}
    </>
  );
  return onClick ? (
    <button type="button" className={cx('ui-rowitem', className)} onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className={cx('ui-rowitem', className)}>{inner}</div>
  );
}

/** ——  ✦  —— */
export function Ornament({ className }: { className?: string }) {
  return (
    <div className={cx('ornament', className)} aria-hidden>
      ✦
    </div>
  );
}
