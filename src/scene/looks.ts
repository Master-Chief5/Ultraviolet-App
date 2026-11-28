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
  /** landscape seed, vertical spread of the ridge stack, feature frequency, form shading */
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
  /** mist on the side of the light */
  uHazeFar: Vec3;
  /** mist in shadow */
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
  uSkyTop: lin('#2a1d33'),
  uSkyMid: lin('#7a4660'),
  uSkyLow: lin('#b8704f'),
  uSkyCfg: [0.66, 0.36, 0.85, 0.7],
  uLand: [2.4, 0.56, 1.0, 0.25],
  uSun: [-0.36, 0.668, 0.026, 1.25],
  uSunCol: [1.0, 0.74, 0.45],
  uGlowCol: lin('#ffac74'),
  uGlow: [0.5, 0.22, 0.34, 0.2],
  uMoon: [0, 0, 0, 0],
  uCloudLit: lin('#e8967e'),
  uCloudDark: lin('#3a2640'),
  uCloud: [0.5, 0.3, 0.8, 1.3],
  uCloudMove: [1.0, 0.42, 5.0, 0.35],
  uRidgeFar: lin('#5a3c56'),
  uRidgeNear: lin('#0e080b'),
  uHazeFar: lin('#b87a6c'),
  uHazeNear: lin('#2a1b2a'),
  uRidge: [1.0, 0.3, 0.2, 1.0],
  uHaze: [0.66, 0.4, 0.1, 1.0],
  uStars: [0, 0, 0, 0],
  uMote: [0.5, -0.02, 0.012, 1.0],
  uMoteCol: [...lin('#ffd9a8'), 0],
  uLightCol: lin('#ff9a6a'),
  uGrade: [0.62, 1.05, 0.1, 0.5],
  uLift: [0.004, 0.0028, 0.003],
  uTint: [1.02, 1.0, 0.98],
};

const day: SceneLook = {
  timeOffset: 12,
  uSkyTop: lin('#3a2812'),
  uSkyMid: lin('#8a5e26'),
  uSkyLow: lin('#c99752'),
  uSkyCfg: [0.6, 0.45, 0.9, 0.6],
  uLand: [7.9, 0.52, 0.8, 0.9],
  uSun: [0.42, 0.8, 0.03, 1.25],
  uSunCol: [1.0, 0.85, 0.58],
  uGlowCol: lin('#ffc878'),
  uGlow: [0.5, 0.3, 0.15, 0.4],
  uMoon: [0, 0, 0, 0],
  uCloudLit: lin('#e0b47a'),
  uCloudDark: lin('#5a3d1c'),
  uCloud: [0.62, 0.3, 0.45, 1.3],
  uCloudMove: [1.0, 0.35, 5.0, 0.3],
  uRidgeFar: lin('#7a5a30'),
  uRidgeNear: lin('#140b05'),
  uHazeFar: lin('#c79a58'),
  uHazeNear: lin('#3d2812'),
  uRidge: [1.15, 0.03, 0.75, 0.0],
  uHaze: [0.6, 0.45, 0.25, 1.0],
  uStars: [0, 0, 0, 0],
  uMote: [0.8, -0.015, 0.02, 1.0],
  uMoteCol: [...lin('#ffe0a0'), 0],
  uLightCol: lin('#ffb060'),
  uGrade: [0.62, 1.05, 0.1, 0.55],
  uLift: [0.004, 0.003, 0.002],
  uTint: [1.02, 1.0, 0.97],
};

const dusk: SceneLook = {
  timeOffset: 57,
  uSkyTop: lin('#140e26'),
  uSkyMid: lin('#4d1f3d'),
  uSkyLow: lin('#c44a2a'),
  uSkyCfg: [0.655, 0.34, 0.8, 0.75],
  uLand: [13.3, 0.56, 1.05, 0.3],
  uSun: [-0.3, 0.635, 0.03, 1.2],
  uSunCol: [1.0, 0.6, 0.3],
  uGlowCol: lin('#ff7e42'),
  uGlow: [0.45, 0.22, 0.7, 0.12],
  uMoon: [0, 0, 0, 0],
  uCloudLit: lin('#e85a3a'),
  uCloudDark: lin('#1c1026'),
  uCloud: [0.46, 0.3, 0.9, 1.2],
  uCloudMove: [0.8, 0.5, 6.0, 0.3],
  uRidgeFar: lin('#3d1c30'),
  uRidgeNear: lin('#0a0609'),
  uHazeFar: lin('#a8402c'),
  uHazeNear: lin('#1f1020'),
  uRidge: [1.25, 0.5, 0.4, 0.5],
  uHaze: [0.65, 0.4, 0.15, 0.8],
  uStars: [0.5, 0, 0, 0.5],
  uMote: [1.0, 0.25, 0.015, 0.8],
  uMoteCol: [...lin('#ff9a4a'), 1],
  uLightCol: lin('#ff9a3c'),
  uGrade: [0.62, 1.05, 0.1, 0.55],
  uLift: [0.0035, 0.0025, 0.0035],
  uTint: [1.02, 0.99, 0.98],
};

const night: SceneLook = {
  timeOffset: 83,
  uSkyTop: lin('#05071a'),
  uSkyMid: lin('#0e1030'),
  uSkyLow: lin('#221a3c'),
  uSkyCfg: [0.62, 0.4, 0.8, 0.3],
  uLand: [21.7, 0.54, 0.95, 0.15],
  uSun: [0.44, 0.82, 0.022, 0.85],
  uSunCol: [1.0, 0.92, 0.76],
  uGlowCol: lin('#b8b4e0'),
  uGlow: [0.08, 0.035, 0.25, 0.0],
  uMoon: [0.55, 0.25, 0.006, 0.025],
  uCloudLit: lin('#3a3862'),
  uCloudDark: lin('#06060f'),
  uCloud: [0.58, 0.3, 0.6, 1.2],
  uCloudMove: [0.6, 0.5, 5.0, 1.0],
  uRidgeFar: lin('#14152c'),
  uRidgeNear: lin('#030307'),
  uHazeFar: lin('#262650'),
  uHazeNear: lin('#0b0b18'),
  uRidge: [1.05, 0.3, 0.2, 0.8],
  uHaze: [0.6, 0.5, 0.05, 0.7],
  uStars: [1.0, 0.8, 1.0, 0.6],
  uMote: [0, 0, 0, 1],
  uMoteCol: [...lin('#ffc070'), 0],
  uLightCol: lin('#a85a36'),
  uGrade: [0.7, 1.0, 0.05, 0.5],
  uLift: [0.0025, 0.0025, 0.005],
  uTint: [1.0, 1.0, 1.0],
};

export const LOOKS: Record<SceneId, SceneLook> = { dawn, day, dusk, night };
