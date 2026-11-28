import { useEffect, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { fadeUp, stagger } from './motion';
import { cx } from './primitives';
import { useChrome, type ChromeOptions } from '@/app/chrome';

export interface PageProps extends ChromeOptions {
  /** Small tracked-caps line above the title */
  eyebrow?: ReactNode;
  /** Large serif title. Omit for fully custom hero layouts. */
  title?: ReactNode;
  /** Buttons at the top-right */
  actions?: ReactNode;
  /** Content column width */
  width?: 'narrow' | 'wide';
  /** Sets document.title to "<docTitle> · Selah" */
  docTitle?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Standard screen scaffold: safe-area padding, a centred column, room for the floating tab bar,
 * an optional cinematic header, and staggered entrance of its direct children
 * (wrap sections in <PageSection> to take part in the stagger).
 *
 * `immersive` hides the tab bar (reader, composer, onboarding); `dim` (0..1) darkens the
 * backdrop behind this page for comfortable reading.
 */
export function Page({ eyebrow, title, actions, width = 'narrow', docTitle, className, children, immersive, dim }: PageProps) {
  useChrome({ immersive, dim });
  useEffect(() => {
    if (docTitle) document.title = `${docTitle} · Selah`;
    return () => {
      document.title = 'Selah';
    };
  }, [docTitle]);

  return (
    <motion.main
      className={cx('ui-page', width === 'wide' && 'ui-page--wide', immersive && 'ui-page--immersive', className)}
      variants={stagger(0.08, 0.04)}
      initial="hidden"
      animate="show"
    >
      {(title || eyebrow || actions) && (
        <motion.header className="ui-page__header" variants={fadeUp}>
          <div className="ui-page__titles">
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            {title && <h1 className="display display--md">{title}</h1>}
          </div>
          {actions && <div className="ui-page__actions">{actions}</div>}
        </motion.header>
      )}
      {children}
    </motion.main>
  );
}

/** A block inside <Page> that rises in as part of the page's entrance stagger. */
export function PageSection({
  children,
  className,
  as = 'section',
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'footer' | 'header' | 'nav';
  'aria-label'?: string;
  'aria-labelledby'?: string;
}) {
  const Tag = motion[as];
  return (
    <Tag className={className} variants={fadeUp} {...rest}>
      {children}
    </Tag>
  );
}
