import { useEffect, useRef, useState, type CSSProperties } from 'react';
import './backdrop.css';
import { SceneEngine, type BackdropQuality, type BackdropStats } from './engine';
import { GRAIN_TILE, grainTileUrl } from './grain';
import { SCENES, currentScene, getScene, isSceneId, type SceneId } from './scenes';

export interface BackdropProps {
  /** Which time of day to show. Changing it cross-fades over ~2 s. */
  scene: SceneId;
  /** 0..1 extra darkening for reading focus, animated smoothly. Default 0. */
  dim?: number;
  /** Freeze the animation; the last frame stays on screen. */
  paused?: boolean;
  /**
   * Render one still, composed frame with no parallax. When omitted the OS "reduce motion"
   * preference decides; pass `true` to force stillness or `false` to force motion.
   */
  reducedMotion?: boolean;
  /** Animated film-grain overlay. Default true. */
  grain?: boolean;
  /** Subtle pointer / device-tilt parallax (never asks for permission). Default true. */
  interactive?: boolean;
  /** 'auto' adapts resolution and detail to the device. Default 'auto'. */
  quality?: BackdropQuality;
  className?: string;
  /** Dev/screenshots: render at exactly this shader time (seconds) and never advance. */
  frozenTime?: number;
  /** Dev: frame statistics, roughly twice a second while animating. */
  onStats?: (stats: BackdropStats) => void;
}

type Mode = 'pending' | 'live' | 'fallback';

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof matchMedia === 'function' && matchMedia(REDUCE_QUERY).matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia(REDUCE_QUERY);
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

/**
 * The living backdrop: a fixed, full-viewport, non-interactive layer to mount once behind the app.
 * A CSS painting of the scene is always present underneath, so there is never a blank frame; the
 * WebGL picture fades in over it when its first frame is ready and fades back out if the context
 * is lost.
 */
export function Backdrop({
  scene,
  dim = 0,
  paused = false,
  reducedMotion,
  grain = true,
  interactive = true,
  quality = 'auto',
  className,
  frozenTime,
  onStats,
}: BackdropProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<SceneEngine | null>(null);
  const [mode, setMode] = useState<Mode>('pending');
  const [grainImage, setGrainImage] = useState<string | null>(null);
  const [grainSize, setGrainSize] = useState(GRAIN_TILE);

  const osReduced = usePrefersReducedMotion();
  const reduced = reducedMotion ?? osReduced;
  const activeScene: SceneId = isSceneId(scene) ? scene : currentScene();
  const level = Number.isFinite(dim) ? Math.min(1, Math.max(0, dim)) : 0;
  const frozen = typeof frozenTime === 'number' && Number.isFinite(frozenTime) ? frozenTime : null;

  // The engine is created once per mount; it reads whatever the props are at that moment.
  const latest = useRef({ activeScene, level, paused, reduced, interactive, quality, frozen, onStats });
  latest.current = { activeScene, level, paused, reduced, interactive, quality, frozen, onStats };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let alive = true;
    let engine: SceneEngine | null = null;
    const now = latest.current;
    try {
      engine = new SceneEngine(stage, {
        scene: now.activeScene,
        dim: now.level,
        paused: now.paused,
        reducedMotion: now.reduced,
        interactive: now.interactive,
        quality: now.quality,
        frozenTime: now.frozen,
        onReady: () => {
          if (alive) setMode('live');
        },
        onLost: () => {
          if (alive) setMode('fallback');
        },
        onStats: (stats) => {
          if (alive) latest.current.onStats?.(stats);
        },
      });
    } catch {
      // the CSS painting carries on alone
      setMode('fallback');
    }
    engineRef.current = engine;
    return () => {
      alive = false;
      engineRef.current = null;
      engine?.destroy();
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setScene(activeScene);
  }, [activeScene]);
  useEffect(() => {
    engineRef.current?.setDim(level);
  }, [level]);
  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);
  useEffect(() => {
    engineRef.current?.setReducedMotion(reduced);
  }, [reduced]);
  useEffect(() => {
    engineRef.current?.setInteractive(interactive);
  }, [interactive]);
  useEffect(() => {
    engineRef.current?.setQuality(quality);
  }, [quality]);
  useEffect(() => {
    engineRef.current?.setFrozenTime(frozen);
  }, [frozen]);

  useEffect(() => {
    if (!grain) return;
    setGrainImage(grainTileUrl());
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    setGrainSize(Math.round((GRAIN_TILE / dpr) * 100) / 100);
  }, [grain]);

  const info = getScene(activeScene);
  const classes = ['scene-root'];
  if (mode === 'live') classes.push('scene-root--live');
  if (mode === 'fallback') classes.push('scene-root--fallback');
  if (paused) classes.push('scene-root--paused');
  if (reduced || frozen != null) classes.push('scene-root--still');
  if (className) classes.push(className);

  const style = {
    '--scene-sky': info.themeColor,
    '--scene-ground': info.groundColor,
    '--scene-shade': mode === 'live' ? 0 : level * 0.64,
    '--scene-grain-image': grainImage ?? 'none',
    '--scene-grain-size': `${grainSize}px`,
  } as CSSProperties;

  return (
    <div
      className={classes.join(' ')}
      style={style}
      aria-hidden="true"
      data-scene={activeScene}
      data-mode={mode}
    >
      <div className="scene-bleed scene-bleed--top" />
      <div className="scene-bleed scene-bleed--bottom" />
      <div className="scene-frame">
        {SCENES.map((s) => (
          <div
            key={s.id}
            className={s.id === activeScene ? 'scene-fallback scene-fallback--active' : 'scene-fallback'}
            style={{ backgroundImage: s.cssFallback, '--scene-glow': s.cssGlow } as CSSProperties}
          />
        ))}
        <div className="scene-stage" ref={stageRef} />
        <div className="scene-shade" />
        {grain && grainImage ? <div className="scene-grain" /> : null}
      </div>
    </div>
  );
}
