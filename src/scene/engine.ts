/**
 * The WebGL engine behind <Backdrop>. Framework-free: it owns one canvas (which it creates and
 * removes itself, so a remount never inherits a dead context), one program, two small textures and
 * a single requestAnimationFrame loop that only runs while there is something to animate.
 */
import { AdaptiveQuality, MAX_LEVEL, QUALITY_LEVELS, bufferSize } from './adaptive';
import { LOOKS, LOOK_UNIFORMS } from './looks';
import type { SceneId } from './scenes';
import { BAKE_FRAG_SRC, SCENE_FRAG_SRC, VERT_SRC } from './shaders';

export type BackdropQuality = 'auto' | 'low' | 'high';

export interface BackdropStats {
  /** Rendered frames per second over the last half second (0 while idle). */
  fps: number;
  /** Mean interval between rendered frames, ms. */
  frameMs: number;
  /** Mean GPU time per frame in ms when the timer-query extension is available, else null. */
  gpuMs: number | null;
  /** Quality rung 0–4. */
  level: number;
  /** Canvas pixels per CSS pixel. */
  scale: number;
  width: number;
  height: number;
  /** True when adaptive quality has fallen back to a single still frame. */
  still: boolean;
  /** True while the animation loop is running. */
  running: boolean;
  api: 'webgl2' | 'webgl';
  /** Number of scene layers being blended (2+ during a cross-fade). */
  layers: number;
}

export interface EngineOptions {
  scene: SceneId;
  dim: number;
  paused: boolean;
  reducedMotion: boolean;
  interactive: boolean;
  quality: BackdropQuality;
  /** When set, the scene is rendered at exactly this shader time and never advances. */
  frozenTime: number | null;
  /** First frame of a (re)initialised context has been presented. */
  onReady: () => void;
  /** WebGL is unavailable or was lost; show the CSS fallback. `fatal` means it will not come back. */
  onLost: (fatal: boolean, reason: string) => void;
  onStats?: (stats: BackdropStats) => void;
}

interface Layer {
  scene: SceneId;
  alpha: number;
  /** performance.now() at which the fade-in began; 0 for a layer that is not fading. */
  start: number;
}

type GL = WebGLRenderingContext;

const GLOBAL_UNIFORMS = [
  'uNoise',
  'uRand',
  'uRes',
  'uTime',
  'uPar',
  'uDim',
  'uAlpha',
  'uDetail',
  'uFrame',
] as const;

/** Cross-fade length when the scene changes. */
export const CROSSFADE_MS = 2200;
/** Never render more often than this (120 Hz panels draw every other refresh). */
const MIN_FRAME_MS = 10;
const DIM_TAU_S = 0.24;
const PARALLAX_TAU_S = 0.4;
const STATS_INTERVAL_MS = 500;
const ADAPT_GRACE_MS = 1500;
const NOISE_SIZE = 512;
const RAND_SIZE = 256;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function easeInOut(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic white noise so every device composes the same landscape. */
function randomBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let a = seed >>> 0;
  for (let i = 0; i < length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = ((t ^ (t >>> 14)) >>> 24) & 255;
  }
  return out;
}

function autoStartLevel(softwareRenderer: boolean): number {
  if (softwareRenderer) return 0;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 4;
  const memory = nav.deviceMemory ?? 8;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (cores <= 2 || memory <= 2) return 1;
  if (coarse && (cores <= 6 || memory <= 4)) return 2;
  return 3;
}

export class SceneEngine {
  readonly canvas: HTMLCanvasElement;

  private readonly host: HTMLElement;
  private readonly opts: EngineOptions;

  private gl: GL | null = null;
  private gl2: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private randTex: WebGLTexture | null = null;
  private noiseTex: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private maxDimension = 4096;
  private softwareRenderer = false;

  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private pendingQuery: WebGLQuery | null = null;
  private gpuSum = 0;
  private gpuCount = 0;
  private lastGpuMs: number | null = null;

  private layers: Layer[];
  private uploadedScene: SceneId | null = null;

  private clock = 0;
  private frame = 0;
  private dim: number;
  private dimTarget: number;
  private par: [number, number] = [0, 0];
  private parTarget: [number, number] = [0, 0];
  private tiltBase: [number, number] | null = null;

  private paused: boolean;
  private reduced: boolean;
  private interactive: boolean;
  private quality: BackdropQuality;
  private frozenTime: number | null;
  private adaptive: AdaptiveQuality;

  private cssWidth = 0;
  private cssHeight = 0;
  private scale = 1;

  private glReady = false;
  private fatal = false;
  private destroyed = false;
  private docHidden = false;
  private onScreen = true;
  private dirty = true;
  private announced = false;
  private readyAt = 0;

  private raf = 0;
  private readyRaf = 0;
  private lastRender = 0;
  private statsAt = 0;
  private statsFrames = 0;
  private statsSum = 0;

  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private pointerBound = false;
  private tiltBound = false;

  constructor(host: HTMLElement, opts: EngineOptions) {
    this.host = host;
    this.opts = opts;
    this.layers = [{ scene: opts.scene, alpha: 1, start: 0 }];
    this.dim = this.dimTarget = clamp(opts.dim, 0, 1);
    this.paused = opts.paused;
    this.reduced = opts.reducedMotion;
    this.interactive = opts.interactive;
    this.quality = opts.quality;
    this.frozenTime = opts.frozenTime;
    this.adaptive = this.makeAdaptive();

    const canvas = document.createElement('canvas');
    canvas.className = 'scene-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.canvas = canvas;
    host.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);

    this.docHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('resize', this.onWindowResize, { passive: true });

    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(host);
    }
    if (typeof IntersectionObserver === 'function') {
      this.intersectionObserver = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        const visible = entry ? entry.isIntersecting : true;
        if (visible === this.onScreen) return;
        this.onScreen = visible;
        this.wake();
      });
      this.intersectionObserver.observe(host);
    }

    this.measure();
    this.bindInput();

    try {
      this.initGL();
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
    this.schedule();
  }

  // ── public controls ───────────────────────────────────────────────────────

  setScene(scene: SceneId): void {
    if (this.destroyed) return;
    const top = this.layers[this.layers.length - 1];
    if (top.scene === scene) return;
    // layers underneath hold their current opacity; only the newcomer animates
    for (const layer of this.layers) layer.start = 0;
    this.layers.push({ scene, alpha: 0, start: performance.now() });
    while (this.layers.length > 3) this.layers.shift();
    this.layers[0].alpha = 1;
    this.adaptive.settle();
    this.wake();
  }

  setDim(dim: number): void {
    this.dimTarget = clamp(Number.isFinite(dim) ? dim : 0, 0, 1);
    this.wake();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.adaptive.settle();
    this.wake();
  }

  setReducedMotion(reduced: boolean): void {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    this.dirty = true;
    this.adaptive.settle();
    this.wake();
  }

  setInteractive(interactive: boolean): void {
    if (this.interactive === interactive) return;
    this.interactive = interactive;
    this.bindInput();
    if (!interactive) this.parTarget = [0, 0];
    this.wake();
  }

  setQuality(quality: BackdropQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.adaptive = this.makeAdaptive();
    this.applyBufferSize();
    this.wake();
  }

  setFrozenTime(time: number | null): void {
    if (this.frozenTime === time) return;
    this.frozenTime = time;
    this.dirty = true;
    this.wake();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.readyRaf) cancelAnimationFrame(this.readyRaf);
    this.raf = 0;
    this.readyRaf = 0;

    this.resizeObserver?.disconnect();
    this.intersectionObserver?.disconnect();
    this.resizeObserver = null;
    this.intersectionObserver = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('resize', this.onWindowResize);
    this.unbindInput();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);

    const gl = this.gl;
    if (gl) {
      try {
        this.releaseResources(gl);
        // hand the context back straight away instead of waiting for garbage collection
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        /* a context that is already gone has nothing left to free */
      }
    }
    this.gl = null;
    this.gl2 = null;
    this.glReady = false;
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.canvas.remove();
  }

  // ── GL setup ──────────────────────────────────────────────────────────────

  private makeAdaptive(): AdaptiveQuality {
    const differs = (a: number, b: number): boolean => {
      if (QUALITY_LEVELS[a].detail !== QUALITY_LEVELS[b].detail) return true;
      const sa = this.sizeFor(a);
      const sb = this.sizeFor(b);
      return sa.width !== sb.width || sa.height !== sb.height;
    };
    if (this.quality === 'low') return new AdaptiveQuality({ start: 1, adapt: false });
    if (this.quality === 'high') return new AdaptiveQuality({ start: MAX_LEVEL, adapt: false });
    return new AdaptiveQuality({
      start: autoStartLevel(this.softwareRenderer),
      adapt: true,
      differs,
    });
  }

  private initGL(): void {
    const canvas = this.canvas;
    const attrs: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    };
    let gl = this.gl;
    if (!gl) {
      const gl2 = canvas.getContext('webgl2', attrs);
      if (gl2) {
        this.gl2 = gl2;
        gl = gl2 as unknown as GL;
      } else {
        gl =
          (canvas.getContext('webgl', attrs) as GL | null) ??
          (canvas.getContext('experimental-webgl', attrs) as GL | null);
      }
      if (!gl) throw new Error('WebGL is not available');
      this.gl = gl;
    }
    if (gl.isContextLost()) {
      // wait for webglcontextrestored
      return;
    }

    const highp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (!highp || highp.precision <= 0) throw new Error('highp fragment precision is not available');

    this.maxDimension = Math.min(
      4096,
      (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) || 4096,
      (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096,
    );

    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) {
      const renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '');
      const wasSoftware = this.softwareRenderer;
      this.softwareRenderer = /swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer);
      if (this.softwareRenderer !== wasSoftware && this.quality === 'auto') {
        this.adaptive = this.makeAdaptive();
      }
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    // one triangle that covers the viewport
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.buffer = buffer;

    // white-noise lattice
    const rand = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rand);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      RAND_SIZE,
      RAND_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      randomBytes(RAND_SIZE * RAND_SIZE * 4, 0x5e1a4),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.randTex = rand;

    // fractal-noise atlas, baked on the GPU from the lattice
    const noise = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, noise);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      NOISE_SIZE,
      NOISE_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.noiseTex = noise;

    const bake = this.link(gl, VERT_SRC, BAKE_FRAG_SRC);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, noise, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (complete) {
      gl.viewport(0, 0, NOISE_SIZE, NOISE_SIZE);
      gl.useProgram(bake);
      this.bindTriangle(gl, bake);
      gl.uniform1i(gl.getUniformLocation(bake, 'uRand'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteProgram(bake);
    if (!complete && !gl.isContextLost()) throw new Error('noise atlas framebuffer is incomplete');

    const program = this.link(gl, VERT_SRC, SCENE_FRAG_SRC);
    this.program = program;
    gl.useProgram(program);
    this.bindTriangle(gl, program);
    this.uniforms = {};
    for (const name of GLOBAL_UNIFORMS) this.uniforms[name] = gl.getUniformLocation(program, name);
    for (const name of LOOK_UNIFORMS) this.uniforms[name] = gl.getUniformLocation(program, name);
    gl.uniform1i(this.uniforms.uRand, 0);
    gl.uniform1i(this.uniforms.uNoise, 1);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.timerExt = null;
    this.pendingQuery = null;
    if (this.gl2) {
      const ext = this.gl2.getExtension('EXT_disjoint_timer_query_webgl2') as {
        TIME_ELAPSED_EXT: number;
        GPU_DISJOINT_EXT: number;
      } | null;
      if (ext) this.timerExt = ext;
    }

    if (gl.isContextLost()) return;

    this.uploadedScene = null;
    this.glReady = true;
    this.dirty = true;
    this.announced = false;
    this.readyAt = performance.now();
    this.applyBufferSize();
  }

  private link(gl: GL, vertSrc: string, fragSrc: string): WebGLProgram {
    const compile = (type: number, src: string): WebGLShader => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('could not create shader');
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(shader) ?? '';
        gl.deleteShader(shader);
        throw new Error(`shader compile failed: ${log}`);
      }
      return shader;
    };
    const vert = compile(gl.VERTEX_SHADER, vertSrc);
    const frag = compile(gl.FRAGMENT_SHADER, fragSrc);
    const program = gl.createProgram();
    if (!program) throw new Error('could not create program');
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = gl.getProgramInfoLog(program) ?? '';
      gl.deleteProgram(program);
      throw new Error(`program link failed: ${log}`);
    }
    return program;
  }

  private bindTriangle(gl: GL, program: WebGLProgram): void {
    const loc = Math.max(0, gl.getAttribLocation(program, 'aPos'));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  private releaseResources(gl: GL): void {
    if (this.pendingQuery && this.gl2) this.gl2.deleteQuery(this.pendingQuery);
    this.pendingQuery = null;
    if (this.program) gl.deleteProgram(this.program);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.randTex) gl.deleteTexture(this.randTex);
    if (this.noiseTex) gl.deleteTexture(this.noiseTex);
    this.program = null;
    this.buffer = null;
    this.randTex = null;
    this.noiseTex = null;
    this.uniforms = {};
  }

  private fail(reason: string): void {
    this.glReady = false;
    this.fatal = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (typeof console !== 'undefined') console.info(`[scene] staying on the CSS backdrop: ${reason}`);
    if (!this.destroyed) this.opts.onLost(true, reason);
  }

  private onContextLost = (event: Event): void => {
    // allow the browser to restore the context later
    event.preventDefault();
    this.glReady = false;
    this.pendingQuery = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!this.destroyed) this.opts.onLost(false, 'context lost');
  };

  private onContextRestored = (): void => {
    if (this.destroyed || this.fatal) return;
    // every GL object died with the old context
    this.program = null;
    this.buffer = null;
    this.randTex = null;
    this.noiseTex = null;
    try {
      this.initGL();
      this.schedule();
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
  };

  // ── sizing ────────────────────────────────────────────────────────────────

  private sizeFor(level: number): { width: number; height: number; scale: number } {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return bufferSize(this.cssWidth, this.cssHeight, dpr, level, this.maxDimension);
  }

  private measure(): boolean {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w === this.cssWidth && h === this.cssHeight) return false;
    this.cssWidth = w;
    this.cssHeight = h;
    return true;
  }

  /** Resizes the drawing buffer for the current box and quality rung. Returns true if it changed. */
  private applyBufferSize(): boolean {
    if (this.cssWidth < 1 || this.cssHeight < 1) return false;
    const size = this.sizeFor(this.adaptive.level);
    this.scale = size.scale;
    if (this.canvas.width === size.width && this.canvas.height === size.height) return false;
    this.canvas.width = size.width;
    this.canvas.height = size.height;
    this.dirty = true;
    return true;
  }

  private handleResize(): void {
    if (this.destroyed) return;
    const moved = this.measure();
    const resized = this.applyBufferSize();
    if (!moved && !resized) return;
    this.adaptive.settle();
    // resizing clears the canvas: repaint in the same task so no empty frame is ever shown
    if (this.glReady && resized) this.render();
    this.wake();
  }

  private onWindowResize = (): void => {
    // catches devicePixelRatio changes (zoom, moving between displays) that leave the box unchanged
    this.handleResize();
  };

  // ── input ─────────────────────────────────────────────────────────────────

  private bindInput(): void {
    if (!this.interactive) {
      this.unbindInput();
      return;
    }
    if (!this.pointerBound) {
      window.addEventListener('pointermove', this.onPointerMove, { passive: true });
      this.pointerBound = true;
    }
    // Tilt only where the browser hands it over freely (never where a permission prompt is needed).
    const Orientation = (window as Window & { DeviceOrientationEvent?: unknown }).DeviceOrientationEvent as
      | { requestPermission?: unknown }
      | undefined;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (!this.tiltBound && Orientation && typeof Orientation.requestPermission !== 'function' && coarse) {
      window.addEventListener('deviceorientation', this.onTilt, { passive: true });
      this.tiltBound = true;
    }
  }

  private unbindInput(): void {
    if (this.pointerBound) window.removeEventListener('pointermove', this.onPointerMove);
    if (this.tiltBound) window.removeEventListener('deviceorientation', this.onTilt);
    this.pointerBound = false;
    this.tiltBound = false;
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.parTarget[0] = clamp((event.clientX / w) * 2 - 1, -1, 1);
    this.parTarget[1] = clamp(1 - (event.clientY / h) * 2, -1, 1);
  };

  private onTilt = (event: DeviceOrientationEvent): void => {
    if (event.gamma == null || event.beta == null) return;
    const angle = (typeof screen !== 'undefined' && screen.orientation?.angle) || 0;
    let x = event.gamma;
    let y = event.beta;
    if (angle === 90) [x, y] = [y, -x];
    else if (angle === 270 || angle === -90) [x, y] = [-y, x];
    if (!this.tiltBase) {
      this.tiltBase = [x, y];
      return;
    }
    // the resting pose drifts toward wherever the phone is being held
    this.tiltBase[0] += (x - this.tiltBase[0]) * 0.02;
    this.tiltBase[1] += (y - this.tiltBase[1]) * 0.02;
    this.parTarget[0] = clamp((x - this.tiltBase[0]) / 12, -1, 1);
    this.parTarget[1] = clamp(-(y - this.tiltBase[1]) / 12, -1, 1);
  };

  // ── loop ──────────────────────────────────────────────────────────────────

  private onVisibility = (): void => {
    this.docHidden = document.visibilityState === 'hidden';
    this.wake();
  };

  /** True while the scene itself should move. */
  private animating(): boolean {
    return !this.paused && !this.reduced && !this.adaptive.still && this.frozenTime == null;
  }

  /** True while a cross-fade, dim change or parallax settle still needs frames. */
  private transitioning(): boolean {
    if (this.layers.length > 1) return true;
    if (Math.abs(this.dimTarget - this.dim) > 0.0015) return true;
    if (!this.animating() && (Math.abs(this.par[0]) > 0.002 || Math.abs(this.par[1]) > 0.002)) return true;
    return false;
  }

  private wantsFrames(): boolean {
    if (this.destroyed || !this.glReady || this.docHidden || !this.onScreen) return false;
    return this.dirty || this.animating() || this.transitioning();
  }

  /** Something changed: forget stale timing and make sure the loop is running if it should be. */
  private wake(): void {
    if (this.raf === 0) this.lastRender = 0;
    this.schedule();
  }

  private schedule(): void {
    if (this.raf !== 0 || !this.wantsFrames()) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (!this.wantsFrames()) {
      this.emitStats(now, true);
      return;
    }
    const animating = this.animating();
    const since = this.lastRender > 0 ? now - this.lastRender : 1000 / 60;
    if (animating && !this.dirty && this.lastRender > 0 && since < MIN_FRAME_MS) {
      this.schedule();
      return;
    }
    const dt = clamp(since / 1000, 0, 0.1);

    if (animating) this.clock += dt;

    // cross-fade
    if (this.layers.length > 1) {
      const top = this.layers[this.layers.length - 1];
      top.alpha = top.start > 0 ? easeInOut((now - top.start) / CROSSFADE_MS) : 1;
      if (top.alpha >= 1) {
        top.alpha = 1;
        top.start = 0;
        this.layers = [top];
        this.adaptive.settle();
      }
    }

    // dim
    const dimDelta = this.dimTarget - this.dim;
    if (Math.abs(dimDelta) > 0.0015) this.dim += dimDelta * (1 - Math.exp(-dt / DIM_TAU_S));
    else this.dim = this.dimTarget;

    // parallax
    const targetX = animating && this.interactive ? this.parTarget[0] : 0;
    const targetY = animating && this.interactive ? this.parTarget[1] : 0;
    const k = 1 - Math.exp(-dt / PARALLAX_TAU_S);
    this.par[0] += (targetX - this.par[0]) * k;
    this.par[1] += (targetY - this.par[1]) * k;

    const steady = animating && this.layers.length === 1 && !this.dirty && this.lastRender > 0;
    this.render();
    this.lastRender = now;

    this.statsFrames++;
    this.statsSum += since;
    if (steady && now - this.readyAt > ADAPT_GRACE_MS) {
      const event = this.adaptive.sample(since, this.lastGpuMs);
      if (event !== 'none' && this.applyBufferSize()) this.render();
    }
    if (this.wantsFrames()) {
      this.emitStats(now, false);
      this.schedule();
    } else {
      this.emitStats(now, true);
    }
  };

  private emitStats(now: number, idle: boolean): void {
    const onStats = this.opts.onStats;
    if (!onStats) return;
    if (!idle && now - this.statsAt < STATS_INTERVAL_MS) return;
    const elapsed = now - this.statsAt;
    const frames = this.statsFrames;
    const fps = idle || elapsed <= 0 || frames === 0 ? 0 : (frames * 1000) / elapsed;
    const frameMs = frames > 0 ? this.statsSum / frames : 0;
    const gpuMs = this.gpuCount > 0 ? this.gpuSum / this.gpuCount : this.lastGpuMs;
    this.statsAt = now;
    this.statsFrames = 0;
    this.statsSum = 0;
    this.gpuSum = 0;
    this.gpuCount = 0;
    onStats({
      fps,
      frameMs,
      gpuMs,
      level: this.adaptive.level,
      scale: this.scale,
      width: this.canvas.width,
      height: this.canvas.height,
      still: this.adaptive.still,
      running: !idle,
      api: this.gl2 ? 'webgl2' : 'webgl',
      layers: this.layers.length,
    });
  }

  // ── drawing ───────────────────────────────────────────────────────────────

  private uploadLook(gl: GL, scene: SceneId): void {
    const look = LOOKS[scene];
    for (const name of LOOK_UNIFORMS) {
      const loc = this.uniforms[name];
      if (!loc) continue;
      const value = look[name];
      if (value.length === 3) gl.uniform3f(loc, value[0], value[1], value[2]);
      else gl.uniform4f(loc, value[0], value[1], value[2], value[3] as number);
    }
  }

  private pollTimer(): void {
    const gl2 = this.gl2;
    const ext = this.timerExt;
    const query = this.pendingQuery;
    if (!gl2 || !ext || !query) return;
    const available = gl2.getQueryParameter(query, gl2.QUERY_RESULT_AVAILABLE) as boolean;
    const disjoint = gl2.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    if (!available && !disjoint) return;
    if (available && !disjoint) {
      const ms = (gl2.getQueryParameter(query, gl2.QUERY_RESULT) as number) / 1e6;
      this.lastGpuMs = ms;
      this.gpuSum += ms;
      this.gpuCount++;
    }
    gl2.deleteQuery(query);
    this.pendingQuery = null;
  }

  private render(): void {
    const gl = this.gl;
    if (!gl || !this.glReady || !this.program) return;
    if (this.canvas.width < 2 || this.canvas.height < 2) return;

    this.pollTimer();
    const gl2 = this.gl2;
    const ext = this.timerExt;
    let timing: WebGLQuery | null = null;
    if (gl2 && ext && !this.pendingQuery) {
      timing = gl2.createQuery();
      if (timing) gl2.beginQuery(ext.TIME_ELAPSED_EXT, timing);
    }

    const u = this.uniforms;
    const still = !this.animating();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uPar, this.par[0], this.par[1]);
    gl.uniform1f(u.uDim, this.dim);
    gl.uniform1f(u.uDetail, QUALITY_LEVELS[this.adaptive.level].detail);
    // the dither pattern is re-seeded every frame only while the scene is moving
    gl.uniform1f(u.uFrame, still ? 0 : this.frame % 64);
    this.frame++;

    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      const look = LOOKS[layer.scene];
      if (i === 0) gl.disable(gl.BLEND);
      else gl.enable(gl.BLEND);
      if (this.uploadedScene !== layer.scene) {
        this.uploadLook(gl, layer.scene);
        this.uploadedScene = layer.scene;
      }
      const time = this.frozenTime != null ? this.frozenTime : look.timeOffset + this.clock;
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uAlpha, i === 0 ? 1 : layer.alpha);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (timing && gl2 && ext) {
      gl2.endQuery(ext.TIME_ELAPSED_EXT);
      this.pendingQuery = timing;
    }

    this.dirty = false;
    if (!this.announced) {
      this.announced = true;
      // let this frame reach the screen before the canvas fades in over the CSS fallback
      this.readyRaf = requestAnimationFrame(() => {
        this.readyRaf = 0;
        if (!this.destroyed && this.glReady) this.opts.onReady();
      });
    }
  }
}
