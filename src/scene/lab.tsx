/**
 * Scene lab — a dev-only page (/scene-lab.html) for looking at the backdrop on its own:
 * every prop is a control, a sample glass UI can be laid over it to judge legibility, and all of
 * it can be driven from the URL for scripted screenshots.
 */
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/cormorant/index.css';
import '@fontsource-variable/newsreader/index.css';
import '@fontsource-variable/dm-sans/index.css';
import './lab.css';
import { Backdrop } from './Backdrop';
import type { BackdropQuality, BackdropStats } from './engine';
import { SCENES, currentScene, isSceneId, type SceneId } from './scenes';

const params = new URLSearchParams(window.location.search);

function flag(name: string, fallback: boolean): boolean {
  const value = params.get(name);
  if (value == null) return fallback;
  return value !== '0' && value !== 'false';
}

function numberParam(name: string): number | undefined {
  const raw = params.get(name);
  if (raw == null || raw === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

// ?nogl=1 — pretend WebGL does not exist so the CSS fallback can be inspected
if (flag('nogl', false)) {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
    return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
  } as typeof HTMLCanvasElement.prototype.getContext;
}

// ?slow=N — burn N ms of main thread every frame to exercise adaptive quality
const slowMs = numberParam('slow') ?? 0;
if (slowMs > 0) {
  const burn = () => {
    const until = performance.now() + slowMs;
    while (performance.now() < until) {
      /* busy */
    }
    requestAnimationFrame(burn);
  };
  requestAnimationFrame(burn);
}

interface LabHandle {
  setScene: (scene: SceneId) => void;
  setDim: (dim: number) => void;
  remount: (times: number, gapMs?: number) => Promise<void>;
  stats: () => BackdropStats | null;
  log: () => string[];
}

declare global {
  interface Window {
    __sceneLab?: LabHandle;
  }
}

const QUALITIES: BackdropQuality[] = ['auto', 'low', 'high'];

function SampleUi({ scene }: { scene: SceneId }) {
  const info = SCENES.find((s) => s.id === scene) ?? SCENES[0];
  return (
    <div className="lab-ui">
      <header className="lab-ui__header">
        <p className="lab-ui__eyebrow">Saturday · 28 November</p>
        <h1 className="lab-ui__title">Selah</h1>
        <p className="lab-ui__sub">{info.name} — pause, read, reflect.</p>
      </header>

      <article className="lab-glass lab-card">
        <p className="lab-card__label" style={{ color: info.accent }}>
          Today’s reading · Psalm 121
        </p>
        <p className="lab-card__verse">
          I lift up my eyes to the hills. From where does my help come? My help comes from the Lord, who made
          heaven and earth.
        </p>
        <p className="lab-card__ref">Psalm 121:1–2</p>
        <div className="lab-card__actions">
          <span className="lab-pill lab-pill--accent" style={{ borderColor: info.accent, color: info.accent }}>
            Read
          </span>
          <span className="lab-pill">Reflect</span>
        </div>
      </article>

      <div className="lab-row">
        <div className="lab-glass lab-stat">
          <span className="lab-stat__value">37%</span>
          <span className="lab-stat__label">of Scripture read</span>
        </div>
        <div className="lab-glass lab-stat">
          <span className="lab-stat__value">12</span>
          <span className="lab-stat__label">day rhythm</span>
        </div>
      </div>

      <article className="lab-glass lab-card lab-card--note">
        <p className="lab-card__label">Reflection</p>
        <p className="lab-card__body">
          The hills did not move, but the light on them did. Small text like this, at a secondary weight, has to
          stay comfortable to read over every part of the scene.
        </p>
      </article>

      <nav className="lab-glass lab-dock">
        <span className="lab-dock__item lab-dock__item--active" style={{ color: info.accent }}>
          Today
        </span>
        <span className="lab-dock__item">Bible</span>
        <span className="lab-dock__item">Search</span>
        <span className="lab-dock__item">Journal</span>
      </nav>
    </div>
  );
}

function Lab() {
  const initialScene = params.get('scene');
  const [scene, setScene] = useState<SceneId>(isSceneId(initialScene) ? initialScene : currentScene());
  const [dim, setDim] = useState(() => Math.min(1, Math.max(0, numberParam('dim') ?? 0)));
  const [paused, setPaused] = useState(flag('paused', false));
  const [reduced, setReduced] = useState<boolean | undefined>(params.has('rm') ? flag('rm', false) : undefined);
  const [grain, setGrain] = useState(flag('grain', true));
  const [interactive, setInteractive] = useState(flag('interactive', true));
  const [quality, setQuality] = useState<BackdropQuality>(() => {
    const q = params.get('q');
    return q === 'low' || q === 'high' ? q : 'auto';
  });
  const [ui, setUi] = useState(flag('ui', false));
  const [panel] = useState(flag('panel', true));
  const [mounted, setMounted] = useState(true);
  const [epoch, setEpoch] = useState(0);
  const [stats, setStats] = useState<BackdropStats | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const frozenTime = useMemo(() => numberParam('t'), []);

  const statsRef = useRef<BackdropStats | null>(null);
  const eventsRef = useRef<string[]>([]);
  const onStats = useCallback((next: BackdropStats) => {
    const prev = statsRef.current;
    if (prev && (prev.level !== next.level || prev.still !== next.still)) {
      const line = `${(performance.now() / 1000).toFixed(1)}s  level ${prev.level}→${next.level}${next.still ? ' (still)' : ''}  ${next.width}×${next.height}`;
      eventsRef.current = [...eventsRef.current, line].slice(-8);
      setEvents(eventsRef.current);
    }
    statsRef.current = next;
    setStats(next);
  }, []);

  const remount = useCallback(async (times: number, gapMs = 60) => {
    const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    for (let i = 0; i < times; i++) {
      setMounted(false);
      await wait(gapMs);
      setEpoch((e) => e + 1);
      setMounted(true);
      await wait(gapMs);
    }
  }, []);

  useEffect(() => {
    window.__sceneLab = {
      setScene,
      setDim,
      remount,
      stats: () => statsRef.current,
      log: () => eventsRef.current,
    };
    return () => {
      delete window.__sceneLab;
    };
  }, [remount]);

  return (
    <>
      {mounted ? (
        <Backdrop
          key={epoch}
          scene={scene}
          dim={dim}
          paused={paused}
          reducedMotion={reduced}
          grain={grain}
          interactive={interactive}
          quality={quality}
          frozenTime={frozenTime}
          onStats={onStats}
        />
      ) : null}

      {ui ? <SampleUi scene={scene} /> : null}

      {panel ? (
        <aside className="lab-panel">
          <div className="lab-panel__row">
            {SCENES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={s.id === scene ? 'lab-btn lab-btn--on' : 'lab-btn'}
                onClick={() => setScene(s.id)}
                title={s.description}
              >
                <span className="lab-swatch" style={{ background: s.cssFallback }} />
                {s.name}
              </button>
            ))}
          </div>
          <label className="lab-panel__row lab-panel__field">
            <span>dim {dim.toFixed(2)}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={dim}
              onChange={(e) => setDim(Number(e.target.value))}
            />
          </label>
          <div className="lab-panel__row lab-panel__checks">
            <label>
              <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> paused
            </label>
            <label>
              <input
                type="checkbox"
                checked={reduced === true}
                onChange={(e) => setReduced(e.target.checked ? true : undefined)}
              />{' '}
              reduced motion
            </label>
            <label>
              <input type="checkbox" checked={grain} onChange={(e) => setGrain(e.target.checked)} /> grain
            </label>
            <label>
              <input type="checkbox" checked={interactive} onChange={(e) => setInteractive(e.target.checked)} />{' '}
              parallax
            </label>
            <label>
              <input type="checkbox" checked={ui} onChange={(e) => setUi(e.target.checked)} /> sample UI
            </label>
          </div>
          <div className="lab-panel__row">
            {QUALITIES.map((q) => (
              <button
                key={q}
                type="button"
                className={q === quality ? 'lab-btn lab-btn--on' : 'lab-btn'}
                onClick={() => setQuality(q)}
              >
                {q}
              </button>
            ))}
            <button type="button" className="lab-btn" onClick={() => void remount(20)}>
              remount ×20
            </button>
          </div>
          <pre className="lab-panel__stats">
            {stats
              ? [
                  `${stats.running ? stats.fps.toFixed(0).padStart(3) + ' fps' : 'idle   '}  ${stats.frameMs.toFixed(1)} ms/frame  gpu ${stats.gpuMs == null ? 'n/a' : stats.gpuMs.toFixed(2) + ' ms'}`,
                  `level ${stats.level}${stats.still ? ' · still' : ''}  ${stats.width}×${stats.height}  ×${stats.scale.toFixed(2)}  ${stats.api}  layers ${stats.layers}`,
                  frozenTime != null ? `frozen at t=${frozenTime}` : '',
                  ...events,
                ]
                  .filter(Boolean)
                  .join('\n')
              : 'no frames yet (CSS fallback)'}
          </pre>
        </aside>
      ) : null}
    </>
  );
}

const container = document.getElementById('scene-lab');
if (container) {
  const tree = flag('strict', true) ? (
    <StrictMode>
      <Lab />
    </StrictMode>
  ) : (
    <Lab />
  );
  createRoot(container).render(tree);
}
