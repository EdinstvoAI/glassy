import type { Backdrop, GlassImage } from "./backdrop.js";
import type { Material } from "./material.js";
import { blurFragment, fragment, vertex } from "./shader.js";
import type { PathField } from "./distance-field.js";

export const maxShapes = 64;

export interface DrawJob {
  target: CanvasRenderingContext2D;
  backdrop: Backdrop;
  width: number;
  height: number;
  pad: number;
  boxes: Float32Array;
  forms: Float32Array;
  radii: Float32Array;
  tints: Float32Array;
  count: number;
  peak: number;
  lensing: number;
  visibility: number;
  touch: readonly [number, number, number];
  ripple?: readonly [number, number, number, number];
  effect?: readonly [number, number, number, number];
  effectParams?: readonly [number, number, number, number];
  effectTint?: readonly [number, number, number, number];
  dpr: number;
  uvOrigin: readonly [number, number];
  uvPerPixel: readonly [number, number];
  lightDir: readonly [number, number];
  lightColor: readonly [number, number, number];
  tint: readonly [number, number, number];
  material: Material;
  paths?: PathField;
  diagnostic?: 0 | 1 | 2 | 3 | 4;
  lowQuality?: boolean;
  blurLimit?: number;
  qualityMix?: number;
  qualityPulse?: number;
}

const uniformNames = ["uBoxes", "uForms", "uRadii", "uTints", "uCount", "uCanvas", "uUvOrigin", "uUvPerPx", "uTexSize", "uLightDir", "uLightColor", "uLightSoftness", "uLightDiffusion", "uReflection", "uFlow", "uEnvLight", "uMagnify", "uTint", "uTouch", "uRipple", "uEffect", "uEffectParams", "uEffectTint", "uViewY", "uPad", "uDpr", "uPeak", "uLensing", "uVisibility", "uLight", "uTransparency", "uThickness", "uRefraction", "uDepth", "uDispersion", "uFrost", "uSplay", "uBloom", "uGlint", "uRim", "uLift", "uShadow"] as const;
const maxTextures = 32;
const maxTextureBytes = 64 * 1024 * 1024;
const maxTextureSide = 4096;
const maxBlurSide = 1024;

interface Blur { texture: WebGLTexture; across: WebGLTexture; width: number; height: number; frame: number; version: number }
interface Texture { texture: WebGLTexture; width: number; height: number; frame: number; version: number; blurs: Map<number, Blur> }

export class Renderer {
  private static instance: Renderer | null | undefined;
  private static lastFailedAt = 0;
  private static readonly retryCooldownMs = 2000;
  static onContextChange: (() => void) | null = null;
  static get shared() {
    if (Renderer.instance) return Renderer.instance;
    if (Renderer.instance === null && performance.now() - Renderer.lastFailedAt < Renderer.retryCooldownMs) return null;
    const renderer = new Renderer();
    if (renderer.setup()) {
      Renderer.instance = renderer;
      return renderer;
    }
    Renderer.instance = null;
    Renderer.lastFailedAt = performance.now();
    return null;
  }

  get isLost() {
    return this.lost;
  }

  private canvas = document.createElement("canvas");
  private gl!: WebGL2RenderingContext;
  private uniforms = {} as Record<(typeof uniformNames)[number], WebGLUniformLocation | null>;
  private uniformCache = new Map<WebGLUniformLocation, Float64Array>();
  private strokeUniform: WebGLUniformLocation | null = null;
  private blurUniforms = {} as Record<"uStep" | "uInvSize" | "uLod", WebGLUniformLocation | null>;
  private downsample = document.createElement("canvas");
  private textureLimit = maxTextureSide;
  private pathUniform: WebGLUniformLocation | null = null;
  private iorUniform: WebGLUniformLocation | null = null;
  private dispersionModeUniform: WebGLUniformLocation | null = null;
  private qualityUniform: WebGLUniformLocation | null = null;
  private qualityPulseUniform: WebGLUniformLocation | null = null;
  private diagnosticUniform: WebGLUniformLocation | null = null;
  private pathTextures = new Map<PathField, { texture: WebGLTexture; version: number }>();
  private emptyPath!: WebGLTexture;
  private textures = new Map<GlassImage, Texture>();
  private frame = 0;
  private lens!: WebGLProgram;
  private blurProgram!: WebGLProgram;
  private frameBuffer: WebGLFramebuffer | null = null;
  private lost = false;

  private setup() {
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) return false;
    this.gl = gl;
    this.textureLimit = Math.min(maxTextureSide, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    this.canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.lost = true;
      this.uniformCache.clear();
      Renderer.onContextChange?.();
    });
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this.textures.clear();
      this.pathTextures.clear();
      this.uniformCache.clear();
      this.lost = !this.compile();
      Renderer.onContextChange?.();
    });
    return this.compile();
  }

  private link(source: string) {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, source]] as const) {
      const shader = gl.createShader(type);
      if (!shader || !program) return null;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
    console.warn("@edinstvo/glass:", gl.getProgramInfoLog(program));
    return null;
  }

  private compile() {
    const { gl } = this;
    const lens = this.link(fragment);
    const blur = this.link(blurFragment);
    if (!lens || !blur) return false;
    this.lens = lens;
    this.blurProgram = blur;
    this.frameBuffer = gl.createFramebuffer();
    gl.bindVertexArray(gl.createVertexArray());
    gl.enable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.useProgram(blur);
    gl.uniform1i(gl.getUniformLocation(blur, "uSource"), 0);
    gl.useProgram(lens);
    gl.uniform1i(gl.getUniformLocation(lens, "uBackdrop"), 0);
    gl.uniform1i(gl.getUniformLocation(lens, "uFrosted"), 1);
    gl.uniform1i(gl.getUniformLocation(lens, "uPathField"), 2);
    this.pathUniform = gl.getUniformLocation(lens, "uPathGrid");
    this.iorUniform = gl.getUniformLocation(lens, "uIor");
    this.dispersionModeUniform = gl.getUniformLocation(lens, "uPhysicalDispersion");
    this.qualityUniform = gl.getUniformLocation(lens, "uQuality");
    this.qualityPulseUniform = gl.getUniformLocation(lens, "uQualityPulse");
    this.diagnosticUniform = gl.getUniformLocation(lens, "uDiagnostic");
    gl.activeTexture(gl.TEXTURE2);
    this.emptyPath = this.target(1, 1);
    gl.activeTexture(gl.TEXTURE0);
    for (const name of uniformNames) this.uniforms[name] = gl.getUniformLocation(lens, name);
    this.strokeUniform = gl.getUniformLocation(lens, "uStrokeThickness");
    for (const name of ["uStep", "uInvSize", "uLod"] as const) this.blurUniforms[name] = gl.getUniformLocation(blur, name);
    return true;
  }

  private target(width: number, height: number) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    return texture;
  }

  private pass(source: WebGLTexture, destination: WebGLTexture, width: number, height: number, step: readonly [number, number], lod: number) {
    const { gl } = this;
    const u = this.blurUniforms;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frameBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, destination, 0);
    gl.viewport(0, 0, width, height);
    gl.scissor(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform2f(u.uStep, step[0], step[1]);
    gl.uniform2f(u.uInvSize, 1 / width, 1 / height);
    gl.uniform1f(u.uLod, lod);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Gaussian at a size where sigma is 3 texels, so any strength costs the same 17 taps per axis. */
  private blurred(entry: Texture, sigma: number, blurLimit = maxBlurSide) {
    const { gl } = this;
    const safeSigma = Math.max(sigma, 0.25);
    const quantSigma = Math.pow(2, Math.round(Math.log2(safeSigma) * 8) / 8);
    const key = quantSigma + blurLimit * 1e-6;
    const cached = entry.blurs.get(key);
    if (cached && cached.frame === entry.frame && cached.version === entry.version) return cached.texture;
    if (cached) { entry.blurs.delete(key); entry.blurs.set(key, cached); }
    if (entry.blurs.size >= 4 && !cached) {
      const [oldest, stale] = entry.blurs.entries().next().value!;
      gl.deleteTexture(stale.texture);
      gl.deleteTexture(stale.across);
      entry.blurs.delete(oldest);
    }
    const scale = Math.min(1, 3 / quantSigma, blurLimit / Math.max(entry.width, entry.height, 1));
    const width = Math.max(4, Math.ceil(entry.width * scale));
    const height = Math.max(4, Math.ceil(entry.height * scale));
    const resized = !cached || cached.width !== width || cached.height !== height;
    let blur = cached;
    if (!blur || blur.width !== width || blur.height !== height) {
      if (blur) { gl.deleteTexture(blur.texture); gl.deleteTexture(blur.across); }
      blur = { texture: this.target(width, height), across: this.target(width, height), width, height, frame: -1, version: -1 };
    }
    gl.useProgram(this.blurProgram);
    this.pass(entry.texture, blur.across, width, height, [1 / width, 0], Math.log2(1 / scale));
    this.pass(blur.across, blur.texture, width, height, [0, 1 / height], 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.lens);
    blur.frame = entry.frame;
    blur.version = entry.version;
    entry.blurs.set(key, blur);
    if (resized) this.trim(entry);
    return blur.texture;
  }

  private trim(keep: Texture) {
    let bytes = 0;
    for (const entry of this.textures.values()) {
      bytes += entry.width * entry.height * 16 / 3;
      for (const blur of entry.blurs.values()) bytes += blur.width * blur.height * 8;
    }
    for (const [image, entry] of this.textures) {
      if (this.textures.size <= maxTextures && bytes <= maxTextureBytes) break;
      if (entry === keep) continue;
      this.gl.deleteTexture(entry.texture);
      bytes -= entry.width * entry.height * 16 / 3;
      for (const blur of entry.blurs.values()) {
        bytes -= blur.width * blur.height * 8;
        this.gl.deleteTexture(blur.texture); this.gl.deleteTexture(blur.across);
      }
      this.textures.delete(image);
    }
  }

  nextFrame() {
    this.frame++;
  }

  releaseTexture(image: GlassImage) {
    const entry = this.textures.get(image);
    if (!entry) return;
    if (!this.lost) {
      this.gl.deleteTexture(entry.texture);
      for (const blur of entry.blurs.values()) {
        this.gl.deleteTexture(blur.texture);
        this.gl.deleteTexture(blur.across);
      }
    }
    this.textures.delete(image);
  }

  releasePath(field: PathField) {
    const entry = this.pathTextures.get(field);
    if (!entry) return;
    if (!this.lost) this.gl.deleteTexture(entry.texture);
    this.pathTextures.delete(field);
  }

  private bindPaths(field?: PathField) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE2);
    if (!field) {
      gl.bindTexture(gl.TEXTURE_2D, this.emptyPath);
      gl.uniform2f(this.pathUniform, 1, 1);
    } else {
      let entry = this.pathTextures.get(field);
      if (!entry) {
        entry = { texture: this.target(field.width, field.height), version: -1 };
        this.pathTextures.set(field, entry);
      } else { this.pathTextures.delete(field); this.pathTextures.set(field, entry); }
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      if (entry.version !== field.version) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, field.width, field.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, field.pixels);
        entry.version = field.version;
      }
      gl.uniform2f(this.pathUniform, field.columns, field.rows);
      let bytes = 0;
      for (const path of this.pathTextures.keys()) bytes += path.width * path.height * 4;
      for (const [path, old] of this.pathTextures) {
        if (this.pathTextures.size <= 4 && bytes <= 32 * 1024 * 1024) break;
        if (path === field) continue;
        gl.deleteTexture(old.texture); this.pathTextures.delete(path);
        bytes -= path.width * path.height * 4;
      }
    }
    gl.activeTexture(gl.TEXTURE0);
  }

  private shrink(backdrop: Backdrop): TexImageSource {
    const limit = this.textureLimit;
    const scale = limit / Math.max(backdrop.width, backdrop.height);
    if (scale >= 1) return backdrop.image;
    const canvas = this.downsample;
    const width = Math.round(backdrop.width * scale), height = Math.round(backdrop.height * scale);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    canvas.getContext("2d")!.drawImage(backdrop.image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  private bind(backdrop: Backdrop) {
    const { gl } = this;
    let entry = this.textures.get(backdrop.image);
    const version = backdrop.version ?? -1;
    let isNew = false;
    if (entry) {
      this.textures.delete(backdrop.image); this.textures.set(backdrop.image, entry);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      const versionMatches = version === -1 || entry.version === version;
      if ((!backdrop.live || entry.frame === this.frame) && versionMatches) return entry;
    } else {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      entry = { texture, width: 0, height: 0, frame: -1, version: -1, blurs: new Map() };
      isNew = true;
    }
    try {
      const pixels = this.shrink(backdrop);
      const width = pixels === this.downsample ? this.downsample.width : backdrop.width;
      const height = pixels === this.downsample ? this.downsample.height : backdrop.height;
      const sizeChanged = entry.width !== width || entry.height !== height;
      if (!sizeChanged && entry.width > 0 && entry.height > 0) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      }
      gl.generateMipmap(gl.TEXTURE_2D);
      entry.width = width;
      entry.height = height;
      entry.frame = this.frame;
      entry.version = version;
      if (isNew) this.textures.set(backdrop.image, entry);
      if (sizeChanged) this.trim(entry);
      return entry;
    } catch (error) {
      if (isNew) gl.deleteTexture(entry.texture);
      throw error;
    }
  }

  private set1f(loc: WebGLUniformLocation | null, a: number) {
    if (!loc) return;
    let slot = this.uniformCache.get(loc);
    if (slot) {
      if (slot[0] === a) return;
      slot[0] = a;
    } else {
      slot = new Float64Array(1);
      slot[0] = a;
      this.uniformCache.set(loc, slot);
    }
    this.gl.uniform1f(loc, a);
  }

  private set1i(loc: WebGLUniformLocation | null, a: number) {
    if (!loc) return;
    let slot = this.uniformCache.get(loc);
    if (slot) {
      if (slot[0] === a) return;
      slot[0] = a;
    } else {
      slot = new Float64Array(1);
      slot[0] = a;
      this.uniformCache.set(loc, slot);
    }
    this.gl.uniform1i(loc, a);
  }

  private set2f(loc: WebGLUniformLocation | null, a: number, b: number) {
    if (!loc) return;
    let slot = this.uniformCache.get(loc);
    if (slot) {
      if (slot[0] === a && slot[1] === b) return;
      slot[0] = a; slot[1] = b;
    } else {
      slot = new Float64Array(2);
      slot[0] = a; slot[1] = b;
      this.uniformCache.set(loc, slot);
    }
    this.gl.uniform2f(loc, a, b);
  }

  private set3f(loc: WebGLUniformLocation | null, a: number, b: number, c: number) {
    if (!loc) return;
    let slot = this.uniformCache.get(loc);
    if (slot) {
      if (slot[0] === a && slot[1] === b && slot[2] === c) return;
      slot[0] = a; slot[1] = b; slot[2] = c;
    } else {
      slot = new Float64Array(3);
      slot[0] = a; slot[1] = b; slot[2] = c;
      this.uniformCache.set(loc, slot);
    }
    this.gl.uniform3f(loc, a, b, c);
  }

  private set4f(loc: WebGLUniformLocation | null, a: number, b: number, c: number, d: number) {
    if (!loc) return;
    let slot = this.uniformCache.get(loc);
    if (slot) {
      if (slot[0] === a && slot[1] === b && slot[2] === c && slot[3] === d) return;
      slot[0] = a; slot[1] = b; slot[2] = c; slot[3] = d;
    } else {
      slot = new Float64Array(4);
      slot[0] = a; slot[1] = b; slot[2] = c; slot[3] = d;
      this.uniformCache.set(loc, slot);
    }
    this.gl.uniform4f(loc, a, b, c, d);
  }

  /** Throws on a tainted source: a cross-origin image without CORS headers can't reach the GPU. */
  draw(job: DrawJob) {
    if (this.lost) throw new Error("WebGL context is unavailable.");
    const { gl, canvas, uniforms: u } = this;
    const { width, height, material: m } = job;
    this.bindPaths(job.paths);
    if (canvas.width < width || canvas.height < height) {
      canvas.width = Math.max(canvas.width, width);
      canvas.height = Math.max(canvas.height, height);
    }
    gl.activeTexture(gl.TEXTURE0);
    const texture = this.bind(job.backdrop);
    if (m.frost > 0) {
      const texels = Math.max(job.uvPerPixel[0] * texture.width, job.uvPerPixel[1] * texture.height);
      const sigma = (m.frost * m.frost * 18 + m.frost * 4) * job.dpr * texels;
      const blurLimit = job.blurLimit ?? (job.lowQuality ? 512 : maxBlurSide);
      const frosted = this.blurred(texture, sigma, blurLimit);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, frosted);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture.texture);
    }
    const viewY = canvas.height - height;
    gl.viewport(0, viewY, width, height);
    gl.scissor(0, viewY, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const vecLen = job.count * 4;
    this.set2f(u.uCanvas, width, height);
    gl.uniform4fv(u.uBoxes, job.boxes, 0, vecLen);
    gl.uniform4fv(u.uForms, job.forms, 0, vecLen);
    gl.uniform4fv(u.uRadii, job.radii, 0, vecLen);
    gl.uniform4fv(u.uTints, job.tints, 0, vecLen);
    this.set1i(u.uCount, job.count);
    this.set1f(u.uPeak, job.peak);
    this.set1f(u.uLensing, job.lensing);
    this.set1f(u.uVisibility, job.visibility);
    this.set3f(u.uTouch, job.touch[0], job.touch[1], job.touch[2]);
    const rip = job.ripple;
    this.set4f(u.uRipple, rip?.[0] ?? 0, rip?.[1] ?? 0, rip?.[2] ?? 0, rip?.[3] ?? 0);
    const eff = job.effect;
    this.set4f(u.uEffect, eff?.[0] ?? 0, eff?.[1] ?? 0, eff?.[2] ?? 0, eff?.[3] ?? 0);
    const ep = job.effectParams;
    this.set4f(u.uEffectParams, ep?.[0] ?? 0, ep?.[1] ?? 0, ep?.[2] ?? 0, ep?.[3] ?? 0);
    const et = job.effectTint;
    this.set4f(u.uEffectTint, et?.[0] ?? 0, et?.[1] ?? 0, et?.[2] ?? 0, et?.[3] ?? 0);
    this.set2f(u.uUvOrigin, job.uvOrigin[0], job.uvOrigin[1]);
    this.set2f(u.uUvPerPx, job.uvPerPixel[0], job.uvPerPixel[1]);
    this.set2f(u.uTexSize, texture.width, texture.height);
    this.set2f(u.uLightDir, job.lightDir[0], job.lightDir[1]);
    this.set3f(u.uTint, job.tint[0], job.tint[1], job.tint[2]);
    this.set1f(u.uViewY, viewY);
    this.set1f(u.uPad, job.pad);
    this.set1f(u.uDpr, job.dpr);
    this.set1f(u.uLight, m.light);
    this.set3f(u.uLightColor, job.lightColor[0], job.lightColor[1], job.lightColor[2]);
    this.set1f(u.uLightSoftness, m.lightSoftness);
    this.set1f(u.uLightDiffusion, m.lightDiffusion);
    this.set1f(u.uReflection, m.reflection);
    this.set1f(u.uFlow, m.dynamicRefraction);
    this.set1f(u.uEnvLight, m.envLight);
    this.set1f(u.uMagnify, m.magnify);
    this.set1f(u.uTransparency, m.transparency);
    this.set1f(u.uThickness, m.thickness);
    this.set1f(this.strokeUniform, m.strokeThickness);
    this.set1f(this.iorUniform, m.ior);
    this.set1i(this.dispersionModeUniform, m.dispersionMode === "physical" ? 1 : 0);
    this.set1f(this.qualityUniform, job.qualityMix ?? (job.lowQuality ? 0 : 1));
    this.set1f(this.qualityPulseUniform, job.qualityPulse ?? 0);
    this.set1i(this.diagnosticUniform, job.diagnostic ?? 0);
    this.set1f(u.uRefraction, m.refraction);
    this.set1f(u.uDepth, m.depth);
    this.set1f(u.uDispersion, m.dispersion);
    this.set1f(u.uFrost, m.frost);
    this.set1f(u.uSplay, m.splay);
    this.set1f(u.uBloom, m.bloom);
    this.set1f(u.uGlint, m.glint);
    this.set1f(u.uRim, m.rim);
    this.set1f(u.uLift, m.lift);
    this.set1f(u.uShadow, m.shadow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // ── the drawing buffer is only valid until this task ends, so copy out right here (globalCompositeOperation="copy" avoids clearRect + alpha-blend)
    job.target.drawImage(canvas, 0, 0, width, height, 0, 0, width, height);
  }
}
