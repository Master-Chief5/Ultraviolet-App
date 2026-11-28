/**
 * Art direction for each scene: every look is a flat set of shader uniforms. Colours are authored as
 * sRGB hex (optionally with a gain) and converted to linear light for the shader.
 */
import type { SceneId } from './scenes';

type Vec3 = readonly [number, number, number];
type Vec4 = readonly [number, number, number, number];

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** sRGB hex → linear RGB, optionally multiplied (values above 1 are fine; the grade rolls them off). */
export function lin(hex: string, gain = 1): Vec3 {
  const n = parseInt(hex.slice(1), 16);
  return [
    channel((n >> 16) & 255) * gain,
    channel((n >> 8) & 255) * gain,
    channel(n & 255) * gain,
  ];
}

export interface SceneLook {
  /** Added to the shared clock so every scene's still frame sits at a pleasing moment. */
  timeOffset: number;
  uSkyTop: Vec3;
  uSkyMid: Vec3;
  uSkyLow: Vec3;
  /** horizon height, mid-colour stop, top falloff power, darkening away from the light */
  uSkyCfg: Vec4;
  /** landscape seed, vertical spread of the ridge stack, feature frequency, strata contrast */
  uLand: Vec4;
  /** x (-1..1 across half the width), y (0..1), disc radius, disc gain */
  uSun: Vec4;
  uSunCol: Vec3;
  uGlowCol: Vec3;
  /** tight glow, wide glow, horizon band, god-rays */
  uGlow: Vec4;
  /** crescent offset (0 → plain sun disc), surface detail, halo ring, earthshine */
  uMoon: Vec4;
  uCloudLit: Vec3;
  uCloudDark: Vec3;
  /** coverage threshold, softness, opacity, scale */
  uCloud: Vec4;
  /** wind, horizontal stretch, rim-light gain, glow pickup */
  uCloudMove: Vec4;
  uRidgeFar: Vec3;
  uRidgeNear: Vec3;
  uHazeFar: Vec3;
  uHazeNear: Vec3;
  /** amplitude, roughness, crest sharpness, trees */
  uRidge: Vec4;
  /** fog density, light veil over land, crest rim light, fog drift */
  uHaze: Vec4;
  /** stars, milky way, hillside lights, twinkle depth */
  uStars: Vec4;
  /** intensity, rise speed, sideways drift, size */
  uMote: Vec4;
  /** rgb + kind (0 dust, 1 embers) */
  uMoteCol: Vec4;
  /** horizon band / hillside lamp colour */
  uLightCol: Vec3;
  /** exposure, saturation, contrast, vignette */
  uGrade: Vec4;
  uLift: Vec3;
  uTint: Vec3;
}

export type LookUniform = Exclude<keyof SceneLook, 'timeOffset'>;

/** Upload order; vec3 vs vec4 is taken from the array length. */
export const LOOK_UNIFORMS: readonly LookUniform[] = [
  'uSkyTop',
  'uSkyMid',
  'uSkyLow',
  'uSkyCfg',
  'uLand',
  'uSun',
  'uSunCol',
  'uGlowCol',
  'uGlow',
  'uMoon',
  'uCloudLit',
  'uCloudDark',
  'uCloud',
  'uCloudMove',
  'uRidgeFar',
  'uRidgeNear',
  'uHazeFar',
  'uHazeNear',
  'uRidge',
  'uHaze',
  'uStars',
  'uMote',
  'uMoteCol',
  'uLightCol',
  'uGrade',
  'uLift',
  'uTint',
];

const dawn: SceneLook = {
  timeOffset: 31,
  uSkyTop: lin('#3a2536'),
  uSkyMid: lin('#a65f6c'),
  uSkyLow: lin('#f3b27c'),
  uSkyCfg: [0.66, 0.42, 0.85, 0.22],
  uLand: [2.4, 0.56, 1.0, 0.25],
  uSun: [-0.36, 0.672, 0.03, 1.5],
  uSunCol: [1.0, 0.8, 0.56],
  uGlowCol: lin('#ffb27a'),
  uGlow: [0.9, 0.5, 0.45, 0.3],
  uMoon: [0, 0, 0, 0],
  uCloudLit: lin('#ffc9a6'),
  uCloudDark: lin('#5b3a55'),
  uCloud: [0.5, 0.22, 0.85, 1.0],
  uCloudMove: [1.0, 0.6, 4.0, 0.6],
  uRidgeFar: lin('#7d5064'),
  uRidgeNear: lin('#160c12'),
  uHazeFar: lin('#e2a58c'),
  uHazeNear: lin('#40242f'),
  uRidge: [1.0, 0.3, 0.15, 1.0],
  uHaze: [0.85, 0.9, 0.35, 1.0],
  uStars: [0, 0, 0, 0],
  uMote: [0.5, -0.02, 0.012, 1.0],
  uMoteCol: [...lin('#ffd9a8'), 0],
  uLightCol: lin('#ff9a6a'),
  uGrade: [1.0, 1.05, 0.25, 0.45],
  uLift: [0.006, 0.004, 0.004],
  uTint: [1.02, 1.0, 0.98],
};

const day: SceneLook = {
  timeOffset: 12,
  uSkyTop: lin('#553a1e'),
  uSkyMid: lin('#b07a34'),
  uSkyLow: lin('#eec27a'),
  uSkyCfg: [0.6, 0.45, 0.9, 0.2],
  uLand: [7.9, 0.52, 0.9, 0.5],
  uSun: [0.42, 0.8, 0.034, 1.8],
  uSunCol: [1.0, 0.9, 0.68],
  uGlowCol: lin('#ffc878'),
  uGlow: [0.9, 0.6, 0.25, 0.6],
  uMoon: [0, 0, 0, 0],
  uCloudLit: lin('#ffe3b0'),
  uCloudDark: lin('#8a5c30'),
  uCloud: [0.6, 0.25, 0.5, 1.0],
  uCloudMove: [1.0, 0.45, 4.0, 0.6],
  uRidgeFar: lin('#a57a44'),
  uRidgeNear: lin('#1e1107'),
  uHazeFar: lin('#e9bc76'),
  uHazeNear: lin('#4f3115'),
  uRidge: [1.1, 0.1, 0.6, 0.0],
  uHaze: [0.8, 1.0, 0.3, 1.0],
  uStars: [0, 0, 0, 0],
  uMote: [0.9, -0.015, 0.02, 1.0],
  uMoteCol: [...lin('#ffe0a0'), 0],
  uLightCol: lin('#ffb060'),
  uGrade: [1.0, 1.05, 0.25, 0.5],
  uLift: [0.006, 0.0045, 0.003],
  uTint: [1.02, 1.0, 0.97],
};

const dusk: SceneLook = {
  timeOffset: 57,
  uSkyTop: lin('#1a1330'),
  uSkyMid: lin('#7b2d47'),
  uSkyLow: lin('#ee6c3a'),
  uSkyCfg: [0.655, 0.4, 0.8, 0.25],
  uLand: [13.3, 0.56, 1.05, 0.2],
  uSun: [-0.3, 0.63, 0.03, 1.2],
  uSunCol: [1.0, 0.62, 0.34],
  uGlowCol: lin('#ff8a4a'),
  uGlow: [0.7, 0.45, 0.9, 0.2],
  uMoon: [0, 0, 0, 0],
  uCloudLit: lin('#ff8355'),
  uCloudDark: lin('#2b1733'),
  uCloud: [0.44, 0.2, 0.92, 1.0],
  uCloudMove: [0.8, 0.55, 5.0, 0.5],
  uRidgeFar: lin('#5d2a38'),
  uRidgeNear: lin('#0f080c'),
  uHazeFar: lin('#c9583f'),
  uHazeNear: lin('#3a1a22'),
  uRidge: [1.25, 0.45, 0.35, 0.3],
  uHaze: [0.8, 0.9, 0.4, 0.8],
  uStars: [0.25, 0, 0, 0.5],
  uMote: [1.0, 0.25, 0.015, 0.8],
  uMoteCol: [...lin('#ff9a4a'), 1],
  uLightCol: lin('#ff7a3a'),
  uGrade: [1.0, 1.08, 0.3, 0.5],
  uLift: [0.005, 0.0035, 0.005],
  uTint: [1.02, 0.99, 0.98],
};

const night: SceneLook = {
  timeOffset: 83,
  uSkyTop: lin('#090c22'),
  uSkyMid: lin('#1a1838'),
  uSkyLow: lin('#3d2740'),
  uSkyCfg: [0.62, 0.4, 0.8, 0.15],
  uLand: [21.7, 0.54, 0.95, 0.15],
  uSun: [0.44, 0.82, 0.026, 1.0],
  uSunCol: [1.0, 0.92, 0.76],
  uGlowCol: lin('#b9a9c9'),
  uGlow: [0.25, 0.12, 0.3, 0.05],
  uMoon: [0.55, 0.25, 0.04, 0.03],
  uCloudLit: lin('#57507a'),
  uCloudDark: lin('#0b0b1c'),
  uCloud: [0.56, 0.2, 0.75, 1.0],
  uCloudMove: [0.6, 0.55, 4.0, 0.9],
  uRidgeFar: lin('#231f3c'),
  uRidgeNear: lin('#07060c'),
  uHazeFar: lin('#3a2f52'),
  uHazeNear: lin('#151226'),
  uRidge: [1.05, 0.3, 0.2, 0.6],
  uHaze: [0.75, 0.8, 0.25, 0.7],
  uStars: [1.0, 0.8, 1.0, 0.6],
  uMote: [0, 0, 0, 1],
  uMoteCol: [...lin('#ffc070'), 0],
  uLightCol: lin('#e8853f'),
  uGrade: [1.0, 1.0, 0.2, 0.5],
  uLift: [0.004, 0.004, 0.007],
  uTint: [1.0, 1.0, 1.0],
};

export const LOOKS: Record<SceneId, SceneLook> = { dawn, day, dusk, night };
