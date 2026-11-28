/**
 * GLSL for the living backdrop. Everything is GLSL ES 1.00 so the same source runs on WebGL1 and
 * WebGL2 contexts. Loops have constant bounds and the per-pixel work is a few dozen fetches from
 * two tiny tiling textures, which keeps the scene cheap on mobile GPUs.
 *
 *  uRand  — 256² RGBA white noise (CPU, seeded → identical composition on every device)
 *  uNoise — 512² RGBA tiling fractal noise baked once on the GPU from uRand:
 *           R,G = two independent 6-octave fbm fields, B = ridged/billow fbm, A = smooth 4-octave fbm
 */

export const VERT_SRC = /* glsl */ `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const PRECISION = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

/** One-off bake of the tiling fractal-noise atlas. */
export const BAKE_FRAG_SRC = /* glsl */ `${PRECISION}
varying vec2 vUv;
uniform sampler2D uRand;

vec4 rnd(vec2 c) {
  return texture2D(uRand, (c + 0.5) / 256.0);
}

// Periodic gradient noise: lattice period "per" cells, gradients looked up in the white-noise texture.
float gnoise(vec2 x, float per, vec2 seed) {
  vec2 i = floor(x);
  vec2 f = x - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 i0 = mod(i, per) + seed;
  vec2 i1 = mod(i + 1.0, per) + seed;
  float a00 = rnd(vec2(i0.x, i0.y)).x * 6.2831853;
  float a10 = rnd(vec2(i1.x, i0.y)).x * 6.2831853;
  float a01 = rnd(vec2(i0.x, i1.y)).x * 6.2831853;
  float a11 = rnd(vec2(i1.x, i1.y)).x * 6.2831853;
  float v00 = dot(vec2(cos(a00), sin(a00)), f);
  float v10 = dot(vec2(cos(a10), sin(a10)), f - vec2(1.0, 0.0));
  float v01 = dot(vec2(cos(a01), sin(a01)), f - vec2(0.0, 1.0));
  float v11 = dot(vec2(cos(a11), sin(a11)), f - vec2(1.0, 1.0));
  return mix(mix(v00, v10, u.x), mix(v01, v11, u.x), u.y);
}

float fbm(vec2 p, float per, vec2 seed, float gain) {
  float amp = 1.0;
  float sum = 0.0;
  float norm = 0.0;
  for (int o = 0; o < 6; o++) {
    sum += amp * gnoise(p * per, per, seed + float(o) * vec2(37.0, 91.0));
    norm += amp * amp;
    per *= 2.0;
    amp *= gain;
  }
  return sum / sqrt(norm);
}

float smoothFbm(vec2 p, vec2 seed) {
  float per = 2.0;
  float amp = 1.0;
  float sum = 0.0;
  float norm = 0.0;
  for (int o = 0; o < 4; o++) {
    sum += amp * gnoise(p * per, per, seed + float(o) * vec2(53.0, 29.0));
    norm += amp * amp;
    per *= 2.0;
    amp *= 0.42;
  }
  return sum / sqrt(norm);
}

float ridged(vec2 p, vec2 seed) {
  float per = 8.0;
  float amp = 1.0;
  float sum = 0.0;
  float norm = 0.0;
  for (int o = 0; o < 5; o++) {
    float r = 1.0 - abs(gnoise(p * per, per, seed + float(o) * vec2(71.0, 13.0))) * 2.4;
    r = clamp(r, 0.0, 1.0);
    sum += amp * r * r;
    norm += amp;
    per *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

void main() {
  vec2 p = vUv;
  float r = 0.5 + fbm(p, 4.0, vec2(3.0, 5.0), 0.5) * 1.05;
  float g = 0.5 + fbm(p, 4.0, vec2(131.0, 67.0), 0.55) * 1.05;
  float b = ridged(p, vec2(19.0, 151.0));
  float a = 0.5 + smoothFbm(p, vec2(89.0, 201.0)) * 1.0;
  // a touch of white-noise dither so the 8-bit atlas never bands when magnified
  vec4 d = (rnd(gl_FragCoord.xy + 0.37 * 256.0) - 0.5) / 255.0;
  gl_FragColor = clamp(vec4(r, g, b, a) + d, 0.0, 1.0);
}
`;

/** The scene. One program; every scene is a different set of uniforms ("look"). */
export const SCENE_FRAG_SRC = /* glsl */ `${PRECISION}
varying vec2 vUv;

uniform sampler2D uNoise;
uniform sampler2D uRand;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPar;
uniform float uDim;
uniform float uAlpha;
uniform float uDetail;
uniform float uFrame;

uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyLow;
uniform vec4 uSkyCfg;    // x horizon, y mid stop, z top power, w sun-side warmth
uniform vec4 uLand;      // x seed, y vertical spread of the ridge stack, z feature frequency, w form shading
uniform vec4 uSun;       // xy position (x: -1..1 across the half width, y: 0..1), z disc radius, w disc gain
uniform vec3 uSunCol;
uniform vec3 uGlowCol;
uniform vec4 uGlow;      // x tight, y wide, z horizon band, w rays
uniform vec4 uMoon;      // x crescent offset (0 = full disc), y surface detail, z halo ring, w earthshine
uniform vec3 uCloudLit;
uniform vec3 uCloudDark;
uniform vec4 uCloud;     // x coverage threshold, y softness, z opacity, w scale
uniform vec4 uCloudMove; // x wind, y horizontal stretch, z rim gain, w glow pickup
uniform vec3 uRidgeFar;
uniform vec3 uRidgeNear;
uniform vec3 uHazeFar;   // mist on the side of the light
uniform vec3 uHazeNear;  // mist in shadow
uniform vec4 uRidge;     // x amplitude, y roughness, z crest sharpness, w trees
uniform vec4 uHaze;      // x fog density, y light veil over the land, z rim light, w fog drift
uniform vec4 uStars;     // x stars, y milky way, z hillside lights, w twinkle
uniform vec4 uMote;      // x intensity, y rise speed, z sideways drift, w size
uniform vec4 uMoteCol;   // rgb colour, a kind: 0 = dust lit by the light, 1 = embers cooling as they rise
uniform vec3 uLightCol;
uniform vec4 uGrade;     // x exposure, y saturation, z contrast, w vignette
uniform vec3 uLift;
uniform vec3 uTint;

const float TAU = 6.2831853;

vec4 rnd(vec2 c) {
  return texture2D(uRand, (c + 0.5) / 256.0);
}

vec2 cloudUV(vec2 q, float horizon, float kx) {
  float h = max(q.y - horizon, 0.0);
  float z = 1.0 / (h + 0.17);
  return vec2(q.x * kx * z * 0.4 * uCloudMove.y, z * 0.56) * uCloud.w;
}

// A row of round canopies (and the odd cypress) along a ridge line.
float canopy(float x, float seed) {
  float c = floor(x);
  vec4 r = rnd(vec2(c, seed));
  float tall = step(0.84, r.w);
  float w = mix(mix(0.2, 0.35, r.y), 0.1, tall);
  float e = (x - c - 0.5 - (r.x - 0.5) * 0.28) / w;
  float h = sqrt(max(1.0 - e * e, 0.0)) * mix(0.55, 1.0, r.z);
  return h * mix(0.8, 2.1, tall) * step(0.6, r.w);
}

vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 uv = vUv;
  float narrow = smoothstep(1.5, 0.5, aspect);
  // narrow screens see a horizontally compressed landscape so hills still read as hills
  float kx = clamp(sqrt(1.6 / aspect), 0.8, 1.9);
  float kl = mix(1.45, 1.9, narrow) * mix(1.0, 0.82, smoothstep(1.8, 3.2, aspect));
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);
  float wx = p.x * kx;
  float lx = p.x * kl;
  float px = 1.0 / uRes.y;
  float horizon = uSkyCfg.x;
  float t = uTime;
  // an almost imperceptible dolly: layers slide against each other
  float cam = sin(t * 0.045) * 0.016 + sin(t * 0.017 + 1.3) * 0.01;

  // ── luminary ──────────────────────────────────────────────────────────────
  vec2 sp = vec2(uSun.x * 0.5 * aspect, uSun.y) + uPar * vec2(0.0018, 0.0012);
  vec2 sd = p - sp;
  float sr = length(sd);
  float gs = sr * mix(1.0, 1.45, narrow);
  float gTight = exp(-gs * 10.0);
  float gWide = exp(-gs * 2.9);
  float bandY = min(sp.y, horizon + 0.03);
  float sunSide = exp(-abs(sd.x) * mix(1.25, 2.7, narrow));
  float gBand = exp(-abs(uv.y - bandY) * 8.5) * sunSide;

  // soft shafts: two slow angular noise fields, strongest pouring downward
  float ang = atan(sd.y, sd.x) / TAU;
  float r1 = texture2D(uNoise, vec2(ang * 1.0, 0.23 + t * 0.0031)).a;
  float r2 = texture2D(uNoise, vec2(ang * 3.0 + 0.4, 0.61 - t * 0.0043)).r;
  float rays = smoothstep(0.34, 0.86, r1 * 0.55 + r2 * 0.45);
  rays *= exp(-gs * 1.9) * smoothstep(0.02, 0.3, gs);
  rays *= mix(0.45, 1.0, smoothstep(0.35, -0.5, sd.y / max(sr, 1e-3)));

  // ── sky ───────────────────────────────────────────────────────────────────
  float sh = clamp((uv.y - horizon) / (1.0 - horizon), 0.0, 1.0);
  vec3 sky = mix(uSkyLow, uSkyMid, smoothstep(0.0, uSkyCfg.y, sh));
  sky = mix(sky, uSkyTop, pow(smoothstep(uSkyCfg.y * 0.4, 1.0, sh), uSkyCfg.z));
  // away from the light the horizon cools toward the mid tone and the sky deepens
  float away = smoothstep(0.0, 1.5, abs(sd.x) * mix(1.0, 2.3, narrow));
  sky = mix(sky, mix(uSkyMid, uSkyTop, 0.35), away * uSkyCfg.w * (1.0 - sh * 0.6));
  sky *= 1.0 - 0.35 * uSkyCfg.w * away;

  // light in the air
  vec3 glow = uGlowCol * (gTight * uGlow.x + gWide * uGlow.y + rays * uGlow.w) + uLightCol * gBand * uGlow.z;
  sky += glow;
  vec3 skyClean = sky;

  // stars & a dusty river of light (behind everything else in the sky)
  float starMask = 0.0;
  if (uStars.x > 0.001) {
    float ext = smoothstep(horizon - 0.02, horizon + 0.3, uv.y);
    vec3 starCol = vec3(0.0);
    float mw = 0.0;
    if (uStars.y > 0.001) {
      vec2 mp = vec2(wx, uv.y - 0.9);
      float across = mp.y + mp.x * 0.5 + (texture2D(uNoise, vec2(wx * 0.21 + 0.3, 0.5)).a - 0.5) * 0.2;
      float band = exp(-across * across * 30.0);
      float dust = texture2D(uNoise, vec2(wx * 0.5 + 0.11, uv.y * 0.5 + 0.4 + wx * 0.22)).r;
      float lanes = texture2D(uNoise, vec2(wx * 0.9 + 0.7, uv.y * 0.9 + 0.1 + wx * 0.4)).g;
      mw = band * smoothstep(0.3, 0.8, dust) * (1.0 - 0.7 * smoothstep(0.5, 0.75, lanes)) * uStars.y;
    }
    for (int L = 0; L < 3; L++) {
      float fl = float(L);
      float sc = 26.0 + fl * 30.0;
      vec2 q = p * sc + vec2(fl * 19.7, fl * 7.1) + uPar * (0.02 + 0.02 * fl);
      vec2 c = floor(q);
      vec4 r = rnd(c + vec2(fl * 61.0, 13.0));
      vec2 off = (r.yz - 0.5) * 0.7;
      float d = length(q - c - 0.5 - off);
      float b = pow(r.w, 6.0 - fl * 1.5) * (2.2 - fl * 0.7) + 0.04;
      float rad = min(max(0.04 + 0.05 * b, 1.25 * sc * px), 0.15);
      float s = smoothstep(rad, 0.0, d);
      s *= s;
      float tw = 1.0 - uStars.w * (0.5 + 0.5 * sin(t * (0.7 + r.y * 2.3) + r.z * 40.0)) * (0.35 + 0.65 * r.x);
      vec3 tint = mix(vec3(1.0, 0.84, 0.66), vec3(0.84, 0.89, 1.0), smoothstep(0.3, 0.9, r.x));
      // more faint stars crowd into the river
      float present = step(mix(0.52, 0.18, clamp(mw * 1.4, 0.0, 1.0)) - fl * 0.06, r.x);
      starCol += tint * s * b * tw * present;
    }
    float skyLum = dot(skyClean, vec3(0.3, 0.6, 0.1));
    starMask = ext * (1.0 - smoothstep(0.012, 0.11, skyLum));
    sky += (starCol * uStars.x + vec3(0.5, 0.42, 0.6) * mw * 0.05) * starMask;
  }


  // sun / moon
  float discR = uSun.z;
  if (uMoon.x > 0.001) {
    float disc = smoothstep(discR + 1.5 * px, discR - 1.5 * px, sr);
    float cut = length(sd - vec2(discR * uMoon.x, discR * uMoon.x * 0.42));
    float lit = smoothstep(discR * 0.985 - 1.5 * px, discR * 0.985 + 1.5 * px, cut);
    float mare = texture2D(uNoise, sd / discR * 0.11 + vec2(0.31, 0.72)).r;
    float body = 1.0 - uMoon.y * smoothstep(0.42, 0.66, mare);
    float limb = mix(0.8, 1.0, smoothstep(discR, discR * 0.2, sr));
    sky = mix(sky, uSunCol * uSun.w * body * limb, disc * lit);
    sky += uSunCol * uSun.w * uMoon.w * disc * (1.0 - lit);
    float ring = exp(-pow((sr - discR * 6.5) / (discR * 2.2), 2.0));
    sky += uGlowCol * ring * uMoon.z;
  } else {
    // a veiled sun: no hard edge, the disc melts into its own bloom
    float disc = smoothstep(discR * 1.25, discR * 0.45, sr);
    sky += uSunCol * uSun.w * disc * disc;
  }

  // ── clouds ────────────────────────────────────────────────────────────────
  if (uCloud.z > 0.001) {
    vec2 drift = vec2(fract(t * uCloudMove.x * 0.004), fract(t * uCloudMove.x * 0.0011));
    vec2 cp = p + uPar * vec2(0.002, 0.0012);
    vec2 cuv = cloudUV(cp, horizon, kx);
    float n1 = texture2D(uNoise, cuv + drift).r;
    float n2 = texture2D(uNoise, cuv * 2.13 + drift * 2.9 + vec2(0.37, 0.11)).g;
    float dns = n1 * 0.64 + n2 * 0.36;
    float cover = smoothstep(uCloud.x, uCloud.x + uCloud.y, dns);
    float above = uv.y - horizon;
    cover *= smoothstep(-0.02, 0.06, above);
    float thick = smoothstep(uCloud.x + uCloud.y * 0.4, uCloud.x + uCloud.y * 2.6, dns);
    vec2 ldir = sd / max(sr, 1e-3);
    float lit = 0.5;
    if (uDetail > 0.5) {
      vec2 cuv2 = cloudUV(cp - ldir * 0.05, horizon, kx);
      float n3 = texture2D(uNoise, cuv2 + drift).r;
      lit = clamp(0.5 + (n1 - n3) * uCloudMove.z, 0.0, 1.0);
    }
    float nearSun = 0.25 + 0.75 * exp(-gs * 1.5);
    // bodies belong to the sky they float in; only the edges facing the light catch fire
    vec3 ccol = mix(uCloudDark, skyClean, 0.3 + 0.2 * (1.0 - thick));
    ccol *= 1.0 - 0.4 * smoothstep(0.5, 0.1, lit) * thick;
    ccol = mix(ccol, uCloudLit, smoothstep(0.5, 0.92, lit) * nearSun * (1.0 - 0.5 * thick));
    ccol += uGlowCol * (gWide * uGlow.y + gTight * uGlow.x) * uCloudMove.w * (1.0 - thick * 0.8);
    // clouds sink into the haze near the horizon
    ccol = mix(ccol, skyClean, smoothstep(0.2, 0.0, above) * 0.65);
    sky = mix(sky, ccol, cover * uCloud.z);
  }

  // ── land: five ridges, far to near, with mist pooled between them ──────────
  vec3 col = sky;
  float fogA = texture2D(uNoise, vec2(wx * 0.23 + t * 0.0052 * uHaze.w, uv.y * 0.8 - t * 0.0013 * uHaze.w)).g;
  float fogB = texture2D(uNoise, vec2(wx * 0.31 - t * 0.0038 * uHaze.w + 0.5, uv.y * 1.1 + 0.37 + t * 0.0009 * uHaze.w)).r;
  vec3 air = uGlowCol * (gWide * uGlow.y * 0.6 + rays * uGlow.w * 0.9 + gTight * uGlow.x * 0.5) + uLightCol * gBand * uGlow.z * 0.6;
  float lightDir = sd.x / (abs(sd.x) + 0.12);
  float wide = mix(1.25, 1.0, narrow);
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float depth = fi * 0.25;
    float near = depth * depth;
    float shift = cam * (0.15 + 1.7 * near) + uPar.x * (0.0015 + 0.013 * near);
    float xi = lx * mix(1.25, 0.62, depth) * uLand.z + fi * 1.713 + uLand.x + shift;
    float row = 0.11 + fi * 0.173;
    float nA = texture2D(uNoise, vec2(xi * 0.19, row)).a;
    float nB = texture2D(uNoise, vec2(xi * 0.53 + 0.31, row + 0.41)).a;
    float sB = mix(nB, 1.0 - abs(nB * 2.0 - 1.0), uRidge.z);
    float n = (nA - 0.5) * 1.2 + (sB - 0.5) * 0.9;
    float rough = 0.0;
    if (uDetail > 0.5) {
      rough = (texture2D(uNoise, vec2(xi * 1.7, row + 0.77)).r - 0.5) * uRidge.y;
    }
    float amp = mix(0.05, 0.1, depth) * uRidge.x * wide;
    float base = horizon - uLand.y * (0.02 + 0.98 * pow(depth, 1.3)) - uPar.y * (0.001 + 0.006 * near);
    // the smooth ground carries the mist and shading; roughness and trees only cut the silhouette
    float ground = base + amp * n;
    float crest = ground + amp * rough;
    float hgt = crest;
    if (uRidge.w > 0.001 && uDetail > 0.5 && i >= 1 && i <= 3) {
      float grove = smoothstep(0.42, 0.6, texture2D(uNoise, vec2(xi * 0.71 + 0.2, row + 0.21)).g);
      // tree size is fixed in screen space so crowns keep their proportions on any aspect ratio
      float cell = mix(0.012, 0.034, depth);
      float xt = xi / (kl * mix(1.25, 0.62, depth) * uLand.z);
      // a billowing canopy line (rounded crowns, sharp gaps) with the odd cypress standing out of it
      float crowns = 1.0 - texture2D(uNoise, vec2(xt / (cell * 7.0), row + 0.63)).b;
      float trees = smoothstep(0.3, 0.95, crowns) * 0.55;
      trees = max(trees, canopy(xt / cell, 3.0 + fi));
      hgt += grove * trees * uRidge.w * cell * 0.62;
    }
    float m = smoothstep(-px, px, hgt - uv.y);
    float below = max(ground - uv.y, 0.0);

    vec3 rc = mix(uRidgeFar, uRidgeNear, pow(depth, 0.72));
    // form: the faces turned toward the light glow, the others fall into shadow
    if (uLand.w > 0.001 && uDetail > 0.5) {
      float stepX = 0.05 + below * 1.1;
      float nB2 = texture2D(uNoise, vec2((xi - lightDir * stepX) * 0.53 + 0.31, row + 0.41)).a;
      float sB2 = mix(nB2, 1.0 - abs(nB2 * 2.0 - 1.0), uRidge.z);
      float face = clamp((sB - sB2) / stepX * 0.45, -1.0, 1.0);
      float fade = exp(-below * mix(9.0, 4.5, depth));
      float form = uLand.w * (0.35 + 0.65 * depth);
      rc *= 1.0 + face * fade * form * (face > 0.0 ? 1.5 : 0.75);
      rc += uGlowCol * max(face, 0.0) * fade * form * 0.05 * (1.0 - depth * 0.5);
    }
    // mist pools low in each valley; the crest itself stays clear and dark
    float fog = smoothstep(0.0, mix(0.1, 0.24, depth), below) * uHaze.x * mix(1.0, 0.3, depth);
    fog *= 0.3 + 1.4 * mix(fogA, fogB, mod(fi, 2.0));
    float lightSide = clamp(sunSide * (1.0 - depth * 0.55) + (1.0 - depth) * 0.12, 0.0, 1.0);
    vec3 hz = mix(uHazeNear, uHazeFar, lightSide);
    vec3 lc = mix(rc, hz, clamp(fog, 0.0, 0.93));
    // volumetric light sits in front of the far ridges
    lc += air * uHaze.y * pow(1.0 - depth, 1.4);
    // crest rim light toward the luminary
    // (trees stand in front of it as plain silhouettes)
    float onGround = smoothstep(crest + px, crest - px, uv.y);
    float rim = exp(-max(crest - uv.y, 0.0) * 55.0) * onGround * sunSide * sunSide * uHaze.z * (1.0 - depth * 0.7);
    lc += uGlowCol * rim;
    if (uStars.z > 0.001 && i == 2) {
      vec2 g = vec2(xi * 150.0, below * 270.0);
      vec2 gc = floor(g);
      vec4 r = rnd(gc + vec2(11.0, 47.0));
      float town = smoothstep(0.62, 0.72, texture2D(uNoise, vec2(xi * 0.37 + 0.2, 0.93)).g);
      town *= smoothstep(0.003, 0.012, below) * smoothstep(0.05, 0.02, below);
      vec2 lf = g - gc - 0.5 - (r.xy - 0.5) * 0.5;
      float l = smoothstep(0.3, 0.0, length(lf)) * step(0.8, r.z) * town;
      float fl = 0.7 + 0.3 * sin(t * (1.2 + r.w * 2.6) + r.x * 40.0);
      lc += vec3(1.0, 0.62, 0.28) * (l * fl * 1.2 + town * 0.012) * uStars.z;
    }
    col = mix(col, lc, m);
  }

  // ── motes / embers drifting through the light ─────────────────────────────
  if (uMote.x > 0.001) {
    float acc = 0.0;
    for (int L = 0; L < 3; L++) {
      float fl = float(L);
      if (fl > 1.5 && uDetail < 0.5) break;
      float sc = (7.0 + fl * 6.0) / uMote.w;
      vec2 q = p * sc + vec2(fl * 7.3, fl * 3.1);
      q.x += t * uMote.z * (0.5 + fl * 0.35) + uPar.x * (0.22 - fl * 0.07);
      float cx = floor(q.x);
      vec4 rc0 = rnd(vec2(cx, 201.0 + fl * 17.0));
      q.y += rc0.y * 9.0 - t * uMote.y * (0.45 + rc0.x) + uPar.y * (0.12 - fl * 0.04);
      vec2 c = vec2(cx, floor(q.y));
      vec4 r = rnd(c + vec2(fl * 31.0, 97.0));
      vec2 f = q - c - 0.5;
      vec2 off = (r.xy - 0.5) * 0.5 + 0.1 * vec2(sin(t * (0.21 + r.z * 0.3) + r.w * TAU), cos(t * (0.17 + r.w * 0.3) + r.z * TAU));
      float size = mix(0.022, 0.085, r.z * r.z * r.z);
      float d = length(f - off);
      float m = smoothstep(size, size * 0.1, d);
      float tw = 0.5 + 0.5 * sin(t * (0.5 + r.w * 1.3) + r.x * TAU);
      acc += m * tw * step(0.62, r.w) * (0.25 + 0.75 * r.y) * (1.0 - fl * 0.2) / (0.5 + size * 22.0);
    }
    float dustLight = 0.1 + gWide * 1.5 + rays * 1.4;
    float emberLight = smoothstep(0.8, 0.05, uv.y);
    col += uMoteCol.rgb * acc * uMote.x * mix(dustLight, emberLight, uMoteCol.a);
  }

  // ── grade ─────────────────────────────────────────────────────────────────
  float vig = length((uv - vec2(0.5, 0.62)) * vec2(mix(1.0, 0.85, narrow), 1.0));
  col *= 1.0 - uGrade.w * smoothstep(0.25, 0.95, vig);
  col *= mix(0.55, 1.0, smoothstep(0.0, 0.32, uv.y));
  col = filmic(col * uGrade.x);
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uGrade.y);
  col = mix(col, col * col * (3.0 - 2.0 * col), uGrade.z);
  col *= mix(vec3(1.0), uTint, smoothstep(0.02, 0.5, luma));
  col = col + uLift * (1.0 - col);
  // reading focus: fold the picture down, highlights first
  float dimK = uDim * (0.62 + 0.2 * smoothstep(0.1, 0.6, luma));
  col *= 1.0 - dimK;
  col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), uDim * 0.18);
  col = pow(max(col, 0.0), vec3(0.4545));

  // triangular interleaved-gradient dither, re-seeded every frame
  vec2 fc = gl_FragCoord.xy + uFrame * vec2(5.588238, 3.117);
  float d1 = fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
  float d2 = fract(52.9829189 * fract(dot(fc + 31.7, vec2(0.00583715, 0.06711056))));
  col += (d1 + d2 - 1.0) / 255.0;

  gl_FragColor = vec4(col, uAlpha);
}
`;
