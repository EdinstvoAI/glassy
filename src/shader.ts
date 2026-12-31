export const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const fragment = `#version 300 es
precision highp float;

const int MAX_SHAPES = 64;
const float SOFTNESS = 2.7;

uniform sampler2D uBackdrop, uFrosted, uPathField;
uniform vec4 uBoxes[MAX_SHAPES];
uniform vec4 uForms[MAX_SHAPES];
uniform vec4 uRadii[MAX_SHAPES];
uniform vec4 uTints[MAX_SHAPES];
uniform vec2 uPathGrid;
uniform float uIor;
uniform bool uPhysicalDispersion;
uniform float uQuality;
uniform float uQualityPulse;
uniform int uDiagnostic;
uniform int uCount;
uniform vec2 uCanvas, uUvOrigin, uUvPerPx, uTexSize, uLightDir;
uniform vec3 uTint, uTouch, uLightColor;
uniform vec4 uRipple, uEffect, uEffectParams, uEffectTint;
uniform float uStrokeThickness, uShadow;
uniform float uViewY, uPad, uDpr, uPeak, uLensing, uVisibility, uLight, uTransparency, uThickness, uRefraction, uDepth, uDispersion, uFrost, uSplay, uBloom, uGlint, uRim, uLift, uLightSoftness, uLightDiffusion, uReflection, uFlow, uEnvLight, uMagnify;
out vec4 outColor;

float cornerFor(vec2 p, vec4 r) {
  vec2 rs = p.x > 0.0 ? vec2(r.y, r.z) : vec2(r.x, r.w);
  return p.y > 0.0 ? rs.y : rs.x;
}

float roundedBox(vec2 p, vec2 b, float cr) {
  vec2 q = abs(p) - b + cr;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cr;
}

float softMin(float a, float b) {
  float lo = min(a, b);
  return lo * pow(1.0 + pow(lo / max(a, b), SOFTNESS), -1.0 / SOFTNESS);
}

float blend(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

vec2 shapeDistance(vec2 p, vec2 b, int index, float cr) {
  float kind = uForms[index].z;
  if (kind < 0.5) return vec2(roundedBox(p, b, cr), 0.0);
  if (kind > 3.5) { float d = length(p) - min(b.x, b.y); return vec2(d, -d); }
  if (kind > 2.5) {
    float aspect = max(uForms[index].w, 0.001);
    vec2 local = p / b * vec2(min(1.0, aspect), min(1.0, 1.0 / aspect)) * 126.0 + 128.0;
    vec2 safe = clamp(local, vec2(0.5), vec2(255.5));
    vec2 cell = vec2(mod(float(index), uPathGrid.x), floor(float(index) / uPathGrid.x));
    vec4 fieldValue = texture(uPathField, (cell * 256.0 + safe) / (uPathGrid * 256.0));
    float scale = max(b.x, b.y) / 126.0;
    float extra = length(local - safe) * scale;
    float raw = (dot(fieldValue.rg, vec2(65280.0, 255.0)) / 65535.0 * 1024.0 - 512.0) * scale + extra;
    float smoothDistance = (dot(fieldValue.ba, vec2(65280.0, 255.0)) / 65535.0 * 1024.0 - 512.0) * scale + extra;
    return vec2(raw, -smoothDistance);
  }
  vec2 q = abs(p) / b;
  float power = kind < 1.5 ? 2.0 : uForms[index].w;
  float sum = pow(q.x, power) + pow(q.y, power);
  float radial = pow(sum, 1.0 / power);
  if (radial < 0.0001) return vec2(-min(b.x, b.y), min(b.x, b.y));
  vec2 gradient = pow(q, vec2(power - 1.0)) / b / pow(sum, (power - 1.0) / power);
  float distance = (radial - 1.0) / max(length(gradient), 0.0001);
  return vec2(distance, -distance);
}

// ── x is the distance to the merged outline, y how deep the point sits inside it, without creases
vec2 field(vec2 p) {
  float joined = 1e5;
  float apart = 1e5;
  float smoothJoined = 1e5;
  float smoothApart = 1e5;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec2 c = p - uBoxes[i].xy;
    vec2 b = uBoxes[i].zw;
    float r = cornerFor(c, uRadii[i]);
    vec2 shape = shapeDistance(c, b, i, r);
    float own = shape.x;
    float smoothOwn = own;
    if (own < 0.0) {
      float interior = shape.y;
      if (uForms[i].z < 0.5) {
        vec2 edges = max(b - sqrt(c * c + vec2(0.01)), 0.0) + r + 0.001;
        float round = r / min(b.x, b.y);
        round *= round;
        interior = mix(softMin(edges.x, edges.y) - r, -own, round * round);
      }
      smoothOwn = mix(own, -max(interior, 0.0), smoothstep(0.0, max(2.0 * uDpr, uPeak * 0.15), -own));
    }
    if (uForms[i].y > 0.0) { joined = blend(joined, own, uForms[i].y); smoothJoined = blend(smoothJoined, smoothOwn, uForms[i].y); }
    else { apart = min(apart, own); smoothApart = min(smoothApart, smoothOwn); }
  }
  float d = min(joined, apart);
  float interior = -min(smoothJoined, smoothApart);
  float transition = smoothstep(0.0, max(2.0 * uDpr, uPeak * 0.15), -d);
  return vec2(d, mix(-d, interior, transition));
}

// Smooth per-shape tint and press-glow interpolation across merged bridges
vec4 blendShapeMaterial(vec2 p) {
  if (uCount <= 1) return vec4(uTint, uTints[0].a);
  vec4 acc = vec4(0.0);
  float wSum = 0.0;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec2 c = p - uBoxes[i].xy;
    vec2 b = uBoxes[i].zw;
    float own = shapeDistance(c, b, i, cornerFor(c, uRadii[i])).x;
    float k = max(uForms[i].y * 0.65, 6.0 * uDpr);
    float w = exp(-max(own, 0.0) / k);
    acc += uTints[i] * w;
    wSum += w;
  }
  return wSum > 1e-5 ? acc / wSum : vec4(uTint, 0.0);
}

vec2 toUv(vec2 px) {
  return uUvOrigin + px * uUvPerPx;
}

vec3 pick(vec2 px, float lod, float clarity) {
  vec2 uv = toUv(px);
  if (uFrost <= 0.0) return textureLod(uBackdrop, uv, lod).rgb;
  vec3 frosted = texture(uFrosted, uv).rgb;
  float frostFade = smoothstep(0.0, 0.035, uFrost);
  float sharpWeight = max(clarity, 1.0 - frostFade);
  if (sharpWeight <= 0.0001) return frosted;
  return mix(frosted, textureLod(uBackdrop, uv, max(lod * frostFade, uFrost * 1.5 * clarity)).rgb, sharpWeight);
}

// 7-tap spectral dispersion in approximate linear energy space (sqrt(sum(c^2 * w))) for luminous prism edges without dark sRGB halos
vec3 spectralSample(vec2 redAt, vec2 blueAt, float squeeze, float clarity) {
  float spreadPx = length(blueAt - redAt);
  if (spreadPx < 0.02) return pick((redAt + blueAt) * 0.5, squeeze, clarity);
  if (uQuality <= 0.01 || spreadPx < 0.2) {
    vec2 mid = (redAt + blueAt) * 0.5;
    return vec3(pick(redAt, squeeze, clarity).r, pick(mid, squeeze, clarity).g, pick(blueAt, squeeze, clarity).b);
  }
  float lod = uFrost <= 0.0 ? uQualityPulse * 0.55 : max(squeeze, log2(max(spreadPx / 3.0, 1.0)));
  // Continuous 3-tier spectral dispersion: low (0.0, 3-tap) <-> medium (0.5, 5-tap) <-> high (1.0, 7-tap)
  if (uQuality <= 0.51) {
    vec3 e5 = vec3(0.0);
    vec3 m0 = pick(mix(redAt, blueAt, 0.00), lod, clarity); e5 += m0 * m0 * vec3(0.45, 0.00, 0.00);
    vec3 m1 = pick(mix(redAt, blueAt, 0.25), lod, clarity); e5 += m1 * m1 * vec3(0.45, 0.25, 0.00);
    vec3 m2 = pick(mix(redAt, blueAt, 0.50), lod, clarity); e5 += m2 * m2 * vec3(0.10, 0.50, 0.10);
    vec3 m3 = pick(mix(redAt, blueAt, 0.75), lod, clarity); e5 += m3 * m3 * vec3(0.00, 0.25, 0.45);
    vec3 m4 = pick(mix(redAt, blueAt, 1.00), lod, clarity); e5 += m4 * m4 * vec3(0.00, 0.00, 0.45);
    vec3 mid5 = sqrt(max(e5, vec3(0.0)));
    if (uQuality >= 0.49) return mid5;
    vec3 fast3 = vec3(m0.r, m2.g, m4.b);
    return mix(fast3, mid5, clamp(uQuality * 2.0, 0.0, 1.0));
  }
  vec3 energy = vec3(0.0);
  vec3 c0 = pick(mix(redAt, blueAt, 0.000), lod, clarity); energy += c0 * c0 * vec3(0.36, 0.00, 0.00);
  vec3 c1 = pick(mix(redAt, blueAt, 0.167), lod, clarity); energy += c1 * c1 * vec3(0.34, 0.08, 0.00);
  vec3 c2 = pick(mix(redAt, blueAt, 0.333), lod, clarity); energy += c2 * c2 * vec3(0.22, 0.24, 0.00);
  vec3 c3 = pick(mix(redAt, blueAt, 0.500), lod, clarity); energy += c3 * c3 * vec3(0.08, 0.36, 0.08);
  vec3 c4 = pick(mix(redAt, blueAt, 0.667), lod, clarity); energy += c4 * c4 * vec3(0.00, 0.24, 0.22);
  vec3 c5 = pick(mix(redAt, blueAt, 0.833), lod, clarity); energy += c5 * c5 * vec3(0.00, 0.08, 0.34);
  vec3 c6 = pick(mix(redAt, blueAt, 1.000), lod, clarity); energy += c6 * c6 * vec3(0.00, 0.00, 0.36);
  vec3 full7 = sqrt(max(energy, vec3(0.0)));
  if (uQuality >= 0.99) return full7;
  // Blend smoothly from 5-tap medium (0.5) to 7-tap high (1.0) without extra texture fetches
  vec3 approx5 = sqrt(max(
    c0 * c0 * vec3(0.45, 0.0, 0.0) +
    c2 * c2 * vec3(0.45, 0.25, 0.0) +
    c3 * c3 * vec3(0.10, 0.50, 0.10) +
    c4 * c4 * vec3(0.0, 0.25, 0.45) +
    c6 * c6 * vec3(0.0, 0.0, 0.45),
    vec3(0.0)
  ));
  return mix(approx5, full7, clamp((uQuality - 0.5) * 2.0, 0.0, 1.0));
}

vec3 screenBlend(vec3 base, vec3 top) {
  return 1.0 - (1.0 - clamp(base, 0.0, 1.0)) * (1.0 - clamp(top, 0.0, 1.0));
}

vec2 eHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123);
}

float eNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Sharp angular crystalline fracture line for deep Baikal-style internal ice slabs
float iceRidge(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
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
  return 1.0 - smoothstep(0.008, 0.065, d2 - d1);
}

// Tiny suspended air bubbles trapped in transparent ice
float iceBubbles(vec2 p, float density) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 rnd = eHash2(i);
  float show = step(1.0 - density, fract(rnd.x * 17.3 + rnd.y * 31.7));
  float rad = mix(0.05, 0.16, fract(rnd.x * 53.1));
  float d = length(f - (0.2 + rnd * 0.6));
  return show * (1.0 - smoothstep(rad * 0.2, rad, d));
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uCanvas.y - (gl_FragCoord.y - uViewY));
  vec2 f = field(px);
  float d = f.x;
  float mask = 1.0 - smoothstep(-0.75, 0.75, d);
  float edgeLight = smoothstep(0.06, 0.78, uLensing);

  // Fast early-out for all padding pixels strictly outside the glass outline (skips normals, refraction, 7-tap dispersion, reflections)
  if (d > 0.75 && uDiagnostic == 0) {
    float edgeFade = 1.0 - smoothstep(uPad * 0.25, uPad, d);
    float shadowAlpha = uShadow > 0.0
      ? (exp(-d / max(4.0 * uDpr, 1.0)) * 0.45 + exp(-d / max(14.0 * uDpr, 1.0)) * 0.35) * uShadow * edgeFade
      : 0.0;
    float spill = (uBloom > 0.0 && uLight > 0.0) ? exp(-d / (uPad * 0.3)) * uBloom * 0.4 * uLight * edgeLight : 0.0;
    if (spill <= 0.0005 && shadowAlpha <= 0.0005) { outColor = vec4(0.0); return; }
    vec3 spillRgb = vec3(0.0);
    if (spill > 0.0005) {
      float texels = max(uUvPerPx.x * uTexSize.x, uUvPerPx.y * uTexSize.y);
      float haloLod = log2(max(28.0 * uDpr * texels, 1.0));
      vec3 halo = textureLod(uBackdrop, toUv(px), haloLod).rgb;
      spillRgb = mix(halo, vec3(1.0), 0.6) * spill;
    }
    outColor = vec4(spillRgb, clamp(spill + shadowAlpha, 0.0, 1.0)) * uVisibility;
    return;
  }

  float texels = max(uUvPerPx.x * uTexSize.x, uUvPerPx.y * uTexSize.y);
  float haloLod = log2(max(28.0 * uDpr * texels, 1.0));

  float band = min(mix(max(uDepth * uDpr, 1.0), uPeak, uSplay * uSplay), uPeak);
  float s = 1.0 - clamp(f.y / band, 0.0, 1.0);
  float iorScale = clamp((uIor - 1.0) * 2.0, 0.0, 1.6);
  vec2 lensCenter = uCount == 1 ? uBoxes[0].xy : uCanvas * 0.5;
  vec2 zoomShift = abs(uMagnify - 1.0) > 0.001
    ? (px - lensCenter) * (1.0 / max(uMagnify, 0.25) - 1.0) * (1.0 - 0.25 * s * s) * uLensing
    : vec2(0.0);
  vec2 radialMag = zoomShift + (uCount == 1 ? -(px - uBoxes[0].xy) * 0.02 * (1.0 - s * 0.5) * iorScale * uRefraction * uLensing : vec2(0.0));

  vec2 fromTouch = px - uTouch.xy;
  float reach = 90.0 * uDpr;
  float touch = exp(-dot(fromTouch, fromTouch) / (reach * reach)) * uTouch.z;

  bool hasClickEffect = uEffect.z > 0.001 && uEffect.w > 0.001 && uEffectParams.x > 0.5;
  bool envNearEdge = uEnvLight > 0.001 && f.y < 42.0 * uDpr;

  // Fast path for flat interior pixels well inside the bevel & shoulder zone (handles constant-normal F0 Fresnel analytically!)
  bool flatDispersionTiny = uDispersion <= 0.001 || dot(radialMag, radialMag) * uDispersion * uDispersion * 0.04 < 0.04;
  if (s <= 0.0001 && f.y >= 18.0 * uDpr && uFlow <= 0.0 && uRipple.w <= 0.001 && !envNearEdge && !hasClickEffect && uQualityPulse <= 0.001 && flatDispersionTiny && uDiagnostic == 0) {
    vec2 shift = radialMag - fromTouch * touch * 0.12;
    vec2 at = px + shift;
    // Never call dFdx/dFdy inside non-uniform control flow (causes 2x2 quad-boundary seams!)
    float squeeze = uFrost <= 0.0 ? 0.0 : log2(max(texels, 1.0));
    vec3 col = pick(at, squeeze, 0.0);
    vec4 shapeMat = blendShapeMaterial(px);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float chroma = max(max(col.r, col.g), col.b) - min(min(col.r, col.g), col.b);
    float satBoost = mix(1.0, 1.22, 1.0 - 0.38 * smoothstep(0.12, 0.72, chroma));
    col = mix(vec3(luma), col, satBoost);
    col = mix(shapeMat.rgb, col, uTransparency);
    col = col * (1.0 + uLift) + uLift * 0.08;

    vec2 centered = (px - uCanvas * 0.5) / (uCanvas * 0.5);
    float lit = max(uLightSoftness / (1.0 + uLightSoftness), 0.0);
    col *= mix(vec3(1.0), uLightColor, uLight * 0.10);
    float aimed = 1.0 - uLightDiffusion * 0.6;
    col = screenBlend(col, uLight * uLightColor * ((lit * 0.06 + dot(centered, uLightDir) * 0.008) * aimed + uLightDiffusion * 0.03));

    float topSheen = (1.0 - smoothstep(-0.95, 0.25, centered.y)) * 0.04 * uLight * uLensing;
    float highlight = pow(0.92387953, mix(48.0, 12.0, uLightSoftness));
    col = screenBlend(col, uLightColor * (topSheen + edgeLight * uGlint * uLight * highlight * 0.72 * (1.0 - uLightDiffusion * 0.5)));

    // Analytical normal-incidence dielectric Fresnel (n = (0,0,1)) so default/preset reflection still hits the fast path seamlessly
    float envStrength = max(uReflection, 0.18 * uLight * uLensing);
    if (envStrength > 0.0 && uIor > 1.00001) {
      float f0Root = (uIor - 1.0) / (uIor + 1.0);
      float f0 = f0Root * f0Root;
      vec3 around = textureLod(uBackdrop, toUv(px), haloLod * uFrost * 0.65).rgb;
      vec3 mirrored = clamp(around * mix(vec3(1.0), uLightColor, 0.45) * (0.85 + uLight * 0.2), 0.0, 1.0);
      col = mix(col, mirrored, clamp(envStrength * f0, 0.0, 0.85));
    }

    float glowLift = clamp(touch * 0.65 + shapeMat.a * 0.35, 0.0, 1.2);
    if (glowLift > 0.001) {
      vec3 halo = textureLod(uBackdrop, toUv(px), haloLod).rgb;
      vec3 lifted = pow(max(col, vec3(0.002)), vec3(1.0 / (1.0 + glowLift * 0.85)));
      col = mix(col, lifted, 0.82) + glowLift * 0.07 * mix(halo, uLightColor, 0.65);
    }
    outColor = vec4(clamp(col, 0.0, 1.0), 1.0) * uVisibility;
    return;
  }

  vec3 halo = textureLod(uBackdrop, toUv(px), haloLod).rgb;
  float spill = exp(-max(d, 0.0) / (uPad * 0.3)) * uBloom * 0.4 * uLight * edgeLight;
  vec3 spillColor = mix(halo, vec3(1.0), 0.6);

  float height = sqrt(max(1.0 - s * s, 0.0));
  float bevelHeight = min(uThickness * uDpr * 0.5, band) * mix(0.55, 1.0, uLensing);
  float opticalPath = uThickness * uDpr - bevelHeight * (1.0 - height) * 0.25;
  float bevelCurve = s * s;
  vec2 g = vec2(0.0);
  vec3 n = vec3(0.0, 0.0, 1.0);
  vec2 refractionShift = radialMag;
  if (s > 0.0001 || envNearEdge || uDiagnostic != 0) {
    float e = uDpr;
    vec2 slope = vec2(field(px - vec2(e, 0.0)).y - field(px + vec2(e, 0.0)).y, field(px - vec2(0.0, e)).y - field(px + vec2(0.0, e)).y);
    vec2 gradient = slope / (2.0 * e);
    g = gradient / sqrt(dot(gradient, gradient) + 0.04);
    if (s > 0.0001) {
      n = normalize(vec3(gradient * s / sqrt(max(1.0 - s * s, 0.0025)) * bevelHeight / band, 1.0));
      vec3 ray = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / uIor);
      vec2 bezelPull = -g * bevelCurve * band * 0.50 * iorScale * uRefraction * uLensing;
      vec2 snellShift = ray.xy / max(-ray.z, 0.25) * opticalPath * uRefraction * uLensing;
      refractionShift = snellShift + bezelPull + radialMag;
    }
  }
  vec2 shift = refractionShift;

  if (uFlow > 0.0) {
    float reachOut = 32.0 * uDpr;
    float blurred = haloLod;
    vec2 lean = vec2(
      dot(vec3(0.6, 0.15, 0.25), textureLod(uBackdrop, toUv(px + vec2(reachOut, 0.0)), blurred).rgb - textureLod(uBackdrop, toUv(px - vec2(reachOut, 0.0)), blurred).rgb),
      dot(vec3(0.6, 0.15, 0.25), textureLod(uBackdrop, toUv(px + vec2(0.0, reachOut)), blurred).rgb - textureLod(uBackdrop, toUv(px - vec2(0.0, reachOut)), blurred).rgb)
    );
    lean /= 1.0 + length(lean) * 1.5;
    shift += lean * opticalPath * uFlow * 1.6 * uLensing;
  }

  shift -= fromTouch * touch * 0.12;
  float rippleCrest = 0.0;
  if (uRipple.w > 0.001) {
    vec2 fromRipple = px - uRipple.xy;
    float rDist = length(fromRipple);
    float rWidth = uEffectParams.w > 0.5 ? max(mod(uEffectParams.w, 1000.0) * 0.01, 0.2) : 1.0;
    float waveR = uRipple.z * 260.0 * uDpr;
    float ringW = (18.0 + uRipple.z * 22.0) * uDpr * rWidth;
    float rEnv = exp(-uRipple.z * 3.8) * smoothstep(0.0, 0.04, uRipple.z) * uRipple.w;
    float diff = rDist - waveR;
    float ring = exp(-(diff * diff) / max(ringW * ringW, 1.0)) * sin(diff / max(ringW * 0.45, 1.0) * 3.14159) * rEnv;
    shift += (fromRipple / max(rDist, 1.0)) * ring * 16.0 * uDpr * uRefraction * uLensing;
    rippleCrest = max(ring, 0.0);
  }

  float eFreezeMask = 0.0;
  float eIceCrackTop = 0.0;
  float eIceCrackDeep = 0.0;
  float eIceBubbles = 0.0;
  float eIceFront = 0.0;
  float eMeltMask = 0.0;
  float eMeniscus = 0.0;
  float eMeniscusLight = 0.0;
  float eCrackLit = 0.0;
  float eCrackDark = 0.0;
  vec2 eCrackSplit = vec2(0.0);
  float ePrismRing = 0.0;
  vec2 ePrismDir = vec2(0.0);
  float eWaveWidth = max(mod(uEffectParams.w, 1000.0) * 0.01, 0.2);
  float eWaveSpread = max(floor(uEffectParams.w / 1000.0) * 0.01, 0.0);
  if (hasClickEffect) {
    int eKind = int(uEffectParams.x + 0.5);
    vec2 eVec = px - uEffect.xy;
    float eDist = length(eVec);
    float eMaxR = max(uEffectParams.z, 60.0 * uDpr);
    float eProg = uEffect.z;
    float eStr = uEffect.w;
    float eGrain = uEffectParams.y;
    if (eKind == 1) {
      // Baikal transparent deep ice: stays clear, layered parallax cracks + trapped micro-bubbles
      vec2 ip = px / max(46.0 * uDpr, 1.0);
      float warp = eNoise(ip * 1.4) * 0.65 + eNoise(ip * 3.8) * 0.35;
      float frontR = eProg * eMaxR * 1.12 + (warp - 0.5) * 42.0 * uDpr * eProg;
      eFreezeMask = (1.0 - smoothstep(frontR - 12.0 * uDpr, frontR + 6.0 * uDpr, eDist)) * smoothstep(0.0, 0.05, eProg) * eStr;
      eIceFront = (1.0 - smoothstep(0.0, 14.0 * uDpr, abs(eDist - frontR))) * smoothstep(0.0, 0.12, eProg) * (1.0 - smoothstep(0.86, 1.0, eProg)) * eStr;

      if (eFreezeMask > 0.001) {
        // 3-layer parallax depth offset aligned with view/light angle
        vec2 depthShift = (uLightDir * 0.6 + (px - uCanvas * 0.5) / max(eMaxR, 1.0) * 0.4) * 0.16;
        float r0Main = iceRidge(ip * 1.05);
        float r0 = max(r0Main, iceRidge(ip * 2.1 + vec2(4.3, 2.1)) * 0.72);
        float r1 = iceRidge(ip * 1.05 + depthShift);
        float r2 = iceRidge(ip * 1.05 + depthShift * 2.2);
        eIceCrackTop = r0 * eFreezeMask;
        eIceCrackDeep = clamp(r1 * 0.8 + r2 * 0.5, 0.0, 1.0) * eFreezeMask;

        // Internal optical refraction: uneven ice slab surface + strong bend across fracture veins
        float nCenter = eNoise(ip * 1.6);
        vec2 iceSurfGrad = vec2(
          eNoise(ip * 1.6 + vec2(0.18, 0.0)) - nCenter,
          eNoise(ip * 1.6 + vec2(0.0, 0.18)) - nCenter
        ) * 2.0;
        vec2 veinGrad = vec2(
          iceRidge(ip * 1.05 + vec2(0.06, 0.0)) - r0Main,
          iceRidge(ip * 1.05 + vec2(0.0, 0.06)) - r0Main
        ) * 2.0;
        shift += (iceSurfGrad * 26.0 + veinGrad * 34.0) * uDpr * eFreezeMask;

        // Clustered suspended air bubbles at 2 depth layers
        float cluster = smoothstep(0.32, 0.78, eNoise(px / max(36.0 * uDpr, 1.0)));
        float bDens = mix(0.18, 0.52, eGrain) * (0.35 + 0.65 * cluster);
        float bNear = iceBubbles(px / max(7.5 * uDpr, 1.0), bDens);
        float bMid = iceBubbles((px + depthShift * 40.0 * uDpr) / max(11.5 * uDpr, 1.0) + vec2(13.7, 5.2), bDens * 0.85);
        eIceBubbles = clamp(bNear * 0.95 + bMid * 0.55, 0.0, 1.0) * eFreezeMask;
      }
    } else if (eKind == 2) {
      // Thermal thaw (melt): warm clear front diffuses outward from click with progressive de-fogging & glistening micro-droplets
      float angM = eDist > 1e-4 ? atan(eVec.y, eVec.x) : 0.0;
      float organic = (eNoise(px / max(26.0 * uDpr, 1.0)) - 0.5) * 26.0
                    + sin(angM * 4.0 + eProg * 3.0) * 6.0
                    + (eNoise(px / max(10.0 * uDpr, 1.0)) - 0.5) * 10.0;
      float meltR = eProg * eMaxR * 1.05 + organic * uDpr * eProg;
      float edgeDelta = eDist - meltR;
      // Wide progressive thaw gradient: inner core is 100% crystal clear, transition band gradually de-fogs
      float thawBand = 46.0 * uDpr * eWaveWidth;
      float progRamp = smoothstep(0.0, 0.08, eProg);
      eMeltMask = (1.0 - smoothstep(-thawBand, 14.0 * uDpr, edgeDelta)) * smoothstep(0.0, 0.05, eProg) * eStr;
      // Glistening condensation droplets right in the thawing transition zone
      float dropZone = (1.0 - smoothstep(0.0, thawBand * 0.9, abs(edgeDelta + thawBand * 0.22))) * progRamp * (1.0 - smoothstep(0.92, 1.0, eProg)) * eStr;
      float droplets = iceBubbles(px / max(9.5 * uDpr, 1.0) + vec2(0.0, -eProg * 1.2), 0.48) * dropZone;
      float rimW = 16.0 * uDpr * eWaveWidth;
      eMeniscus = (exp(-(edgeDelta * edgeDelta) / max(rimW * rimW * 0.4, 1.0)) * smoothstep(0.0, 0.1, eProg) * eStr) + droplets * 0.85;
      vec2 mDir = eVec / max(eDist, 1.0);
      vec2 dropGrad = vec2(
        eNoise(px / max(5.0 * uDpr, 1.0) + vec2(0.5, 0.0)) - eNoise(px / max(5.0 * uDpr, 1.0) - vec2(0.5, 0.0)),
        eNoise(px / max(5.0 * uDpr, 1.0) + vec2(0.0, 0.5)) - eNoise(px / max(5.0 * uDpr, 1.0) - vec2(0.0, 0.5))
      );
      shift += (mDir * sin(clamp(edgeDelta / max(rimW, 1.0), -1.0, 1.0) * 3.14159) * 20.0 * progRamp + dropGrad * droplets * 28.0) * uDpr * eStr;
      eMeniscusLight = max(dot(mDir, uLightDir), 0.0) * eMeniscus + droplets * 0.55;
    } else if (eKind == 3) {
      // Real glass fracture: impact-centered spiderweb shards with physical UV break & chromatic edge split
      float crackR = eProg * eMaxR * 1.05;
      float inCrack = (1.0 - smoothstep(crackR - 14.0 * uDpr, crackR + 4.0 * uDpr, eDist)) * smoothstep(0.0, 0.04, eProg) * eStr;
      if (inCrack > 0.001) {
        float ang = eDist > 1e-4 ? atan(eVec.y, eVec.x) : 0.0;
        float spokes = 7.0 + floor(eGrain * 6.0);
        float spokeRaw = (ang + 3.14159265) / 6.2831853 * spokes;
        float spokeId = floor(spokeRaw);
        float jitter = (eNoise(vec2(eDist / max(36.0 * uDpr, 1.0), spokeId * 1.7)) - 0.5) * 0.32;
        float spokeF = fract(spokeRaw + jitter);
        float spokeDistPx = min(spokeF, 1.0 - spokeF) * (6.2831853 * max(eDist, 12.0 * uDpr) / spokes);

        // Irregular concentric fracture rings near impact
        float ringScale = max(mix(58.0, 32.0, eGrain) * uDpr, 1.0);
        float ringWarp = (eNoise(vec2(spokeId * 2.3, floor(eDist / ringScale) * 3.1)) - 0.5) * 0.45;
        float ringCoord = eDist / ringScale + ringWarp;
        float ringId = floor(ringCoord);
        float ringF = fract(ringCoord);
        float ringDistPx = min(ringF, 1.0 - ringF) * ringScale;
        float ringMask = smoothstep(ringScale * 0.45, ringScale * 0.9, eDist) * (1.0 - smoothstep(eMaxR * 0.65, eMaxR * 0.95, eDist));

        // Combine radial + concentric crack distance in pixels
        float maskedRingDist = mix(999.0, ringDistPx, step(0.15, ringMask));
        float cDist = min(spokeDistPx, maskedRingDist);
        // Razor-thin optical edge (1.8px) instead of thick painted lines
        float thinCrack = (1.0 - smoothstep(0.6 * uDpr, 2.2 * uDpr, cDist)) * inCrack;

        // Per-shard deterministic 3D tilt + radial facet twist so backdrop visibly breaks & refracts across every shard
        vec2 shardSeed = eHash2(vec2(spokeId + 11.0, ringId * 7.0 + 3.0));
        vec2 shardTilt = (shardSeed - 0.5) * 2.0;
        float impactFalloff = 1.0 - smoothstep(0.0, eMaxR * 0.95, eDist) * 0.45;
        vec2 facetTwist = vec2(-eVec.y, eVec.x) * (shardSeed.x - 0.5) * 0.14;
        shift += (shardTilt * 26.0 * uDpr + facetTwist) * inCrack * impactFalloff;

        // Directional light catch on one lip of the fracture, dark internal reflection on the opposite lip
        vec2 crackDir = spokeDistPx < maskedRingDist
          ? vec2(-sin(ang), cos(ang)) * (spokeF < 0.5 ? 1.0 : -1.0)
          : (eVec / max(eDist, 1.0)) * (ringF < 0.5 ? 1.0 : -1.0);
        float lipDot = dot(crackDir, uLightDir);
        eCrackLit = thinCrack * (0.28 + 0.72 * max(lipDot, 0.0));
        eCrackDark = thinCrack * max(-lipDot, 0.18);
        // Chromatic RGB split right along the fractured glass facet!
        eCrackSplit = crackDir * thinCrack * (7.0 + 8.0 * eWaveSpread) * uDpr;
      }
    } else if (eKind == 4) {
      // Tunable chromatic shockwave ring (effect-width, effect-spread & effect-tint)
      float pWaveR = eProg * eMaxR * 0.68;
      float pRingW = (24.0 + eProg * 28.0) * uDpr * eWaveWidth;
      float pEnv = exp(-eProg * 1.35) * smoothstep(0.0, 0.04, eProg) * (1.0 - smoothstep(0.82, 1.0, eProg)) * eStr;
      float pDiff = eDist - pWaveR;
      ePrismRing = exp(-(pDiff * pDiff) / max(pRingW * pRingW, 1.0)) * pEnv;
      ePrismDir = eVec / max(eDist, 1.0);
      shift += ePrismDir * sin(pDiff / max(pRingW * 0.45, 1.0) * 3.14159) * ePrismRing * 28.0 * uDpr * uLensing;
    } else if (eKind == 5) {
      // Car-heater defrost: organic multi-octave fog dissolves across random pockets simultaneously
      vec2 dp = px / max(48.0 * uDpr, 1.0);
      float fbm = eNoise(dp) * 0.52
                + eNoise(dp * 2.15 + vec2(4.7, 1.9)) * 0.28
                + eNoise(dp * 4.6 + vec2(9.2, 6.1)) * 0.14
                + eNoise(dp * 9.5 + vec2(2.3, 8.4)) * 0.06;
      // Subtle bias so pockets start slightly earlier near bottom/click without looking like a circle
      float clickBias = (1.0 - clamp(eDist / max(eMaxR, 1.0), 0.0, 1.0)) * 0.14;
      float threshold = mix(-0.18, 1.18, eProg);
      float clearVal = threshold - (fbm - clickBias);
      float softness = 0.24 * eWaveWidth;
      eMeltMask = smoothstep(-softness, softness, clearVal) * smoothstep(0.0, 0.03, eProg) * eStr;
      // Soft wet condensation band right on the dissolving fog rims
      float rimMask = (1.0 - smoothstep(0.0, softness, abs(clearVal))) * smoothstep(0.0, 0.08, eProg) * (1.0 - smoothstep(0.88, 1.0, eProg)) * eStr;
      float drops = iceBubbles(px / max(10.0 * uDpr, 1.0), 0.36) * rimMask;
      eMeniscus = rimMask * 0.35 + drops * 0.65;
      eMeniscusLight = drops * 0.5 + rimMask * 0.15;
      vec2 dGrad = vec2(
        eNoise(dp * 2.15 + vec2(4.78, 1.9)) - eNoise(dp * 2.15 + vec2(4.62, 1.9)),
        eNoise(dp * 2.15 + vec2(4.7, 1.98)) - eNoise(dp * 2.15 + vec2(4.7, 1.82))
      );
      shift += dGrad * rimMask * 18.0 * uDpr * eStr;
    }
  }
  if (uDiagnostic == 1) { outColor = vec4((n * 0.5 + 0.5) * mask, mask); return; }
  if (uDiagnostic == 2) { outColor = vec4(vec3(shift / max(uThickness * uDpr, 1.0) * 0.5 + 0.5, 0.5) * mask, mask); return; }
  if (uDiagnostic == 3) {
    float edgeRing = smoothstep(-2.0 * uDpr, 0.0, d);
    outColor = vec4(vec3(s, clamp(f.y / max(band, 1.0), 0.0, 1.0), edgeRing) * mask, mask);
    return;
  }

  vec2 at = px + shift;
  float squeeze = (uFrost <= 0.0 ? 0.0 : max(log2(max(texels, 1.0)), 0.35 * bevelCurve)) + uQualityPulse * 0.55;
  float grazing = 1.0 - n.z;
  // Gently preserve optical bend legibility on clear bevels while attenuating on frosted glass to prevent double-ring edge artifacts
  float frostClarityAtten = 1.0 - smoothstep(0.15, 0.72, uFrost) * 0.88;
  float clarity = smoothstep(0.25, 0.92, max(grazing, s)) * 0.32 * frostClarityAtten * smoothstep(0.0, 2.0 * uDpr * uDpr, dot(refractionShift, refractionShift));
  vec3 col;
  if (ePrismRing > 0.002) {
    vec2 pSplit = ePrismDir * ePrismRing * (26.0 * eWaveSpread) * uDpr;
    col = spectralSample(at - pSplit, at + pSplit, squeeze, clarity);
  } else if (dot(eCrackSplit, eCrackSplit) > 0.01) {
    col = spectralSample(at - eCrackSplit, at + eCrackSplit, squeeze, clarity);
  } else if (uDispersion <= 0.0 || uIor <= 1.00001) {
    col = pick(at, squeeze, clarity);
  } else if (uPhysicalDispersion) {
    float redIor = max(1.0, uIor + uDispersion * 0.014 * (1.0 / (0.610 * 0.610) - 1.0 / (0.550 * 0.550)));
    float blueIor = uIor + uDispersion * 0.014 * (1.0 / (0.460 * 0.460) - 1.0 / (0.550 * 0.550));
    vec3 redRay = refract(vec3(0,0,-1), n, 1.0 / redIor);
    vec3 blueRay = refract(vec3(0,0,-1), n, 1.0 / blueIor);
    vec2 factor = vec2(opticalPath * uRefraction * uLensing);
    vec2 redBevel = -g * bevelCurve * band * 0.50 * clamp((redIor - 1.0) * 2.0, 0.0, 1.6) * uRefraction * uLensing;
    vec2 blueBevel = -g * bevelCurve * band * 0.50 * clamp((blueIor - 1.0) * 2.0, 0.0, 1.6) * uRefraction * uLensing;
    vec2 redShift = redRay.xy / max(-redRay.z, 0.25) * factor + redBevel + radialMag;
    vec2 blueShift = blueRay.xy / max(-blueRay.z, 0.25) * factor + blueBevel + radialMag;
    col = spectralSample(at + redShift - refractionShift, at + blueShift - refractionShift, squeeze, clarity);
  } else {
    vec2 split = refractionShift * uDispersion * mix(0.10, 0.30, max(grazing, s));
    col = spectralSample(at - split, at + split, squeeze, clarity);
  }

  if (eMeltMask > 0.001) {
    // Progressive thermal thaw: blends through intermediate mip-blur to crystal clear (0.0) instead of a flat step
    float thawLod = (1.0 - eMeltMask) * (1.0 - eMeltMask) * 3.2;
    vec3 clearCol = textureLod(uBackdrop, toUv(at), thawLod).rgb;
    col = mix(col, clearCol, smoothstep(0.0, 0.72, eMeltMask));
  }

  vec4 shapeMat = blendShapeMaterial(px);
  // Chroma-safe vibrancy boost (rolls off on already-saturated hues to prevent clipping)
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float chroma = max(max(col.r, col.g), col.b) - min(min(col.r, col.g), col.b);
  float satBoost = mix(1.0, 1.22, 1.0 - 0.38 * smoothstep(0.12, 0.72, chroma));
  col = mix(vec3(luma), col, satBoost);
  col = mix(shapeMat.rgb, col, uTransparency);
  col = col * (1.0 + uLift) + uLift * 0.08;
  col += halo * uBloom * 0.12 * s;

  float facing = dot(n.xy, uLightDir);
  vec2 centered = (px - uCanvas * 0.5) / (uCanvas * 0.5);
  float lit = max((facing + uLightSoftness) / (1.0 + uLightSoftness), 0.0);
  col *= mix(vec3(1.0), uLightColor, uLight * 0.10);
  float aimed = 1.0 - uLightDiffusion * 0.6;
  col = screenBlend(col, uLight * uLightColor * ((lit * 0.06 + dot(centered, uLightDir) * 0.008) * aimed + uLightDiffusion * 0.03));

  float toward = dot(g, uLightDir);
  // uLightDir is unit 2D: normalize(normalize(vec3(uLightDir, 1)) + vec3(0,0,1)) = vec3(uLightDir * sin(pi/8), cos(pi/8))
  vec3 halfVector = vec3(uLightDir * 0.38268343, 0.92387953);
  float highlight = pow(max(dot(n, halfVector), 0.0), mix(48.0, 12.0, uLightSoftness));
  float fresnelRim = pow(clamp(1.0 - n.z, 0.0, 1.0), 4.0);
  // Symmetric directional specular along light axis (|dot(g, uLightDir)|^3) for crisp studio rim
  float axisSpec = pow(abs(toward), 3.0);
  float dualRim = pow(max(toward, 0.0), 2.2) + pow(max(-toward, 0.0), 2.8) * 0.55;
  if (uDiagnostic == 4) {
    outColor = vec4(clamp(vec3(fresnelRim * 1.4, axisSpec, dualRim * 0.65), 0.0, 1.0) * mask, mask);
    return;
  }

  // Whisper-soft 18px shoulder shade (1.9%) for subtle physical depth without muddy rings
  float shoulderShade = (1.0 - smoothstep(0.0, 18.0 * uDpr, f.y)) * 0.019 * (1.0 - axisSpec) * uLight * uLensing;
  col *= 1.0 - shoulderShade;

  // 6px screen-blended inner sheen + smooth anti-aliased 2.2px bevel specular
  float sheenBand = 1.0 - smoothstep(0.0, 6.0 * uDpr, f.y);
  float bevelBand = 1.0 - smoothstep(0.25 * uDpr, 2.2 * uDpr, f.y);
  float topSheen = (1.0 - smoothstep(-0.95, 0.25, centered.y)) * 0.04 * uLight * uLensing;
  vec3 specLight = uLightColor * (
    topSheen +
    sheenBand * (0.04 + 0.11 * dualRim) * uLight * edgeLight +
    bevelBand * axisSpec * (0.24 * uGlint + 0.18 * uRim) * (0.4 + 0.6 * uLight) * edgeLight +
    edgeLight * uGlint * uLight * (highlight * 0.72 + fresnelRim * dualRim * 0.55) * (1.0 - uLightDiffusion * 0.5)
  );
  col = screenBlend(col, specLight);

  // Ambient rim color spill & environment-aware edge-catching light from nearby bright/colored surroundings
  vec3 envCatch = vec3(0.0);
  if (envNearEdge) {
    vec3 nearOut = textureLod(uBackdrop, toUv(px + g * (12.0 * uDpr)), haloLod * 0.42).rgb;
    vec3 farOut = textureLod(uBackdrop, toUv(px + g * (30.0 * uDpr)), haloLod * 0.85).rgb;
    vec3 envRaw = max(nearOut, farOut * 0.92);
    envRaw = mix(envRaw, max(envRaw, halo), 0.35);
    float envLuma = dot(envRaw, vec3(0.2126, 0.7152, 0.0722));
    envCatch = clamp(mix(vec3(envLuma), envRaw, 1.45), 0.0, 1.0);
    // Soft luminous color bleed inward from bright nearby elements (e.g. colored art/badges behind the edge)
    float scatterBand = 1.0 - smoothstep(0.0, 42.0 * uDpr, f.y);
    col = screenBlend(col, envCatch * scatterBand * 0.28 * uEnvLight * uLensing);
    // Vivid rim & bevel edge-catch tinted by the local environment color
    float rimCatch = (bevelBand * 0.52 + sheenBand * 0.30) * uEnvLight * edgeLight;
    col = screenBlend(col, envCatch * rimCatch);
  } else if (uEnvLight <= 0.001 && uLight > 0.0 && s > 0.15) {
    vec3 outside = textureLod(uBackdrop, toUv(px + g * (10.0 * uDpr)), haloLod * 0.5).rgb;
    float spillWeight = smoothstep(0.2, 0.95, s) * 0.12 * uLight * uLensing;
    col = screenBlend(col, outside * spillWeight);
  }

  // Soft warm caustics along inner bevel opposite light source
  float caustic = smoothstep(0.58, 0.96, s) * max(-toward, 0.0) * uLight * (1.0 - uFrost * 0.6) * 0.14 * uLensing;
  col = screenBlend(col, vec3(1.0, 0.95, 0.86) * caustic);

  // Grazing environment reflection (subtle optical sheen by default, full dielectric Fresnel when uReflection > 0)
  float envStrength = max(uReflection, 0.18 * uLight * uLensing);
  if (envStrength > 0.0 && uIor > 1.00001) {
    vec3 reflectedRay = reflect(vec3(0.0, 0.0, -1.0), n);
    vec2 environmentPoint = px + reflectedRay.xy * (band + uThickness * uDpr);
    vec3 around = textureLod(uBackdrop, toUv(environmentPoint), haloLod * uFrost * 0.65).rgb;
    float shine = 0.85 + uLight * (0.2 + 0.55 * max(toward, 0.0));
    vec3 mirrored = clamp(around * mix(vec3(1.0), uLightColor, 0.45) * shine, 0.0, 1.0);
    float cosI = max(n.z, 0.00001);
    float cosT = sqrt(max(0.0, 1.0 - (1.0 - cosI * cosI) / (uIor * uIor)));
    float parallel = (uIor * cosI - cosT) / max(uIor * cosI + cosT, 0.00001);
    float perpendicular = (cosI - uIor * cosT) / max(cosI + uIor * cosT, 0.00001);
    float fresnel = (parallel * parallel + perpendicular * perpendicular) * 0.5;
    col = mix(col, mirrored, clamp(envStrength * fresnel, 0.0, 0.85));
  }

  // Luma-adaptive anti-aliased outer hairline (directional specular rim + optional environment color catch)
  float stroke = max(uStrokeThickness * uDpr, 0.001);
  float line = smoothstep(-1.15 * stroke, -0.15 * stroke, d) * step(0.001, uStrokeThickness);
  float adaptiveHairline = min((uRim * 0.42) / max(luma, 0.45), 0.72);
  vec3 hairlineColor = uEnvLight > 0.001 ? mix(uLightColor, max(envCatch, uLightColor * 0.25), clamp(uEnvLight * 0.85, 0.0, 0.85)) : uLightColor;
  float hairlineBoost = uEnvLight > 0.001 ? (0.18 + 0.82 * dualRim) : (0.06 + 0.94 * dualRim);
  col = screenBlend(col, edgeLight * hairlineColor * line * adaptiveHairline * hairlineBoost);
  if (uEnvLight > 0.001) {
    col = screenBlend(col, edgeLight * envCatch * line * 0.58 * uEnvLight);
  }

  // Luminance-preserving internal press/touch glow (illuminates glass from within instead of washing out colors)
  float glowLift = clamp(touch * 0.65 + shapeMat.a * 0.35, 0.0, 1.2);
  if (glowLift > 0.001) {
    vec3 lifted = pow(max(col, vec3(0.002)), vec3(1.0 / (1.0 + glowLift * 0.85)));
    col = mix(col, lifted, 0.82) + glowLift * 0.07 * mix(halo, uLightColor, 0.65);
  }
  if (rippleCrest > 0.001) {
    vec3 ripCol = uEffectTint.a > 0.01 ? uEffectTint.rgb : uLightColor;
    col = screenBlend(col, ripCol * rippleCrest * 0.22 * (0.4 + 0.6 * uLight));
  }
  if (eFreezeMask > 0.001) {
    // Transparent deep Baikal ice: cool optical absorption (keeps backdrop crystal clear!) + turquoise parallax ribbons + trapped air bubbles
    vec3 iceColor = uEffectTint.a > 0.01 ? uEffectTint.rgb : vec3(0.36, 0.80, 0.96);
    col *= mix(vec3(1.0), vec3(0.84, 0.96, 1.06), eFreezeMask * 0.65);
    col = screenBlend(col, iceColor * eIceCrackDeep * 0.48);
    col = screenBlend(col, mix(iceColor, vec3(0.92, 0.98, 1.0), 0.65) * eIceCrackTop * 0.68);
    col = screenBlend(col, mix(iceColor, vec3(1.0), 0.72) * eIceBubbles * 0.58);
    col = screenBlend(col, iceColor * eIceFront * 0.35);
  }
  if (eMeniscus > 0.001) {
    col = screenBlend(col, uLightColor * (eMeniscus * 0.14 + eMeniscusLight * 0.32));
  }
  if (eCrackLit > 0.001 || eCrackDark > 0.001) {
    col *= 1.0 - eCrackDark * 0.48;
    col = screenBlend(col, uLightColor * eCrackLit * 0.72);
  }
  if (ePrismRing > 0.002) {
    float pHue = clamp(length(px - uEffect.xy) / max(uEffectParams.z, 60.0 * uDpr) * 2.2 - uEffect.z * 1.5, 0.0, 2.0);
    vec3 spectrum = 0.5 + 0.5 * cos(6.28318 * (pHue + vec3(0.0, 0.33, 0.67)));
    vec3 waveCol = uEffectTint.a > 0.01 ? mix(spectrum, uEffectTint.rgb, uEffectTint.a) : spectrum;
    col = screenBlend(col, mix(uLightColor, waveCol, 0.88) * ePrismRing * (0.48 + 0.25 * eWaveSpread));
  }

  if (uQualityPulse > 0.001) {
    float focusSweep = uQualityPulse * (0.045 + 0.075 * bevelBand);
    col = screenBlend(col, uLightColor * focusSweep * (0.5 + 0.5 * uLight));
  }
  vec3 inside = clamp(col, 0.0, 1.0) * mask;
  float rest = (1.0 - mask) * spill;
  float edgeFade = 1.0 - smoothstep(uPad * 0.25, uPad, d);
  float shadowAlpha = (exp(-max(d, 0.0) / max(4.0 * uDpr, 1.0)) * 0.45 + exp(-max(d, 0.0) / max(14.0 * uDpr, 1.0)) * 0.35) * uShadow * edgeFade * (1.0 - mask);
  outColor = vec4(inside + spillColor * rest, clamp(mask + rest + shadowAlpha, 0.0, 1.0)) * uVisibility;
}`;

const weights = Array.from({ length: 9 }, (_, i) => Math.exp(-i * i / 18));
const weightSum = weights[0] + 2 * weights.slice(1).reduce((a, b) => a + b, 0);

export const blurFragment = `#version 300 es
precision highp float;

uniform sampler2D uSource;
uniform vec2 uStep, uInvSize;
uniform float uLod;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy * uInvSize;
  vec3 c0 = textureLod(uSource, uv, uLod).rgb;
  vec3 sum = c0 * c0 * ${(weights[0] / weightSum).toFixed(9)};
  ${[1, 2, 3, 4, 5, 6, 7, 8].map(i => {
    return `{ vec3 a = textureLod(uSource, uv + uStep * ${i.toFixed(1)}, uLod).rgb; vec3 b = textureLod(uSource, uv - uStep * ${i.toFixed(1)}, uLod).rgb; sum += (a * a + b * b) * ${(weights[i] / weightSum).toFixed(9)}; }`;
  }).join("\n  ")}
  outColor = vec4(sqrt(max(sum, vec3(0.0))), 1.0);
}`;
