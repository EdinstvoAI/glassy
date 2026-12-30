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
uniform bool uLowQuality;
uniform int uDiagnostic;
uniform int uCount;
uniform vec2 uCanvas, uUvOrigin, uUvPerPx, uTexSize, uLightDir;
uniform vec3 uTint, uTouch, uLightColor;
uniform vec4 uRipple;
uniform float uStrokeThickness, uShadow;
uniform float uViewY, uPad, uDpr, uPeak, uLensing, uVisibility, uLight, uTransparency, uThickness, uRefraction, uDepth, uDispersion, uFrost, uSplay, uBloom, uGlint, uRim, uLift, uLightSoftness, uLightDiffusion, uReflection, uFlow, uEnvLight;
out vec4 outColor;

float cornerFor(vec2 p, vec4 r) {
  vec2 rs = p.x > 0.0 ? vec2(r.y, r.z) : vec2(r.x, r.w);
  return p.y > 0.0 ? rs.y : rs.x;
}

float roundedBox(vec2 p, vec2 b, vec4 r) {
  float cr = cornerFor(p, r);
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

vec2 shapeDistance(vec2 p, vec2 b, int index) {
  float kind = uForms[index].z;
  if (kind < 0.5) return vec2(roundedBox(p, b, uRadii[index]), 0.0);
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
    vec2 shape = shapeDistance(c, b, i);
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
    float own = shapeDistance(c, b, i).x;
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
  if (uLowQuality || spreadPx < 0.2) {
    vec2 mid = (redAt + blueAt) * 0.5;
    return vec3(pick(redAt, squeeze, clarity).r, pick(mid, squeeze, clarity).g, pick(blueAt, squeeze, clarity).b);
  }
  float lod = uFrost <= 0.0 ? 0.0 : max(squeeze, log2(max(spreadPx / 3.0, 1.0)));
  vec3 energy = vec3(0.0);
  vec3 c0 = pick(mix(redAt, blueAt, 0.000), lod, clarity); energy += c0 * c0 * vec3(0.36, 0.00, 0.00);
  vec3 c1 = pick(mix(redAt, blueAt, 0.167), lod, clarity); energy += c1 * c1 * vec3(0.34, 0.08, 0.00);
  vec3 c2 = pick(mix(redAt, blueAt, 0.333), lod, clarity); energy += c2 * c2 * vec3(0.22, 0.24, 0.00);
  vec3 c3 = pick(mix(redAt, blueAt, 0.500), lod, clarity); energy += c3 * c3 * vec3(0.08, 0.36, 0.08);
  vec3 c4 = pick(mix(redAt, blueAt, 0.667), lod, clarity); energy += c4 * c4 * vec3(0.00, 0.24, 0.22);
  vec3 c5 = pick(mix(redAt, blueAt, 0.833), lod, clarity); energy += c5 * c5 * vec3(0.00, 0.08, 0.34);
  vec3 c6 = pick(mix(redAt, blueAt, 1.000), lod, clarity); energy += c6 * c6 * vec3(0.00, 0.00, 0.36);
  return sqrt(max(energy, vec3(0.0)));
}

vec3 screenBlend(vec3 base, vec3 top) {
  return 1.0 - (1.0 - clamp(base, 0.0, 1.0)) * (1.0 - clamp(top, 0.0, 1.0));
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uCanvas.y - (gl_FragCoord.y - uViewY));
  vec2 f = field(px);
  float d = f.x;
  float mask = 1.0 - smoothstep(-0.75, 0.75, d);
  float edgeLight = smoothstep(0.06, 0.78, uLensing);

  // Fast early-out for all padding pixels strictly outside the glass outline (skips normals, refraction, 7-tap dispersion, reflections)
  if (d > 0.75 && uDiagnostic == 0) {
    float edgeFade = smoothstep(uPad, uPad * 0.25, d);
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
  vec3 halo = textureLod(uBackdrop, toUv(px), haloLod).rgb;

  float spill = exp(-max(d, 0.0) / (uPad * 0.3)) * uBloom * 0.4 * uLight * edgeLight;
  vec3 spillColor = mix(halo, vec3(1.0), 0.6);

  float band = min(mix(max(uDepth * uDpr, 1.0), uPeak, uSplay * uSplay), uPeak);
  float s = 1.0 - clamp(f.y / band, 0.0, 1.0);
  float iorScale = clamp((uIor - 1.0) * 2.0, 0.0, 1.6);
  vec2 radialMag = uCount == 1 ? -(px - uBoxes[0].xy) * 0.02 * (1.0 - s * 0.5) * iorScale * uRefraction * uLensing : vec2(0.0);

  vec2 fromTouch = px - uTouch.xy;
  float reach = 90.0 * uDpr;
  float touch = exp(-dot(fromTouch, fromTouch) / (reach * reach)) * uTouch.z;

  // Fast path for flat interior pixels (f.y >= band): n = (0,0,1), skips 4x field() finite differences, 7-tap dispersion, Fresnel & reflections
  if (s <= 0.0001 && uFlow <= 0.0 && uRipple.w <= 0.001 && uEnvLight <= 0.001 && uDiagnostic == 0) {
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

    float shoulderShade = smoothstep(18.0 * uDpr, 0.0, f.y) * 0.019 * uLight * uLensing;
    col *= 1.0 - shoulderShade;
    float topSheen = smoothstep(0.25, -0.95, centered.y) * 0.04 * uLight * uLensing;
    vec3 lightVector = normalize(vec3(uLightDir, 1.0));
    vec3 halfVector = normalize(lightVector + vec3(0.0, 0.0, 1.0));
    float highlight = pow(max(halfVector.z, 0.0), mix(48.0, 12.0, uLightSoftness));
    col = screenBlend(col, uLightColor * (topSheen + edgeLight * uGlint * uLight * highlight * 0.72 * (1.0 - uLightDiffusion * 0.5)));

    float glowLift = clamp(touch * 0.65 + shapeMat.a * 0.35, 0.0, 1.2);
    if (glowLift > 0.001) {
      vec3 lifted = pow(max(col, vec3(0.002)), vec3(1.0 / (1.0 + glowLift * 0.85)));
      col = mix(col, lifted, 0.82) + glowLift * 0.07 * mix(halo, uLightColor, 0.65);
    }
    outColor = vec4(clamp(col, 0.0, 1.0), 1.0) * uVisibility;
    return;
  }

  float height = sqrt(max(1.0 - s * s, 0.0));
  float e = uDpr;
  vec2 slope = vec2(field(px - vec2(e, 0.0)).y - field(px + vec2(e, 0.0)).y, field(px - vec2(0.0, e)).y - field(px + vec2(0.0, e)).y);
  vec2 gradient = slope / (2.0 * e);
  vec2 g = gradient / sqrt(dot(gradient, gradient) + 0.04);
  float bevelHeight = min(uThickness * uDpr * 0.5, band) * mix(0.55, 1.0, uLensing);
  vec3 n = normalize(vec3(gradient * s / sqrt(max(1.0 - s * s, 0.0025)) * bevelHeight / band, 1.0));

  vec3 ray = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / uIor);
  float opticalPath = uThickness * uDpr - bevelHeight * (1.0 - height) * 0.25;
  // Smooth, non-folding convex bezel curve + subtle optical lens magnification in the body
  float bevelCurve = pow(s, 2.0);
  vec2 bezelPull = -g * bevelCurve * band * 0.50 * iorScale * uRefraction * uLensing;
  vec2 snellShift = ray.xy / max(-ray.z, 0.25) * opticalPath * uRefraction * uLensing;
  vec2 refractionShift = snellShift + bezelPull + radialMag;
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
    float waveR = uRipple.z * 260.0 * uDpr;
    float ringW = (18.0 + uRipple.z * 22.0) * uDpr;
    float rEnv = exp(-uRipple.z * 3.8) * smoothstep(0.0, 0.04, uRipple.z) * uRipple.w;
    float diff = rDist - waveR;
    float ring = exp(-(diff * diff) / max(ringW * ringW, 1.0)) * sin(diff / max(ringW * 0.45, 1.0) * 3.14159) * rEnv;
    shift += (fromRipple / max(rDist, 1.0)) * ring * 14.0 * uDpr * uRefraction * uLensing;
    rippleCrest = max(ring, 0.0);
  }
  if (uDiagnostic == 1) { outColor = vec4((n * 0.5 + 0.5) * mask, mask); return; }
  if (uDiagnostic == 2) { outColor = vec4(vec3(shift / max(uThickness * uDpr, 1.0) * 0.5 + 0.5, 0.5) * mask, mask); return; }
  if (uDiagnostic == 3) {
    float edgeRing = smoothstep(-2.0 * uDpr, 0.0, d);
    outColor = vec4(vec3(s, clamp(f.y / max(band, 1.0), 0.0, 1.0), edgeRing) * mask, mask);
    return;
  }

  vec2 at = px + shift;
  float squeeze = uFrost <= 0.0 ? 0.0 : max(log2(max(texels, 1.0)), 0.35 * bevelCurve);
  float grazing = 1.0 - n.z;
  // Gently preserve optical bend legibility on the curved bevel without a harsh sharp-to-blur seam
  float clarity = smoothstep(0.25, 0.92, max(grazing, s)) * 0.32 * smoothstep(0.0, 2.0 * uDpr * uDpr, dot(refractionShift, refractionShift));
  vec3 col;
  if (uDispersion <= 0.0 || uIor <= 1.00001) {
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
  vec3 lightVector = normalize(vec3(uLightDir, 1.0));
  vec3 halfVector = normalize(lightVector + vec3(0.0, 0.0, 1.0));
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
  float shoulderShade = smoothstep(18.0 * uDpr, 0.0, f.y) * 0.019 * (1.0 - axisSpec) * uLight * uLensing;
  col *= 1.0 - shoulderShade;

  // 6px screen-blended inner sheen + smooth anti-aliased 2.2px bevel specular
  float sheenBand = smoothstep(6.0 * uDpr, 0.0, f.y);
  float bevelBand = smoothstep(2.2 * uDpr, 0.25 * uDpr, f.y);
  float topSheen = smoothstep(0.25, -0.95, centered.y) * 0.04 * uLight * uLensing;
  vec3 specLight = uLightColor * (
    topSheen +
    sheenBand * (0.04 + 0.11 * dualRim) * uLight * edgeLight +
    bevelBand * axisSpec * (0.24 * uGlint + 0.18 * uRim) * (0.4 + 0.6 * uLight) * edgeLight +
    edgeLight * uGlint * uLight * (highlight * 0.72 + fresnelRim * dualRim * 0.55) * (1.0 - uLightDiffusion * 0.5)
  );
  col = screenBlend(col, specLight);

  // Ambient rim color spill & environment-aware edge-catching light from nearby bright/colored surroundings
  vec3 envCatch = vec3(0.0);
  if (uEnvLight > 0.001) {
    vec3 nearOut = textureLod(uBackdrop, toUv(px + g * (12.0 * uDpr)), haloLod * 0.42).rgb;
    vec3 farOut = textureLod(uBackdrop, toUv(px + g * (30.0 * uDpr)), haloLod * 0.85).rgb;
    vec3 envRaw = max(nearOut, farOut * 0.92);
    envRaw = mix(envRaw, max(envRaw, halo), 0.35);
    float envLuma = dot(envRaw, vec3(0.2126, 0.7152, 0.0722));
    envCatch = clamp(mix(vec3(envLuma), envRaw, 1.45), 0.0, 1.0);
    // Soft luminous color bleed inward from bright nearby elements (e.g. colored art/badges behind the edge)
    float scatterBand = smoothstep(42.0 * uDpr, 0.0, f.y);
    col = screenBlend(col, envCatch * scatterBand * 0.28 * uEnvLight * uLensing);
    // Vivid rim & bevel edge-catch tinted by the local environment color
    float rimCatch = (bevelBand * 0.52 + sheenBand * 0.30) * uEnvLight * edgeLight;
    col = screenBlend(col, envCatch * rimCatch);
  } else if (uLight > 0.0 && s > 0.15) {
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
    col = screenBlend(col, uLightColor * rippleCrest * 0.16 * (0.4 + 0.6 * uLight));
  }

  vec3 inside = clamp(col, 0.0, 1.0) * mask;
  float rest = (1.0 - mask) * spill;
  float edgeFade = smoothstep(uPad, uPad * 0.25, d);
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
