import { resolveTint } from "../color.js";
import { type Material, type MaterialLayer, resolveMaterial, stackLayers } from "../material.js";
import { getGlassTheme } from "../themes.js";
import { createRoundedBox, createSphere, createTorus, type MeshData, parseGLB, parseOBJ } from "./geometry.js";
import { mat4LookAt, mat4Multiply, mat4Perspective, mat4RotateX, mat4RotateY } from "./math.js";

const bgVert = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const sharedStudioGlsl = `
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// High-contrast Apple-style studio HDRI: sharp softboxes (>1.0) separated by dark negative-fill flags
vec3 studioHDR(vec3 dir, float rough, float lightMode) {
  vec3 d = normalize(dir);
  float r = clamp(rough, 0.0, 1.0);

  // Base ambient cyclorama (dark negative-fill sides create crisp glass silhouettes)
  vec3 baseDark = mix(vec3(0.015, 0.018, 0.026), vec3(0.06, 0.075, 0.11), smoothstep(-0.2, 0.85, d.y));
  vec3 baseLight = mix(vec3(0.22, 0.24, 0.28), vec3(0.72, 0.75, 0.80), smoothstep(-0.35, 0.75, d.y));
  vec3 env = mix(baseDark, baseLight, lightMode);

  // Dark vertical negative-fill studio flags on the left & right flanks (key secret of real glass photography!)
  float flagL = exp(-pow((d.x + 0.78) * 3.8, 2.0)) * smoothstep(-0.4, 0.5, d.y);
  float flagR = exp(-pow((d.x - 0.78) * 3.8, 2.0)) * smoothstep(-0.4, 0.5, d.y);
  env *= 1.0 - (flagL + flagR) * mix(0.72, 0.86, lightMode) * (1.0 - r * 0.55);

  // Overhead wide rectangular softbox (HDR intensity 4.2)
  float topBox = smoothstep(mix(0.74, 0.35, r), mix(0.86, 0.78, r), d.y)
               * smoothstep(mix(0.55, 0.85, r), mix(0.22, 0.5, r), abs(d.x))
               * smoothstep(mix(0.65, 0.9, r), mix(0.25, 0.55, r), abs(d.z));
  env += vec3(1.0, 0.99, 0.98) * topBox * mix(4.2, 2.8, r);

  // Sharp left cool rim strip light
  vec3 stripL = normalize(vec3(-0.62, 0.42, 0.66));
  float sL = smoothstep(mix(0.90, 0.55, r), mix(0.975, 0.92, r), dot(d, stripL));
  env += vec3(0.72, 0.88, 1.0) * sL * mix(3.4, 1.8, r);

  // Sharp right warm key strip light
  vec3 stripR = normalize(vec3(0.66, 0.28, 0.69));
  float sR = smoothstep(mix(0.89, 0.52, r), mix(0.97, 0.90, r), dot(d, stripR));
  env += vec3(1.0, 0.86, 0.74) * sR * mix(2.9, 1.6, r);

  // Thin bright back-edge kicker
  vec3 kick = normalize(vec3(0.05, 0.58, -0.81));
  float sK = smoothstep(mix(0.88, 0.50, r), mix(0.96, 0.88, r), dot(d, kick));
  env += vec3(0.88, 0.94, 1.0) * sK * mix(2.6, 1.4, r);

  return env;
}
`;

const bgFrag = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec2 uResolution;
uniform float uYaw, uPitch, uShadow, uLight, uLightMode, uDistance;
uniform vec3 uTint;
out vec4 outColor;
${sharedStudioGlsl}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float tanHalfFov = tan(0.5 * 42.0 * 3.14159265 / 180.0);
  vec3 rayDir = normalize(vec3(ndc.x * aspect * tanHalfFov, ndc.y * tanHalfFov, -1.0));
  vec3 eye = vec3(0.0, 0.0, uDistance);

  // Seamless studio cyclorama backdrop
  vec3 darkBg = mix(vec3(0.025, 0.028, 0.038), vec3(0.055, 0.065, 0.095), smoothstep(-0.2, 0.9, vUv.y));
  vec3 lightBg = mix(vec3(0.76, 0.78, 0.82), vec3(0.92, 0.93, 0.95), smoothstep(0.0, 0.9, vUv.y));
  vec3 col = mix(darkBg, lightBg, uLightMode);

  // Subtle colored studio accent glow behind the object so refraction has rich signal
  vec2 p = ndc * vec2(aspect, 1.0);
  float glowA = exp(-dot(p - vec2(-0.55, 0.22), p - vec2(-0.55, 0.22)) * 3.2);
  float glowB = exp(-dot(p - vec2(0.55, -0.05), p - vec2(0.55, -0.05)) * 3.0);
  col += vec3(0.95, 0.48, 0.25) * glowA * mix(0.28, 0.14, uLightMode);
  col += vec3(0.22, 0.68, 1.0) * glowB * mix(0.28, 0.14, uLightMode);

  // Real 3D perspective studio floor plane at y = -1.26
  float floorY = -1.26;
  if (rayDir.y < -0.001) {
    float t = (floorY - eye.y) / rayDir.y;
    if (t > 0.0 && t < 35.0) {
      vec3 hit = eye + rayDir * t;
      float distFade = exp(-dot(hit.xz, hit.xz) * 0.035);
      vec3 floorCol = mix(vec3(0.03, 0.035, 0.048), vec3(0.84, 0.86, 0.89), uLightMode);

      // Subtle architectural floor grid for clear 3D depth perception
      vec2 g = hit.xz * 1.4;
      vec2 grid = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), vec2(0.001));
      float line = (1.0 - min(min(grid.x, grid.y), 1.0)) * distFade;
      floorCol = mix(floorCol, mix(vec3(0.18, 0.21, 0.28), vec3(0.68, 0.71, 0.76), uLightMode), line * 0.28);

      // Soft physical contact shadow + penumbra directly under the 3D glass object
      float r2 = dot(hit.xz, hit.xz);
      float penumbra = exp(-r2 * 0.65) * mix(0.55, 0.28, uLightMode) * (0.45 + 0.55 * uShadow);
      float contact = exp(-r2 * 2.6) * mix(0.65, 0.42, uLightMode) * (0.45 + 0.55 * uShadow);
      floorCol *= 1.0 - clamp(penumbra + contact, 0.0, 0.84);

      // Focused refractive glass caustic inside the shadow (chromatic warm/cool core)
      float cCore = exp(-r2 * 3.8) * (0.45 + 0.55 * uLight);
      float cRing = exp(-pow(sqrt(r2) - 0.62, 2.0) * 14.0) * (0.35 + 0.65 * uLight);
      vec3 causticCol = mix(vec3(0.75, 0.90, 1.0), uTint, 0.35);
      floorCol += causticCol * (cCore * mix(0.32, 0.42, uLightMode) + cRing * mix(0.18, 0.26, uLightMode));

      col = mix(col, floorCol, smoothstep(0.0, 0.14, -rayDir.y) * distFade);
    }
  }

  outColor = vec4(aces(col), 1.0);
}`;

const meshVert = `#version 300 es
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
uniform mat4 uModel, uView, uProj;
out vec3 vViewNormal;
out vec3 vViewPos;

void main() {
  mat4 mv = uView * uModel;
  vec4 viewPos = mv * vec4(aPosition, 1.0);
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(mv) * aNormal);
  gl_Position = uProj * viewPos;
}`;

const backFrag = `#version 300 es
precision highp float;
in vec3 vViewNormal;
in vec3 vViewPos;
out vec4 outColor;

void main() {
  vec3 n = normalize(vViewNormal);
  float depth = clamp((-vViewPos.z) / 10.0, 0.0, 1.0);
  outColor = vec4(n * 0.5 + 0.5, depth);
}`;

const glassFrag = `#version 300 es
precision highp float;
in vec3 vViewNormal;
in vec3 vViewPos;
uniform sampler2D uScene, uBack;
uniform vec2 uResolution;
uniform vec3 uTint, uLightDir;
uniform float uIor, uRefraction, uThickness, uDispersion, uFrost, uTransparency, uLight, uGlint, uRim, uEnvLight, uReflection, uLightMode;
out vec4 outColor;
${sharedStudioGlsl}

vec3 sampleSceneLin(vec2 uv, float lod) {
  vec3 s = textureLod(uScene, clamp(uv, vec2(0.002), vec2(0.998)), lod).rgb;
  return s * s; // approximate sRGB -> linear
}

// Trace one wavelength with its own physical IOR through front N and back N
vec2 traceOffset(vec3 V, vec3 frontN, vec3 backN, float ior, float thickFactor, out vec3 exitDir, out bool isTir) {
  vec3 rIn = refract(-V, frontN, 1.0 / ior);
  vec3 rOut = refract(rIn, -backN, ior);
  isTir = length(rOut) < 0.001;
  exitDir = isTir ? reflect(rIn, -backN) : rOut;
  return (exitDir.xy + rIn.xy * 0.45) * 0.17 * thickFactor;
}

void main() {
  vec3 N = normalize(vViewNormal);
  vec3 V = normalize(-vViewPos);
  vec2 screenUv = gl_FragCoord.xy / uResolution;

  vec4 backData = texture(uBack, screenUv);
  vec3 backN = normalize(backData.rgb * 2.0 - 1.0);
  float frontDepth = (-vViewPos.z) / 10.0;
  float realThickness = clamp((backData.a - frontDepth) * 10.0, 0.08, 3.0);

  float cosI = clamp(dot(N, V), 0.0, 1.0);
  float baseIor = max(uIor, 1.005);
  float thickFactor = (uThickness / 24.0) * (0.45 + 0.55 * realThickness) * uRefraction;
  float frostLod = uFrost * uFrost * 5.8 * (0.55 + 0.45 * realThickness);

  // Separate physical Cauchy IOR per wavelength (R, G, B)
  float dispDelta = uDispersion * 0.055;
  vec3 dirR, dirG, dirB;
  bool tirR, tirG, tirB;
  vec2 offR = traceOffset(V, N, backN, max(1.002, baseIor - dispDelta), thickFactor, dirR, tirR);
  vec2 offG = traceOffset(V, N, backN, baseIor, thickFactor, dirG, tirG);
  vec2 offB = traceOffset(V, N, backN, baseIor + dispDelta, thickFactor, dirB, tirB);

  vec3 transmitted;
  if (uDispersion > 0.005) {
    vec3 cR = tirR ? studioHDR(dirR, uFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offR, frostLod);
    vec3 cG = tirG ? studioHDR(dirG, uFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offG, frostLod);
    vec3 cB = tirB ? studioHDR(dirB, uFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offB, frostLod);
    // Smooth 5-channel spectral blend for clean jewel dispersion without harsh RGB banding
    vec3 cRG = sampleSceneLin(screenUv + mix(offR, offG, 0.5), frostLod);
    vec3 cGB = sampleSceneLin(screenUv + mix(offG, offB, 0.5), frostLod);
    transmitted = vec3(
      cR.r * 0.62 + cRG.r * 0.38,
      cRG.g * 0.25 + cG.g * 0.50 + cGB.g * 0.25,
      cGB.b * 0.38 + cB.b * 0.62
    );
  } else {
    transmitted = tirG ? studioHDR(dirG, uFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offG, frostLod);
  }

  // Internal back-wall reflection (HDR studio softboxes caught on the far inside wall of the glass)
  vec3 rInG = refract(-V, N, 1.0 / baseIor);
  float backCos = clamp(dot(-backN, -rInG), 0.0, 1.0);
  float backF = 0.04 + 0.96 * pow(1.0 - backCos, 3.4);
  vec3 internalRefl = studioHDR(reflect(rInG, -backN), uFrost * 0.55, uLightMode) * backF * 0.55;
  transmitted += internalRefl * (0.4 + 0.6 * uLight);

  // Physical Beer-Lambert exponential absorption: thick volume deepens tint, thin edges stay crystal clear
  vec3 tintLin = max(uTint * uTint, vec3(0.02));
  vec3 sigma = (vec3(1.0) - tintLin) * (1.0 - uTransparency) * 3.8 + vec3(0.045, 0.038, 0.032);
  vec3 beerLambert = exp(-sigma * realThickness);
  vec3 body = transmitted * beerLambert;

  // Dielectric Schlick Fresnel reflection against crisp HDR studio softboxes
  float f0 = pow((baseIor - 1.0) / (baseIor + 1.0), 2.0);
  float fresnel = f0 + (1.0 - f0) * pow(1.0 - cosI, 4.8);
  vec3 reflHDR = studioHDR(reflect(-V, N), uFrost * 0.65, uLightMode);
  vec3 hdr = mix(body, reflHDR, clamp(fresnel * (0.72 + 0.28 * uReflection), 0.0, 0.96));

  // Optional environment rim color catch
  if (uEnvLight > 0.001) {
    vec3 rimCol = sampleSceneLin(screenUv + N.xy * 0.06, 2.2);
    hdr += rimCol * pow(1.0 - cosI, 2.6) * uEnvLight * 1.1;
  }

  // Razor-sharp studio key specular glint
  vec3 L = normalize(uLightDir);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), mix(260.0, 22.0, uFrost));
  float specBack = pow(max(dot(-backN, H), 0.0), 90.0) * 0.35 * (1.0 - uFrost * 0.8);
  hdr += vec3(1.0, 0.99, 0.98) * (spec * 3.2 + specBack * 1.4) * uGlint * (0.35 + 0.85 * uLight);

  // ACES Filmic Tone Mapping + sRGB gamma
  vec3 mapped = aces(hdr);
  outColor = vec4(pow(mapped, vec3(1.0 / 2.15)), 1.0);
}`;

export interface Glass3DOptions {
  material?: string | MaterialLayer;
  shape?: "sphere" | "rounded-box" | "torus";
  autoRotate?: boolean;
  studio?: "light" | "dark";
}

export class Glass3DScene {
  private gl: WebGL2RenderingContext;
  private bgProg: WebGLProgram;
  private backProg: WebGLProgram;
  private glassProg: WebGLProgram;
  private bgVao: WebGLVertexArrayObject;
  private meshVao: WebGLVertexArrayObject;
  private posBuf: WebGLBuffer;
  private normBuf: WebGLBuffer;
  private idxBuf: WebGLBuffer;
  private indexCount = 0;
  private sceneFbo: WebGLFramebuffer;
  private sceneTex: WebGLTexture;
  private backFbo: WebGLFramebuffer;
  private backTex: WebGLTexture;
  private backDepth: WebGLRenderbuffer;
  private fboW = 0;
  private fboH = 0;
  private material: Material = resolveMaterial();
  private tint: readonly [number, number, number] = [1, 1, 1];
  private yaw = 0.55;
  private pitch = 0.28;
  private distance = 3.8;
  private autoRotate = true;
  private lightMode = 1;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private raf = 0;
  private destroyed = false;
  private lastTime = 0;

  constructor(private canvas: HTMLCanvasElement, options: Glass3DOptions = {}) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("@edinstvo/glass: WebGL2 is required for 3D rendering.");
    this.gl = gl;
    this.autoRotate = options.autoRotate ?? true;
    this.lightMode = options.studio === "dark" ? 0 : 1;

    this.bgProg = this.link(bgVert, bgFrag);
    this.backProg = this.link(meshVert, backFrag);
    this.glassProg = this.link(meshVert, glassFrag);
    this.bgVao = gl.createVertexArray()!;
    this.meshVao = gl.createVertexArray()!;
    this.posBuf = gl.createBuffer()!;
    this.normBuf = gl.createBuffer()!;
    this.idxBuf = gl.createBuffer()!;

    this.sceneFbo = gl.createFramebuffer()!;
    this.sceneTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.backFbo = gl.createFramebuffer()!;
    this.backTex = gl.createTexture()!;
    this.backDepth = gl.createRenderbuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, this.backTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.setMaterial(options.material ?? "clear");
    this.setShape(options.shape ?? "rounded-box");
    this.bindInput();
    this.loop(performance.now());
  }

  private link(vSrc: string, fSrc: string): WebGLProgram {
    const { gl } = this;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vSrc], [gl.FRAGMENT_SHADER, fSrc]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(`@edinstvo/glass 3D shader error: ${gl.getShaderInfoLog(s)}`);
      }
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(`@edinstvo/glass 3D link error: ${gl.getProgramInfoLog(p)}`);
    }
    return p;
  }

  setStudio(mode: "light" | "dark") {
    this.lightMode = mode === "dark" ? 0 : 1;
  }

  setShape(shape: "sphere" | "rounded-box" | "torus") {
    const mesh = shape === "sphere" ? createSphere(1.02) : shape === "torus" ? createTorus() : createRoundedBox();
    this.setMesh(mesh);
  }

  setMesh(mesh: MeshData) {
    const { gl } = this;
    gl.bindVertexArray(this.meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    this.indexCount = mesh.indices.length;
    gl.bindVertexArray(null);
  }

  async loadFile(file: File): Promise<{ vertices: number; triangles: number }> {
    const lower = file.name.toLowerCase();
    let mesh: MeshData;
    if (lower.endsWith(".glb")) {
      mesh = parseGLB(await file.arrayBuffer());
    } else if (lower.endsWith(".obj")) {
      mesh = parseOBJ(await file.text());
    } else {
      throw new Error("Unsupported 3D format. Upload a .glb or .obj file.");
    }
    this.setMesh(mesh);
    return { vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 };
  }

  setMaterial(input: string | MaterialLayer) {
    const layer = typeof input === "string" ? getGlassTheme(input) : input;
    this.material = resolveMaterial(stackLayers(layer));
    this.tint = resolveTint(this.material.tint);
  }

  getMaterial(): Material {
    return { ...this.material };
  }

  setAutoRotate(enabled: boolean) {
    this.autoRotate = enabled;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.canvas.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.yaw += (e.clientX - this.lastX) * 0.008;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + (e.clientY - this.lastY) * 0.008));
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onPointerUp = () => {
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.distance = Math.max(2.0, Math.min(8.5, this.distance + e.deltaY * 0.003));
  };

  private bindInput() {
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private ensureSize() {
    const { gl, canvas } = this;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (this.fboW !== w || this.fboH !== h) {
      this.fboW = w;
      this.fboH = h;
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTex, 0);

      gl.bindTexture(gl.TEXTURE_2D, this.backTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.backDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.backFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.backTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.backDepth);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return { w, h };
  }

  private render(dt: number) {
    const { gl } = this;
    const { w, h } = this.ensureSize();
    if (this.autoRotate && !this.dragging) this.yaw += dt * 0.35;

    const eye: [number, number, number] = [0, 0, this.distance];
    const view = mat4LookAt(eye, [0, 0, 0], [0, 1, 0]);
    const proj = mat4Perspective((42 * Math.PI) / 180, w / Math.max(h, 1), 0.1, 40);
    const model = mat4Multiply(mat4RotateX(this.pitch), mat4RotateY(this.yaw));

    // Pass 1: 3D studio cyclorama + perspective floor + contact shadow & caustic
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.bgProg);
    gl.uniform2f(gl.getUniformLocation(this.bgProg, "uResolution"), w, h);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uYaw"), this.yaw);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uPitch"), this.pitch);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uShadow"), this.material.shadow);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uLight"), this.material.light);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uLightMode"), this.lightMode);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uDistance"), this.distance);
    gl.uniform3f(gl.getUniformLocation(this.bgProg, "uTint"), this.tint[0], this.tint[1], this.tint[2]);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.generateMipmap(gl.TEXTURE_2D);

    // Pass 2: back-face normals + depth
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.backFbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.5, 0.5, 0.0, 0.5);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.GREATER);
    gl.clearDepth(0.0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.useProgram(this.backProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.backProg, "uModel"), false, model);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.backProg, "uView"), false, view);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.backProg, "uProj"), false, proj);
    gl.bindVertexArray(this.meshVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);

    // Screen pass: studio backdrop + floor
    gl.depthFunc(gl.LESS);
    gl.clearDepth(1.0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.bgProg);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 3: ACES HDR crystal 3D glass with Cauchy R/G/B refraction & negative-fill studio reflections
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const m = this.material;
    const p = this.glassProg;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(gl.getUniformLocation(p, "uScene"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.backTex);
    gl.uniform1i(gl.getUniformLocation(p, "uBack"), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(gl.getUniformLocation(p, "uResolution"), w, h);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, "uModel"), false, model);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, "uView"), false, view);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, "uProj"), false, proj);
    gl.uniform3f(gl.getUniformLocation(p, "uTint"), this.tint[0], this.tint[1], this.tint[2]);
    const ang = (m.lightAngle * Math.PI) / 180;
    gl.uniform3f(gl.getUniformLocation(p, "uLightDir"), Math.sin(ang), Math.cos(ang), 0.75);
    gl.uniform1f(gl.getUniformLocation(p, "uIor"), m.ior);
    gl.uniform1f(gl.getUniformLocation(p, "uRefraction"), m.refraction);
    gl.uniform1f(gl.getUniformLocation(p, "uThickness"), m.thickness);
    gl.uniform1f(gl.getUniformLocation(p, "uDispersion"), m.dispersion);
    gl.uniform1f(gl.getUniformLocation(p, "uFrost"), m.frost);
    gl.uniform1f(gl.getUniformLocation(p, "uTransparency"), m.transparency);
    gl.uniform1f(gl.getUniformLocation(p, "uLight"), m.light);
    gl.uniform1f(gl.getUniformLocation(p, "uGlint"), m.glint);
    gl.uniform1f(gl.getUniformLocation(p, "uRim"), m.rim);
    gl.uniform1f(gl.getUniformLocation(p, "uEnvLight"), m.envLight);
    gl.uniform1f(gl.getUniformLocation(p, "uReflection"), m.reflection);
    gl.uniform1f(gl.getUniformLocation(p, "uLightMode"), this.lightMode);

    gl.bindVertexArray(this.meshVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.CULL_FACE);
  }

  private loop = (now: number) => {
    if (this.destroyed) return;
    const dt = Math.min((now - (this.lastTime || now)) / 1000, 0.05);
    this.lastTime = now;
    this.render(dt);
    this.raf = requestAnimationFrame(this.loop);
  };

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
  }
}

export function createGlass3D(canvas: HTMLCanvasElement, options?: Glass3DOptions) {
  return new Glass3DScene(canvas, options);
}
