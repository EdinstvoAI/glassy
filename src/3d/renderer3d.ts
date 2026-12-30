import { resolveTint } from "../color.js";
import { ClickEffectController, type ClickEffectConfig, type ClickEffectKind, clickEffectDefaults } from "../effects.js";
import { type Material, type MaterialLayer, resolveMaterial, stackLayers } from "../material.js";
import { MaterialTransition, type MaterialTransitionOptions } from "../material-transition.js";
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

vec3 studioHDR(vec3 dir, float rough, float lightMode) {
  vec3 d = normalize(dir);
  float r = clamp(rough, 0.0, 1.0);

  vec3 baseDark = mix(vec3(0.015, 0.018, 0.026), vec3(0.06, 0.075, 0.11), smoothstep(-0.2, 0.85, d.y));
  vec3 baseLight = mix(vec3(0.22, 0.24, 0.28), vec3(0.72, 0.75, 0.80), smoothstep(-0.35, 0.75, d.y));
  vec3 env = mix(baseDark, baseLight, lightMode);

  float flagL = exp(-pow((d.x + 0.78) * 3.8, 2.0)) * smoothstep(-0.4, 0.5, d.y);
  float flagR = exp(-pow((d.x - 0.78) * 3.8, 2.0)) * smoothstep(-0.4, 0.5, d.y);
  env *= 1.0 - (flagL + flagR) * mix(0.72, 0.86, lightMode) * (1.0 - r * 0.55);

  float topBox = smoothstep(mix(0.74, 0.35, r), mix(0.86, 0.78, r), d.y)
               * smoothstep(mix(0.55, 0.85, r), mix(0.22, 0.5, r), abs(d.x))
               * smoothstep(mix(0.65, 0.9, r), mix(0.25, 0.55, r), abs(d.z));
  env += vec3(1.0, 0.99, 0.98) * topBox * mix(4.2, 2.8, r);

  vec3 stripL = normalize(vec3(-0.62, 0.42, 0.66));
  float sL = smoothstep(mix(0.90, 0.55, r), mix(0.975, 0.92, r), dot(d, stripL));
  env += vec3(0.72, 0.88, 1.0) * sL * mix(3.4, 1.8, r);

  vec3 stripR = normalize(vec3(0.66, 0.28, 0.69));
  float sR = smoothstep(mix(0.89, 0.52, r), mix(0.97, 0.90, r), dot(d, stripR));
  env += vec3(1.0, 0.86, 0.74) * sR * mix(2.9, 1.6, r);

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

  vec3 darkBg = mix(vec3(0.025, 0.028, 0.038), vec3(0.055, 0.065, 0.095), smoothstep(-0.2, 0.9, vUv.y));
  vec3 lightBg = mix(vec3(0.76, 0.78, 0.82), vec3(0.92, 0.93, 0.95), smoothstep(0.0, 0.9, vUv.y));
  vec3 col = mix(darkBg, lightBg, uLightMode);

  vec2 p = ndc * vec2(aspect, 1.0);
  float glowA = exp(-dot(p - vec2(-0.55, 0.22), p - vec2(-0.55, 0.22)) * 3.2);
  float glowB = exp(-dot(p - vec2(0.55, -0.05), p - vec2(0.55, -0.05)) * 3.0);
  col += vec3(0.95, 0.48, 0.25) * glowA * mix(0.28, 0.14, uLightMode);
  col += vec3(0.22, 0.68, 1.0) * glowB * mix(0.28, 0.14, uLightMode);

  float floorY = -1.26;
  if (rayDir.y < -0.001) {
    float t = (floorY - eye.y) / rayDir.y;
    if (t > 0.0 && t < 35.0) {
      vec3 hit = eye + rayDir * t;
      float distFade = exp(-dot(hit.xz, hit.xz) * 0.035);
      vec3 floorCol = mix(vec3(0.03, 0.035, 0.048), vec3(0.84, 0.86, 0.89), uLightMode);

      vec2 g = hit.xz * 1.4;
      vec2 grid = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), vec2(0.001));
      float line = (1.0 - min(min(grid.x, grid.y), 1.0)) * distFade;
      floorCol = mix(floorCol, mix(vec3(0.18, 0.21, 0.28), vec3(0.68, 0.71, 0.76), uLightMode), line * 0.28);

      float r2 = dot(hit.xz, hit.xz);
      float penumbra = exp(-r2 * 0.65) * mix(0.55, 0.28, uLightMode) * (0.45 + 0.55 * uShadow);
      float contact = exp(-r2 * 2.6) * mix(0.65, 0.42, uLightMode) * (0.45 + 0.55 * uShadow);
      floorCol *= 1.0 - clamp(penumbra + contact, 0.0, 0.84);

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
out vec3 vLocalPos;

void main() {
  mat4 mv = uView * uModel;
  vec4 viewPos = mv * vec4(aPosition, 1.0);
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(mv) * aNormal);
  vLocalPos = aPosition;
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
in vec3 vLocalPos;
uniform sampler2D uScene, uBack;
uniform vec2 uResolution;
uniform vec3 uTint, uLightDir;
uniform vec4 uEffect, uEffectParams, uEffectTint, uRipple;
uniform float uIor, uRefraction, uThickness, uDispersion, uFrost, uTransparency, uLight, uGlint, uRim, uEnvLight, uReflection, uLightMode;
out vec4 outColor;
${sharedStudioGlsl}

vec2 eHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123);
}

float eNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float iceRidge(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int yy = -1; yy <= 1; yy++) {
    for (int xx = -1; xx <= 1; xx++) {
      vec2 g = vec2(float(xx), float(yy));
      vec2 o = eHash2(i + g);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; }
      else if (d < d2) { d2 = d; }
    }
  }
  return smoothstep(0.07, 0.01, d2 - d1);
}

float iceBubbles(vec2 p, float density) {
  vec2 i = floor(p), f = fract(p);
  vec2 rnd = eHash2(i);
  float show = step(1.0 - density, fract(rnd.x * 17.3 + rnd.y * 31.7));
  float rad = mix(0.05, 0.16, fract(rnd.x * 53.1));
  return show * smoothstep(rad, rad * 0.2, length(f - (0.2 + rnd * 0.6)));
}

vec3 sampleSceneLin(vec2 uv, float lod) {
  vec3 s = textureLod(uScene, clamp(uv, vec2(0.002), vec2(0.998)), lod).rgb;
  return s * s;
}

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
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  // Tri-planar-like 2D surface coordinate locked to the 3D object so ice/cracks rotate with the model!
  vec2 surfCoord = vLocalPos.xy + vec2(vLocalPos.z * 0.65, -vLocalPos.z * 0.45);

  vec4 backData = texture(uBack, screenUv);
  vec3 backN = normalize(backData.rgb * 2.0 - 1.0);
  float frontDepth = (-vViewPos.z) / 10.0;
  float realThickness = clamp((backData.a - frontDepth) * 10.0, 0.08, 3.0);

  // ── 2D <-> 3D parity interactive click effects ──
  float eFreezeMask = 0.0, eIceTop = 0.0, eIceDeep = 0.0, eIceBubbles = 0.0, eIceFront = 0.0;
  float eMeltMask = 0.0, eMeniscus = 0.0;
  float eCrackLit = 0.0, eCrackDark = 0.0, eCrackDisp = 0.0;
  float ePrismRing = 0.0, eRippleCrest = 0.0;
  float eWaveWidth = max(mod(uEffectParams.w, 1000.0) * 0.01, 0.2);
  float eWaveSpread = max(floor(uEffectParams.w / 1000.0) * 0.01, 0.0);

  if (uRipple.w > 0.001) {
    vec2 rv = (screenUv - uRipple.xy) * vec2(aspect, 1.0);
    float rDist = length(rv);
    float waveR = uRipple.z * 0.65;
    float ringW = (0.045 + uRipple.z * 0.06) * eWaveWidth;
    float rEnv = exp(-uRipple.z * 3.2) * smoothstep(0.0, 0.04, uRipple.z) * uRipple.w;
    float diff = rDist - waveR;
    float ring = exp(-(diff * diff) / max(ringW * ringW, 0.0001)) * sin(diff / max(ringW * 0.45, 0.001) * 3.14159) * rEnv;
    N = normalize(N + vec3((rv / max(rDist, 0.001)) * ring * 0.42, 0.0));
    eRippleCrest = max(ring, 0.0);
  }

  bool hasEffect = uEffect.z > 0.001 && uEffect.w > 0.001 && uEffectParams.x > 0.5;
  if (hasEffect) {
    int eKind = int(uEffectParams.x + 0.5);
    vec2 eVec = (screenUv - uEffect.xy) * vec2(aspect, 1.0);
    float eDist = length(eVec);
    float eProg = uEffect.z;
    float eStr = uEffect.w;
    float eGrain = uEffectParams.y;
    if (eKind == 1) {
      // Transparent Baikal 3D ice locked to model surface
      vec2 ip = surfCoord * 2.4;
      float warp = eNoise(ip * 1.4) * 0.65 + eNoise(ip * 3.5) * 0.35;
      float frontR = eProg * 0.78 + (warp - 0.5) * 0.14 * eProg;
      eFreezeMask = (1.0 - smoothstep(frontR - 0.04, frontR + 0.02, eDist)) * smoothstep(0.0, 0.05, eProg) * eStr;
      eIceFront = smoothstep(0.05, 0.0, abs(eDist - frontR)) * smoothstep(0.0, 0.12, eProg) * (1.0 - smoothstep(0.86, 1.0, eProg)) * eStr;
      if (eFreezeMask > 0.001) {
        vec2 dShift = N.xy * 0.14;
        float r0Main = iceRidge(ip * 1.2);
        float r0 = max(r0Main, iceRidge(ip * 2.4 + vec2(4.3, 2.1)) * 0.7);
        float r1 = iceRidge(ip * 1.2 + dShift);
        float r2 = iceRidge(ip * 1.2 + dShift * 2.1);
        eIceTop = r0 * eFreezeMask;
        eIceDeep = clamp(r1 * 0.8 + r2 * 0.5, 0.0, 1.0) * eFreezeMask;
        float nC = eNoise(ip * 2.0);
        vec2 iceGrad = vec2(eNoise(ip * 2.0 + vec2(0.15, 0.0)) - nC, eNoise(ip * 2.0 + vec2(0.0, 0.15)) - nC);
        N = normalize(N + vec3((iceGrad * 0.55 + vec2(iceRidge(ip * 1.2 + vec2(0.06, 0.0)) - r0Main, iceRidge(ip * 1.2 + vec2(0.0, 0.06)) - r0Main) * 0.35) * eFreezeMask, 0.0));
        float cluster = smoothstep(0.32, 0.78, eNoise(ip * 1.4));
        float bDens = mix(0.20, 0.55, eGrain) * (0.35 + 0.65 * cluster);
        eIceBubbles = clamp(iceBubbles(ip * 6.5, bDens) * 0.95 + iceBubbles(ip * 4.2 + dShift * 4.0 + vec2(11.3, 4.7), bDens * 0.85) * 0.55, 0.0, 1.0) * eFreezeMask;
      }
    } else if (eKind == 2) {
      // Thermal radial thaw on frosted 3D glass
      float angM = atan(eVec.y, eVec.x);
      float organic = (eNoise(surfCoord * 4.5) - 0.5) * 0.09 + sin(angM * 4.0 + eProg * 3.0) * 0.02;
      float meltR = eProg * 0.72 + organic * eProg;
      float edgeDelta = eDist - meltR;
      float thawBand = 0.14 * eWaveWidth;
      eMeltMask = (1.0 - smoothstep(-thawBand, 0.04, edgeDelta)) * smoothstep(0.0, 0.05, eProg) * eStr;
      float dropZone = smoothstep(thawBand * 0.9, 0.0, abs(edgeDelta + thawBand * 0.22)) * smoothstep(0.0, 0.08, eProg) * (1.0 - smoothstep(0.92, 1.0, eProg)) * eStr;
      float drops = iceBubbles(surfCoord * 14.0, 0.48) * dropZone;
      eMeniscus = exp(-(edgeDelta * edgeDelta) / max(0.002 * eWaveWidth, 0.0001)) * smoothstep(0.0, 0.1, eProg) * eStr + drops * 0.8;
      N = normalize(N + vec3((eVec / max(eDist, 0.001)) * eMeniscus * 0.22, 0.0));
    } else if (eKind == 3) {
      // Physical 3D glass fracture: tilts each shard's 3D normal so refraction AND HDR reflections break!
      float crackR = eProg * 0.75;
      float inCrack = (1.0 - smoothstep(crackR - 0.04, crackR + 0.015, eDist)) * smoothstep(0.0, 0.04, eProg) * eStr;
      if (inCrack > 0.001) {
        float ang = atan(eVec.y, eVec.x);
        float spokes = 7.0 + floor(eGrain * 6.0);
        float spokeRaw = (ang + 3.14159265) / 6.2831853 * spokes;
        float spokeId = floor(spokeRaw);
        float jitter = (eNoise(vec2(eDist * 10.0, spokeId * 1.7)) - 0.5) * 0.30;
        float spokeF = fract(spokeRaw + jitter);
        float spokeDist = min(spokeF, 1.0 - spokeF) * (6.2831853 * max(eDist, 0.04) / spokes);

        float ringScale = mix(0.18, 0.10, eGrain);
        float ringCoord = eDist / ringScale + (eNoise(vec2(spokeId * 2.3, floor(eDist / ringScale) * 3.1)) - 0.5) * 0.42;
        float ringId = floor(ringCoord);
        float ringF = fract(ringCoord);
        float ringDist = min(ringF, 1.0 - ringF) * ringScale;
        float ringMask = smoothstep(ringScale * 0.45, ringScale * 0.9, eDist);

        float cDist = min(spokeDist, mix(9.0, ringDist, step(0.15, ringMask)));
        float thinCrack = (1.0 - smoothstep(0.002, 0.008, cDist)) * inCrack;

        vec2 shardSeed = eHash2(vec2(spokeId + 11.0, ringId * 7.0 + 3.0));
        vec2 shardTilt = (shardSeed - 0.5) * 0.36 * inCrack;
        N = normalize(N + vec3(shardTilt, 0.0));
        vec2 cDir = spokeDist < ringDist ? vec2(-sin(ang), cos(ang)) * (spokeF < 0.5 ? 1.0 : -1.0) : (eVec / max(eDist, 0.001)) * (ringF < 0.5 ? 1.0 : -1.0);
        float lipDot = dot(cDir, normalize(uLightDir.xy));
        eCrackLit = thinCrack * (0.35 + 0.65 * max(lipDot, 0.0));
        eCrackDark = thinCrack * max(-lipDot, 0.2);
        eCrackDisp = thinCrack * eWaveSpread;
      }
    } else if (eKind == 4) {
      // Tunable 3D chromatic shockwave ring
      float pWaveR = eProg * 0.58;
      float pRingW = (0.05 + eProg * 0.065) * eWaveWidth;
      float pEnv = exp(-eProg * 1.35) * smoothstep(0.0, 0.04, eProg) * (1.0 - smoothstep(0.82, 1.0, eProg)) * eStr;
      float pDiff = eDist - pWaveR;
      ePrismRing = exp(-(pDiff * pDiff) / max(pRingW * pRingW, 0.0001)) * pEnv;
      vec2 pDir = eVec / max(eDist, 0.001);
      N = normalize(N + vec3(pDir * sin(pDiff / max(pRingW * 0.45, 0.001) * 3.14159) * ePrismRing * 0.38, 0.0));
    } else if (eKind == 5) {
      // Organic pocket defrost across the 3D surface
      vec2 dp = surfCoord * 2.6;
      float fbm = eNoise(dp) * 0.52 + eNoise(dp * 2.15 + vec2(4.7, 1.9)) * 0.28 + eNoise(dp * 4.6 + vec2(9.2, 6.1)) * 0.14 + eNoise(dp * 9.5 + vec2(2.3, 8.4)) * 0.06;
      float clearVal = mix(-0.18, 1.18, eProg) - fbm;
      float soft = 0.24 * eWaveWidth;
      eMeltMask = smoothstep(-soft, soft, clearVal) * smoothstep(0.0, 0.03, eProg) * eStr;
      float rimM = smoothstep(soft, 0.0, abs(clearVal)) * smoothstep(0.0, 0.08, eProg) * (1.0 - smoothstep(0.88, 1.0, eProg)) * eStr;
      eMeniscus = rimM * 0.35 + iceBubbles(surfCoord * 13.0, 0.36) * rimM * 0.65;
    }
  }

  float cosI = clamp(dot(N, V), 0.0, 1.0);
  float baseIor = max(uIor, 1.005);
  float thickFactor = (uThickness / 24.0) * (0.45 + 0.55 * realThickness) * uRefraction;
  float effFrost = uFrost * (1.0 - eMeltMask);
  float frostLod = effFrost * effFrost * 5.8 * (0.55 + 0.45 * realThickness);

  float dispDelta = (uDispersion + ePrismRing * 1.15 * eWaveSpread + eCrackDisp * 0.85) * 0.055;
  vec3 dirR, dirG, dirB;
  bool tirR, tirG, tirB;
  vec2 offR = traceOffset(V, N, backN, max(1.002, baseIor - dispDelta), thickFactor, dirR, tirR);
  vec2 offG = traceOffset(V, N, backN, baseIor, thickFactor, dirG, tirG);
  vec2 offB = traceOffset(V, N, backN, baseIor + dispDelta, thickFactor, dirB, tirB);

  vec3 transmitted;
  if (dispDelta > 0.0004) {
    vec3 cR = tirR ? studioHDR(dirR, effFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offR, frostLod);
    vec3 cG = tirG ? studioHDR(dirG, effFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offG, frostLod);
    vec3 cB = tirB ? studioHDR(dirB, effFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offB, frostLod);
    vec3 cRG = sampleSceneLin(screenUv + mix(offR, offG, 0.5), frostLod);
    vec3 cGB = sampleSceneLin(screenUv + mix(offG, offB, 0.5), frostLod);
    transmitted = vec3(
      cR.r * 0.62 + cRG.r * 0.38,
      cRG.g * 0.25 + cG.g * 0.50 + cGB.g * 0.25,
      cGB.b * 0.38 + cB.b * 0.62
    );
  } else {
    transmitted = tirG ? studioHDR(dirG, effFrost * 0.5, uLightMode) : sampleSceneLin(screenUv + offG, frostLod);
  }

  vec3 rInG = refract(-V, N, 1.0 / baseIor);
  float backCos = clamp(dot(-backN, -rInG), 0.0, 1.0);
  float backF = 0.04 + 0.96 * pow(1.0 - backCos, 3.4);
  vec3 internalRefl = studioHDR(reflect(rInG, -backN), effFrost * 0.55, uLightMode) * backF * 0.55;
  transmitted += internalRefl * (0.4 + 0.6 * uLight);

  vec3 tintLin = max(uTint * uTint, vec3(0.02));
  vec3 sigma = (vec3(1.0) - tintLin) * (1.0 - uTransparency) * 3.8 + vec3(0.045, 0.038, 0.032);
  vec3 body = transmitted * exp(-sigma * realThickness);

  float f0 = pow((baseIor - 1.0) / (baseIor + 1.0), 2.0);
  float fresnel = f0 + (1.0 - f0) * pow(1.0 - cosI, 4.8);
  vec3 reflHDR = studioHDR(reflect(-V, N), effFrost * 0.65, uLightMode);
  vec3 hdr = mix(body, reflHDR, clamp(fresnel * (0.72 + 0.28 * uReflection), 0.0, 0.96));

  if (uEnvLight > 0.001) {
    vec3 rimCol = sampleSceneLin(screenUv + N.xy * 0.06, 2.2);
    hdr += rimCol * pow(1.0 - cosI, 2.6) * uEnvLight * 1.1;
  }

  // Click effect optical lighting contributions in HDR space
  if (eFreezeMask > 0.001) {
    vec3 iceCol = uEffectTint.a > 0.01 ? uEffectTint.rgb : vec3(0.32, 0.78, 0.98);
    hdr *= mix(vec3(1.0), vec3(0.80, 0.95, 1.08), eFreezeMask * 0.65);
    hdr += iceCol * (eIceDeep * 0.75 + eIceFront * 0.6) + mix(iceCol, vec3(1.0), 0.7) * (eIceTop * 1.25 + eIceBubbles * 1.1);
  }
  if (eMeniscus > 0.001) {
    hdr += vec3(1.0) * eMeniscus * 0.7;
  }
  if (eCrackLit > 0.001 || eCrackDark > 0.001) {
    hdr *= 1.0 - eCrackDark * 0.55;
    hdr += vec3(1.0, 0.99, 0.98) * eCrackLit * 2.2;
  }
  if (ePrismRing > 0.002) {
    float pHue = clamp(length((screenUv - uEffect.xy) * vec2(aspect, 1.0)) * 3.2 - uEffect.z * 1.5, 0.0, 2.0);
    vec3 spectrum = 0.5 + 0.5 * cos(6.28318 * (pHue + vec3(0.0, 0.33, 0.67)));
    vec3 waveCol = uEffectTint.a > 0.01 ? mix(spectrum, uEffectTint.rgb, uEffectTint.a) : spectrum;
    hdr += waveCol * ePrismRing * (1.2 + 0.6 * eWaveSpread);
  }
  if (eRippleCrest > 0.001) {
    vec3 ripCol = uEffectTint.a > 0.01 ? uEffectTint.rgb : vec3(1.0);
    hdr += ripCol * eRippleCrest * 0.75;
  }

  vec3 L = normalize(uLightDir);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), mix(260.0, 22.0, effFrost));
  float specBack = pow(max(dot(-backN, H), 0.0), 90.0) * 0.35 * (1.0 - effFrost * 0.8);
  hdr += vec3(1.0, 0.99, 0.98) * (spec * 3.2 + specBack * 1.4) * uGlint * (0.35 + 0.85 * uLight);

  vec3 mapped = aces(hdr);
  outColor = vec4(pow(mapped, vec3(1.0 / 2.15)), 1.0);
}`;

export interface Glass3DOptions {
  material?: string | MaterialLayer;
  shape?: "sphere" | "rounded-box" | "torus";
  autoRotate?: boolean;
  studio?: "light" | "dark";
  clickEffect?: Partial<ClickEffectConfig>;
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
  private materialTransition: MaterialTransition | null = null;
  private clickEffect = new ClickEffectController();
  private rippleX = 0.5;
  private rippleY = 0.5;
  private rippleTime = -1;
  private rippleStrength = 0;
  private yaw = 0.55;
  private pitch = 0.28;
  private distance = 3.8;
  private autoRotate = true;
  private lightMode = 1;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private movedDist = 0;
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

    this.setClickEffect(options.clickEffect ?? { effect: "freeze", mode: "toggle" });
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
    if (lower.endsWith(".glb")) mesh = parseGLB(await file.arrayBuffer());
    else if (lower.endsWith(".obj")) mesh = parseOBJ(await file.text());
    else throw new Error("Unsupported 3D format. Upload a .glb or .obj file.");
    this.setMesh(mesh);
    return { vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 };
  }

  setMaterial(input: string | MaterialLayer) {
    this.materialTransition?.cancel();
    this.materialTransition = null;
    const layer = typeof input === "string" ? getGlassTheme(input) : input;
    this.material = resolveMaterial(stackLayers(layer));
    this.tint = resolveTint(this.material.tint);
  }

  transitionTo(target: string | MaterialLayer, options: MaterialTransitionOptions = {}) {
    const layer = typeof target === "string" ? getGlassTheme(target) : target;
    const from = this.materialTransition?.moving
      ? this.materialTransition.value
      : { material: this.material, tint: this.tint, lightColor: [1, 1, 1] as readonly [number, number, number] };
    const nextMat = resolveMaterial(stackLayers(layer));
    const nextTint = resolveTint(nextMat.tint);
    this.material = nextMat;
    this.tint = nextTint;
    const to = { material: nextMat, tint: nextTint, lightColor: [1, 1, 1] as readonly [number, number, number] };
    this.materialTransition ??= new MaterialTransition(from);
    return this.materialTransition.start(from, to, options);
  }

  getMaterial(): Material {
    return { ...this.material };
  }

  setClickEffect(config: Partial<ClickEffectConfig>) {
    this.clickEffect.configure({ ...this.clickEffect.config, ...clickEffectDefaults, ...this.clickEffect.config, ...config });
  }

  triggerEffect(options?: { x?: number; y?: number; effect?: ClickEffectKind }) {
    const u = options?.x ?? 0.5;
    const v = options?.y ?? 0.5;
    const kind = options?.effect ?? this.clickEffect.config.effect;
    if (kind === "ripple") {
      this.rippleX = u; this.rippleY = v; this.rippleTime = 0; this.rippleStrength = this.clickEffect.config.strength;
      return true;
    }
    return this.clickEffect.trigger(u, v, kind);
  }

  clearEffect() { this.clickEffect.clear(); }
  toggleEffect(options?: { x?: number; y?: number; effect?: ClickEffectKind }) {
    return this.clickEffect.toggle(options?.x ?? 0.5, options?.y ?? 0.5, options?.effect);
  }
  freeze(options?: { x?: number; y?: number }) { return this.triggerEffect({ ...options, effect: "freeze" }); }
  unfreeze() { this.clearEffect(); }
  toggleFreeze(options?: { x?: number; y?: number }) { return this.toggleEffect({ ...options, effect: "freeze" }); }

  setAutoRotate(enabled: boolean) {
    this.autoRotate = enabled;
  }

  private toUv(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return {
      u: (e.clientX - r.left) / Math.max(r.width, 1),
      v: 1 - (e.clientY - r.top) / Math.max(r.height, 1),
    };
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.movedDist = 0;
    this.canvas.setPointerCapture(e.pointerId);
    if (this.clickEffect.config.mode === "hold") {
      const { u, v } = this.toUv(e);
      this.clickEffect.onPointerDown(u, v);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.movedDist += Math.hypot(dx, dy);
    this.yaw += dx * 0.008;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + dy * 0.008));
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.clickEffect.config.mode === "hold") {
      this.clickEffect.onPointerUp();
      return;
    }
    // Fire click effect on clean click (< 6px drag) so orbit drag never accidentally triggers cracks/freeze
    if (this.movedDist < 6) {
      const { u, v } = this.toUv(e);
      const res = this.clickEffect.onPointerDown(u, v);
      if (res === "ripple") {
        this.rippleX = u; this.rippleY = v; this.rippleTime = 0; this.rippleStrength = this.clickEffect.config.strength;
      }
    }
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
    this.clickEffect.step(dt);
    if (this.rippleTime >= 0) {
      this.rippleTime += dt / Math.max(this.clickEffect.config.duration / 1000, 0.2);
      if (this.rippleTime >= 1) this.rippleTime = -1;
    }

    let m = this.material;
    let tint = this.tint;
    if (this.materialTransition?.moving) {
      const stepped = this.materialTransition.step(dt);
      m = stepped.material;
      tint = stepped.tint;
      if (!this.materialTransition.moving) this.materialTransition = null;
    }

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
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uShadow"), m.shadow);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uLight"), m.light);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uLightMode"), this.lightMode);
    gl.uniform1f(gl.getUniformLocation(this.bgProg, "uDistance"), this.distance);
    gl.uniform3f(gl.getUniformLocation(this.bgProg, "uTint"), tint[0], tint[1], tint[2]);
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

    // Pass 3: ACES HDR crystal 3D glass + 2D-parity click effects
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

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
    gl.uniform3f(gl.getUniformLocation(p, "uTint"), tint[0], tint[1], tint[2]);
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

    const eff = this.clickEffect.uniforms();
    gl.uniform4f(gl.getUniformLocation(p, "uEffect"), eff?.originX ?? 0, eff?.originY ?? 0, eff?.progress ?? 0, eff?.strength ?? 0);
    const packed = Math.round((eff?.width ?? this.clickEffect.config.width) * 100) + Math.round((eff?.spread ?? this.clickEffect.config.spread) * 100) * 1000;
    gl.uniform4f(gl.getUniformLocation(p, "uEffectParams"), eff?.kind ?? 0, eff?.grain ?? 0, 1, packed);
    const et = eff?.tint;
    gl.uniform4f(gl.getUniformLocation(p, "uEffectTint"), et?.[0] ?? 1, et?.[1] ?? 1, et?.[2] ?? 1, et?.[3] ?? 0);
    gl.uniform4f(gl.getUniformLocation(p, "uRipple"), this.rippleX, this.rippleY, this.rippleTime >= 0 ? this.rippleTime : 0, this.rippleTime >= 0 ? this.rippleStrength : 0);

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
