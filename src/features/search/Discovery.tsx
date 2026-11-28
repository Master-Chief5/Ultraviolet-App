import { Clock, Sparkles, X } from 'lucide-react';
import { Chip, IconButton, MotionGlass, fadeUp, stagger } from '@/ui';
import { motion } from 'motion/react';
import type { TopicSummary } from '@/search/types';
import { DISCOVERY } from './lib/discovery';

export function Discovery({
  recent,
  featured,
  onQuery,
  onTopic,
  onRemoveRecent,
  onClearRecent,
}: {
  recent: string[];
  featured: TopicSummary[];
  onQuery: (q: string) => void;
  onTopic: (name: string) => void;
  onRemoveRecent: (q: string) => void;
  onClearRecent: () => void;
}) {
  return (
    <motion.div className="search-discover" variants={stagger(0.08, 0.1)} initial="hidden" animate="show">
      <div className="search-discover__groups">
        {DISCOVERY.map((g) => (
          <MotionGlass key={g.id} as="section" className="search-discover__group" variants={fadeUp} aria-labelledby={`sd-${g.id}`}>
            <h2 id={`sd-${g.id}`} className="display display--sm search-discover__title">
              {g.id === 'feel' ? (
                <>
                  When you <em>feel…</em>
                </>
              ) : (
                g.title
              )}
            </h2>
            <div className="row row--wrap search-chips">
              {g.chips.map((c) => (
                <Chip key={c.label} className="search-chip" onClick={() => onQuery(c.query)}>
                  {c.label}
                </Chip>
              ))}
            </div>
          </MotionGlass>
        ))}
      </div>

      <div className="search-discover__more">
        {recent.length > 0 && (
          <MotionGlass as="section" className="search-discover__group" variants={fadeUp} aria-labelledby="sd-recent">
            <div className="row row--between">
              <h2 id="sd-recent" className="eyebrow">
                Recent
              </h2>
              <button type="button" className="search-link" onClick={onClearRecent}>
                Clear
              </button>
            </div>
            <ul className="search-recent">
              {recent.map((q) => (
                <li key={q} className="search-recent__item">
                  <button type="button" className="search-recent__q" onClick={() => onQuery(q)}>
                    <Clock size={15} strokeWidth={1.7} aria-hidden />
                    <span className="truncate">{q}</span>
                  </button>
                  <IconButton size="sm" label={`Remove “${q}” from recent searches`} onClick={() => onRemoveRecent(q)}>
                    <X size={15} strokeWidth={1.8} aria-hidden />
                  </IconButton>
                </li>
              ))}
            </ul>
          </MotionGlass>
        )}
        {featured.length > 0 && (
          <MotionGlass as="section" className="search-discover__group" variants={fadeUp} aria-labelledby="sd-popular">
            <h2 id="sd-popular" className="eyebrow">
              Often sought
            </h2>
            <div className="row row--wrap search-chips">
              {featured.map((t) => (
                <Chip
                  key={t.id}
                  className="search-chip"
                  icon={<Sparkles size={14} strokeWidth={1.7} aria-hidden />}
                  onClick={() => onTopic(t.name)}
                  aria-label={`${t.title}, ${t.size} passages`}
                >
                  {t.title}
                </Chip>
              ))}
            </div>
          </MotionGlass>
        )}
      </div>
    </motion.div>
  );
}
