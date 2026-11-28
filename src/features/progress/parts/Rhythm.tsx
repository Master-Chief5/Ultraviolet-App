import { memo } from 'react';
import { Flame, Gauge, Sparkles } from 'lucide-react';
import type { Pace, ProgressSummary, StreakInfo } from '@/lib/stats';
import { MotionGlass, ProgressBar, cx, fadeUp } from '@/ui';
import { formatPace, milestoneProgress, projection, streakLine } from '../lib/journey';
import { CountUp } from './CountUp';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function Stat({ label, value, unit, big }: { label: string; value: number; unit: string; big?: boolean }) {
  return (
    <div className={cx('progress-stat', big && 'progress-stat--big')}>
      <span className="eyebrow eyebrow--muted">{label}</span>
      <span className="progress-stat__value tabular">
        <CountUp value={value} />
      </span>
      <span className="progress-stat__unit">{unit}</span>
    </div>
  );
}

export const Rhythm = memo(function Rhythm({ summary, streak, pace }: { summary: ProgressSummary; streak: StreakInfo; pace: Pace }) {
  const line = streakLine(streak);
  const complete = summary.chaptersRead >= summary.chaptersTotal;
  const proj = projection(pace, complete);
  const next = milestoneProgress(summary.fraction, summary.versesRead, summary.versesTotal);

  return (
    <MotionGlass as="section" variants={fadeUp} className="progress-card progress-rhythm" aria-labelledby="progress-rhythm-title" sheen>
      <h2 id="progress-rhythm-title" className="progress-card__title">
        <Flame strokeWidth={1.7} aria-hidden /> Rhythm
      </h2>

      <div className="progress-rhythm__stats">
        <Stat big label="Current streak" value={streak.current} unit={plural(streak.current, 'day', 'days')} />
        <Stat label="Longest" value={streak.longest} unit={plural(streak.longest, 'day', 'days')} />
        <Stat label="Days read" value={streak.totalDays} unit="in all" />
      </div>
      <p className={cx('progress-rhythm__line', `progress-rhythm__line--${line.tone}`)}>{line.text}</p>

      <div className="progress-rhythm__block">
        <div className="progress-rhythm__head">
          <Gauge strokeWidth={1.7} aria-hidden />
          <span className="eyebrow eyebrow--muted">Pace · last 30 days</span>
        </div>
        <p className="progress-rhythm__pace">{formatPace(pace.chaptersPerDay)}</p>
        <p className="progress-rhythm__proj" data-testid="progress-projection">
          {proj.text}
        </p>
      </div>

      <div className="progress-rhythm__block">
        <div className="progress-rhythm__head">
          <Sparkles strokeWidth={1.7} aria-hidden />
          <span className="eyebrow eyebrow--muted">Next milestone</span>
        </div>
        {next ? (
          <>
            <p className="progress-rhythm__pace">
              {next.label} of the Bible
              <span className="progress-rhythm__togo tabular">
                {next.versesToGo.toLocaleString()} {plural(next.versesToGo, 'verse', 'verses')} to go
              </span>
            </p>
            <ProgressBar value={next.progress} label={`Toward ${next.label} of the Bible`} className="progress-rhythm__bar" />
          </>
        ) : (
          <p className="progress-rhythm__pace">Every milestone reached.</p>
        )}
      </div>
    </MotionGlass>
  );
});
