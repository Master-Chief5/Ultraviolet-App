import { memo } from 'react';
import type { Mark } from '../lib/milestones';
import { earnedCount } from '../lib/milestones';
import { MotionGlass, cx, fadeUp } from '@/ui';

export const Marks = memo(function Marks({ marks }: { marks: readonly Mark[] }) {
  const earned = earnedCount(marks);
  return (
    <MotionGlass as="section" variants={fadeUp} className="progress-card progress-marks" aria-labelledby="progress-marks-title">
      <header className="progress-card__header">
        <div>
          <span className="eyebrow">Milestones</span>
          <h2 id="progress-marks-title" className="display display--sm">
            Marks along the <em>way</em>
          </h2>
        </div>
        <p className="progress-card__aside tabular">
          {earned} of {marks.length} reached
        </p>
      </header>
      <ul className="progress-marks__row no-scrollbar" tabIndex={0} aria-label="Milestones, earned and upcoming">
        {marks.map((m) => (
          <li key={m.id} className={cx('progress-mark', m.earned ? 'progress-mark--earned' : 'progress-mark--ahead')} data-mark={m.id}>
            <span
              className="progress-mark__medal"
              aria-hidden
              style={{ ['--progress-mark' as string]: `${Math.round(m.progress * 360)}deg` }}
            >
              <span className="progress-mark__glyph">{m.glyph}</span>
            </span>
            <span className="progress-mark__title">{m.title}</span>
            <span className="progress-mark__detail">
              <span className="sr-only">{m.earned ? 'Reached: ' : 'Ahead: '}</span>
              {m.detail}
            </span>
          </li>
        ))}
      </ul>
    </MotionGlass>
  );
});
