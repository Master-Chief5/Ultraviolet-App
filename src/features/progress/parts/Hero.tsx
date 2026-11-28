import { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { Sun } from 'lucide-react';
import { to } from '@/app/routes';
import { TOTAL_BOOKS } from '@/lib/canon';
import { formatPercent, type ProgressSummary, type Tally } from '@/lib/stats';
import { useMediaQuery } from '@/hooks/useMotionPref';
import { Button, ProgressRing, blurIn, fadeUp, stagger } from '@/ui';
import { encouragement, splitPercent } from '../lib/journey';
import { CountUp } from './CountUp';
import { JourneyRing } from './JourneyRing';

const num = (n: number) => n.toLocaleString();

function Percent({ value, className }: { value: number; className?: string }) {
  return (
    <CountUp
      value={value}
      className={className}
      format={(n) => {
        const { value: digits, sign } = splitPercent(formatPercent(n));
        return `${digits}${sign}`;
      }}
    />
  );
}

function TestamentStat({ name, tally }: { name: string; tally: Tally }) {
  return (
    <div className="progress-testament">
      <ProgressRing value={tally.fraction} size={58} stroke={5} label={`${name}: ${formatPercent(tally.fraction)} read`}>
        <span className="progress-testament__pct tabular">{formatPercent(tally.fraction)}</span>
      </ProgressRing>
      <div className="progress-testament__text">
        <span className="progress-testament__name">{name}</span>
        <span className="progress-testament__meta tabular">
          {num(tally.chaptersRead)} of {num(tally.chaptersTotal)} chapters
        </span>
      </div>
    </div>
  );
}

export const Hero = memo(function Hero({ summary }: { summary: ProgressSummary }) {
  const navigate = useNavigate();
  const wide = useMediaQuery('(min-width: 900px)');
  const small = useMediaQuery('(max-width: 359px)');
  const size = wide ? 300 : small ? 236 : 264;
  const empty = summary.chaptersRead === 0;
  const { value: digits } = splitPercent(formatPercent(summary.fraction));

  return (
    <motion.section className="progress-hero" aria-labelledby="progress-hero-title" variants={stagger(0.09, 0.05)}>
      <h2 id="progress-hero-title" className="sr-only">
        How much of the Bible you have read: {formatPercent(summary.fraction)}
      </h2>
      <motion.div variants={fadeUp} className="progress-hero__ring">
        <JourneyRing value={summary.fraction} books={summary.books} size={size}>
          <div className="progress-hero__center">
            <span className="progress-hero__pct tabular" data-testid="progress-percent" data-value={digits}>
              <Percent value={summary.fraction} />
            </span>
            <span className="eyebrow eyebrow--muted">of the Bible</span>
          </div>
        </JourneyRing>
      </motion.div>

      <motion.p variants={blurIn} className="progress-hero__counts tabular">
        <span>
          <strong>{num(summary.chaptersRead)}</strong> of {num(summary.chaptersTotal)} chapters
        </span>
        <span className="progress-hero__dot" aria-hidden>
          ·
        </span>
        <span>
          <strong>{num(summary.versesRead)}</strong> of {num(summary.versesTotal)} verses
        </span>
        <span className="progress-hero__dot" aria-hidden>
          ·
        </span>
        <span>
          <strong>{summary.booksCompleted}</strong> of {TOTAL_BOOKS} books complete
        </span>
      </motion.p>

      <motion.p variants={blurIn} className="progress-hero__line">
        {encouragement(summary.fraction, summary.chaptersRead)}
      </motion.p>

      {empty && (
        <motion.div variants={fadeUp} className="progress-hero__cta">
          <Button variant="primary" size="lg" icon={<Sun strokeWidth={1.7} />} onClick={() => navigate(to.today())}>
            Begin today's reading
          </Button>
        </motion.div>
      )}

      <motion.div variants={fadeUp} className="progress-hero__testaments">
        <TestamentStat name="Old Testament" tally={summary.testaments.OT} />
        <TestamentStat name="New Testament" tally={summary.testaments.NT} />
      </motion.div>
    </motion.section>
  );
});
