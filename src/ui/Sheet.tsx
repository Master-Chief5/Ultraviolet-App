import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { X } from 'lucide-react';
import { SPRING_SHEET } from './motion';
import { IconButton, cx } from './primitives';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Visible heading (also the accessible name). */
  title?: ReactNode;
  /** Accessible name when there is no visible title */
  ariaLabel?: string;
  children: ReactNode;
  /** Sticky footer area (buttons) */
  footer?: ReactNode;
  /** Hide the close (X) button */
  hideClose?: boolean;
  /** Prevent closing via scrim / Escape / drag (for must-answer dialogs) */
  modal?: boolean;
  className?: string;
  /** Max width in px (default 640) */
  width?: number;
}

let openSheets = 0;

/**
 * A bottom sheet on phones, a centred dialog on wider screens. Portalled to <body>,
 * traps focus loosely, closes on Escape / scrim tap / drag-down, and locks page scroll.
 */
export function Sheet({ open, onClose, title, ariaLabel, children, footer, hideClose, modal, className, width }: SheetProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element | null>(null);
  const drag = useDragControls();

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement;
    openSheets++;
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const t = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const target = panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel;
      target.focus({ preventScroll: true });
    }, 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modal) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = panel.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      openSheets = Math.max(0, openSheets - 1);
      if (openSheets === 0) document.documentElement.style.overflow = prevOverflow;
      const el = lastFocus.current;
      if (el instanceof HTMLElement && document.contains(el)) el.focus({ preventScroll: true });
    };
  }, [open, modal, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="scrim"
            className="ui-sheet__scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={modal ? undefined : onClose}
            aria-hidden
          />
          <div key="wrap" className="ui-sheet__wrap">
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={title ? titleId : undefined}
              aria-label={title ? undefined : ariaLabel}
              tabIndex={-1}
              className={cx('glass', 'glass--strong', 'ui-sheet', className)}
              style={width ? { width: `min(100%, ${width}px)` } : undefined}
              initial={{ y: '100%', opacity: 0.6 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={SPRING_SHEET}
              drag={modal ? false : 'y'}
              dragControls={drag}
              dragListener={false}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 120 || info.velocity.y > 700) onClose();
              }}
            >
              <div className="ui-sheet__grab" onPointerDown={(e) => !modal && drag.start(e)} aria-hidden />
              {(title || !hideClose) && (
                <div className="ui-sheet__header">
                  <h2 id={titleId} className="ui-sheet__title">
                    {title}
                  </h2>
                  {!hideClose && !modal && (
                    <IconButton label="Close" onClick={onClose}>
                      <X />
                    </IconButton>
                  )}
                </div>
              )}
              <div className="ui-sheet__body">{children}</div>
              {footer && <div className="ui-sheet__footer">{footer}</div>}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
