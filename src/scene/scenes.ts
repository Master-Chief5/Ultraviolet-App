/** The four times of day the backdrop can show, plus the metadata the app needs around them. */

export type SceneId = 'dawn' | 'day' | 'dusk' | 'night';

export interface SceneInfo {
  id: SceneId;
  /** Evocative display name, e.g. for a scene picker. */
  name: string;
  /** One-line description. */
  description: string;
  /**
   * Multi-layer CSS `background` value approximating the scene. Used for thumbnails and painted
   * underneath the canvas so there is never a blank frame (and as the whole picture without WebGL).
   * Uses only percentages, so it scales to any box.
   */
  cssFallback: string;
  /** Accent colour that sits well on this scene. */
  accent: string;
  /** Colour for the browser chrome / status bar (`<meta name="theme-color">`): the top of the sky. */
  themeColor: string;
  /** Colour of the very bottom of the scene — use for overscroll / page background. */
  groundColor: string;
  /** A soft light bloom (CSS background value) gently animated over the fallback. */
  cssGlow: string;
}

export const SCENE_IDS: readonly SceneId[] = ['dawn', 'day', 'dusk', 'night'];

export const SCENES: SceneInfo[] = [
  {
    id: 'dawn',
    name: 'First Light',
    description: 'Rose and gold breaking over misted olive hills.',
    accent: '#f4b183',
    themeColor: '#2a1c2c',
    groundColor: '#0d0709',
    cssGlow: 'radial-gradient(ellipse 70% 30% at 30% 30%, rgba(255,190,140,0.5), rgba(255,160,120,0) 70%)',
    cssFallback: [
      'radial-gradient(ellipse 85% 34% at 30% 31%, rgba(255,196,146,0.6) 0%, rgba(240,150,120,0.24) 42%, rgba(240,150,120,0) 72%)',
      'radial-gradient(ellipse 130% 34% at 12% 112%, #0f080b 0 60%, rgba(15,8,11,0) 61%)',
      'radial-gradient(ellipse 120% 42% at 92% 104%, #1d1016 0 60%, rgba(29,16,22,0) 61%)',
      'radial-gradient(ellipse 150% 46% at 30% 92%, #3a2029 0 60%, rgba(58,32,41,0) 61.5%)',
      'radial-gradient(ellipse 150% 40% at 78% 76%, #63394a 0 60%, rgba(99,57,74,0) 62%)',
      'linear-gradient(180deg, #2a1c2c 0%, #5c3348 14%, #a85d62 25%, #e09a78 33%, #a8686a 40%, #6e4252 52%, #3a2029 74%, #0d0709 100%)',
    ].join(', '),
  },
  {
    id: 'day',
    name: 'Golden Hour',
    description: 'Honeyed light pouring through dust over quiet dunes.',
    accent: '#f8c471',
    themeColor: '#3b2714',
    groundColor: '#0e0804',
    cssGlow: 'radial-gradient(ellipse 60% 30% at 68% 20%, rgba(255,214,140,0.5), rgba(255,190,110,0) 70%)',
    cssFallback: [
      'radial-gradient(ellipse 80% 36% at 68% 20%, rgba(255,222,160,0.62) 0%, rgba(240,170,90,0.26) 42%, rgba(240,170,90,0) 74%)',
      'radial-gradient(ellipse 130% 34% at 88% 112%, #120a05 0 60%, rgba(18,10,5,0) 61%)',
      'radial-gradient(ellipse 120% 42% at 8% 104%, #24150a 0 60%, rgba(36,21,10,0) 61%)',
      'radial-gradient(ellipse 150% 46% at 70% 92%, #4a2e14 0 60%, rgba(74,46,20,0) 61.5%)',
      'radial-gradient(ellipse 150% 40% at 22% 76%, #7c5326 0 60%, rgba(124,83,38,0) 62%)',
      'linear-gradient(180deg, #3b2714 0%, #6e4a1f 16%, #a9772f 30%, #c9984a 40%, #8a5f2a 52%, #4a2e14 72%, #0e0804 100%)',
    ].join(', '),
  },
  {
    id: 'dusk',
    name: 'Evening Fire',
    description: 'Embers rising as the last light burns along the ridge.',
    accent: '#f29b6b',
    themeColor: '#1b1228',
    groundColor: '#0a0608',
    cssGlow: 'radial-gradient(ellipse 80% 22% at 34% 35%, rgba(255,140,80,0.5), rgba(240,100,60,0) 70%)',
    cssFallback: [
      'radial-gradient(ellipse 95% 26% at 34% 35%, rgba(255,150,84,0.62) 0%, rgba(220,90,60,0.26) 44%, rgba(220,90,60,0) 74%)',
      'radial-gradient(ellipse 130% 34% at 14% 112%, #0c0709 0 60%, rgba(12,7,9,0) 61%)',
      'radial-gradient(ellipse 120% 42% at 90% 104%, #190d12 0 60%, rgba(25,13,18,0) 61%)',
      'radial-gradient(ellipse 150% 46% at 34% 92%, #2f151c 0 60%, rgba(47,21,28,0) 61.5%)',
      'radial-gradient(ellipse 150% 40% at 76% 76%, #52222b 0 60%, rgba(82,34,43,0) 62%)',
      'linear-gradient(180deg, #1b1228 0%, #3c1a36 14%, #7d2c40 25%, #cf5c38 34%, #8a3438 41%, #52222b 54%, #2f151c 74%, #0a0608 100%)',
    ].join(', '),
  },
  {
    id: 'night',
    name: 'Night Watch',
    description: 'Stars over sleeping hills, a lamp-lit village far below.',
    accent: '#e8c08a',
    themeColor: '#0b0d1f',
    groundColor: '#07060b',
    cssGlow: 'radial-gradient(ellipse 46% 22% at 70% 16%, rgba(240,226,200,0.32), rgba(200,190,220,0) 70%)',
    cssFallback: [
      'radial-gradient(ellipse 50% 24% at 70% 16%, rgba(244,230,204,0.34) 0%, rgba(150,140,190,0.14) 44%, rgba(150,140,190,0) 74%)',
      'radial-gradient(ellipse 110% 20% at 36% 41%, rgba(214,120,70,0.34) 0%, rgba(214,120,70,0) 70%)',
      'radial-gradient(ellipse 130% 34% at 86% 112%, #08070c 0 60%, rgba(8,7,12,0) 61%)',
      'radial-gradient(ellipse 120% 42% at 10% 104%, #0e0c16 0 60%, rgba(14,12,22,0) 61%)',
      'radial-gradient(ellipse 150% 46% at 66% 92%, #171425 0 60%, rgba(23,20,37,0) 61.5%)',
      'radial-gradient(ellipse 150% 40% at 24% 76%, #241d36 0 60%, rgba(36,29,54,0) 62%)',
      'linear-gradient(180deg, #0b0d1f 0%, #141530 18%, #261d3c 32%, #3c2640 40%, #241d36 52%, #171425 72%, #07060b 100%)',
    ].join(', '),
  },
];

const BY_ID: Record<SceneId, SceneInfo> = {
  dawn: SCENES[0],
  day: SCENES[1],
  dusk: SCENES[2],
  night: SCENES[3],
};

/** Look up a scene's metadata. Unknown ids fall back to the scene for the current hour. */
export function getScene(id: SceneId): SceneInfo {
  return BY_ID[id] ?? BY_ID[currentScene()];
}

export function isSceneId(value: unknown): value is SceneId {
  return value === 'dawn' || value === 'day' || value === 'dusk' || value === 'night';
}

/**
 * Scene for an hour of the day (0–23; fractional and out-of-range hours are normalised):
 * 05–09 dawn, 09–16 day, 16–20 dusk, otherwise night.
 */
export function sceneForHour(hour: number): SceneId {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12;
  if (h >= 5 && h < 9) return 'dawn';
  if (h >= 9 && h < 16) return 'day';
  if (h >= 16 && h < 20) return 'dusk';
  return 'night';
}

/** Scene for a moment in local time (defaults to now). */
export function currentScene(date: Date = new Date()): SceneId {
  return sceneForHour(date.getHours() + date.getMinutes() / 60);
}
