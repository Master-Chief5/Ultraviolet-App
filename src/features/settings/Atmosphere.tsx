/** Atmosphere: the backdrop scene (live), motion, film grain, haptics. */
import { motion } from 'motion/react';
import { Film, Vibrate } from 'lucide-react';
import { useSettings, type ScenePref } from '@/store';
import { SCENES, currentScene } from '@/scene';
import { haptic } from '@/lib/platform';
import { RowItem, Segmented, SPRING_SOFT, Switch, cx } from '@/ui';
import { Block, ICON, Section } from './parts';

interface Tile {
  id: ScenePref;
  name: string;
  description: string;
  background: string;
}

function tiles(): Tile[] {
  const now = SCENES.find((s) => s.id === currentScene()) ?? SCENES[0];
  return [
    { id: 'auto', name: 'Follow the time of day', description: `Now: ${now.name}`, background: now.cssFallback },
    ...SCENES.map((s) => ({ id: s.id, name: s.name, description: s.description, background: s.cssFallback })),
  ];
}

export function AtmosphereSection() {
  const scene = useSettings((s) => s.scene);
  const motionPref = useSettings((s) => s.motion);
  const grain = useSettings((s) => s.grain);
  const haptics = useSettings((s) => s.haptics);
  const update = useSettings((s) => s.update);
  const list = tiles();

  return (
    <Section id="atmosphere" title="Atmosphere">
      <Block label="Scene" hint="Changes behind you as you choose">
        <div role="radiogroup" aria-label="Scene" className="settings-scenes">
          {list.map((t, i) => {
            const checked = t.id === scene;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                title={t.description}
                className={cx('settings-scene', t.id === 'auto' && 'settings-scene--auto', checked && 'is-checked')}
                onClick={() => update({ scene: t.id })}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  update({ scene: list[(i + step + list.length) % list.length].id });
                  const group = e.currentTarget.parentElement;
                  requestAnimationFrame(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
                }}
              >
                <span className="settings-scene__art" style={{ background: t.background }} aria-hidden>
                  {checked && <motion.span layoutId="settings-scene-ring" className="settings-scene__ring" transition={SPRING_SOFT} />}
                </span>
                <span className="settings-scene__name">{t.name}</span>
                <span className="settings-scene__desc">{t.description}</span>
              </button>
            );
          })}
        </div>
      </Block>

      <Block label="Motion">
        <Segmented
          label="Motion"
          block
          value={motionPref}
          onChange={(v) => update({ motion: v })}
          options={[
            { value: 'system', label: 'System' },
            { value: 'full', label: 'Full' },
            { value: 'reduced', label: 'Reduced' },
          ]}
        />
      </Block>

      <RowItem
        icon={<Film {...ICON} />}
        title="Film grain"
        description="A faint texture over the scene"
        trailing={<Switch checked={grain} onChange={(v) => update({ grain: v })} label="Film grain" />}
      />
      <RowItem
        icon={<Vibrate {...ICON} />}
        title="Haptics"
        description="Soft taps on supported phones"
        trailing={
          <Switch
            checked={haptics}
            onChange={(v) => {
              update({ haptics: v });
              if (v) haptic(12);
            }}
            label="Haptics"
          />
        }
      />
    </Section>
  );
}
