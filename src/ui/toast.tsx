import { create } from 'zustand';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleAlert, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { SPRING_SNAPPY } from './motion';
import { cx } from './primitives';

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastOptions {
  kind?: ToastKind;
  /** Milliseconds on screen (default 3200, 6000 when there is an action) */
  duration?: number;
  /** e.g. { label: 'Undo', onClick } */
  action?: { label: string; onClick: () => void };
  icon?: ReactNode;
}

interface ToastItem extends ToastOptions {
  id: number;
  message: string;
}

interface ToastStore {
  items: ToastItem[];
  push: (message: string, opts?: ToastOptions) => number;
  dismiss: (id: number) => void;
}

let nextId = 1;
const timers = new Map<number, number>();

const useToasts = create<ToastStore>((set, get) => ({
  items: [],
  push: (message, opts = {}) => {
    const id = nextId++;
    set((s) => ({ items: [...s.items.slice(-2), { id, message, ...opts }] }));
    const ms = opts.duration ?? (opts.action ? 6000 : 3200);
    if (typeof window !== 'undefined') {
      timers.set(
        id,
        window.setTimeout(() => get().dismiss(id), ms),
      );
    }
    return id;
  },
  dismiss: (id) => {
    const t = timers.get(id);
    if (t) window.clearTimeout(t);
    timers.delete(id);
    set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
  },
}));

/** Show a toast from anywhere: toast('Saved'), toast.success('…'), toast.error('…'). */
export function toast(message: string, opts?: ToastOptions): number {
  return useToasts.getState().push(message, opts);
}
toast.success = (message: string, opts?: ToastOptions) => toast(message, { ...opts, kind: 'success' });
toast.error = (message: string, opts?: ToastOptions) => toast(message, { ...opts, kind: 'error', duration: opts?.duration ?? 5000 });
toast.dismiss = (id: number) => useToasts.getState().dismiss(id);

/** Mounted once by the app shell. */
export function Toaster({ noDock }: { noDock?: boolean }) {
  const items = useToasts((s) => s.items);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div className={cx('ui-toasts', noDock && 'ui-toasts--no-dock')} aria-live="polite" aria-atomic="false">
      <AnimatePresence initial={false}>
        {items.map((t) => (
          <motion.div
            key={t.id}
            layout
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={cx('glass', 'glass--strong', 'ui-toast', t.kind === 'error' && 'ui-toast--error')}
            initial={{ opacity: 0, y: 24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96, transition: { duration: 0.18 } }}
            transition={SPRING_SNAPPY}
          >
            <span className="ui-toast__icon" aria-hidden>
              {t.icon ?? (t.kind === 'error' ? <CircleAlert /> : t.kind === 'success' ? <Check /> : <Sparkles />)}
            </span>
            <span className="ui-toast__msg">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="ui-toast__action"
                onClick={() => {
                  t.action?.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
