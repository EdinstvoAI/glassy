export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Centers mesh at origin, scales max extent to radius 1, and computes smooth normals if absent. */
export function normalizeMesh(positions: Float32Array, normals: Float32Array | null, indices: Uint32Array): MeshData {
  const vertCount = positions.length / 3;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < vertCount; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-5);
  const scale = 2.1 / extent;

  const pos = new Float32Array(positions.length);
  for (let i = 0; i < vertCount; i++) {
    pos[i * 3] = (positions[i * 3] - cx) * scale;
    pos[i * 3 + 1] = (positions[i * 3 + 1] - cy) * scale;
    pos[i * 3 + 2] = (positions[i * 3 + 2] - cz) * scale;
  }

  let norm: Float32Array;
  if (normals && normals.length === pos.length) {
    norm = new Float32Array(normals);
  } else {
    norm = new Float32Array(pos.length);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const abx = pos[b] - pos[a], aby = pos[b + 1] - pos[a + 1], abz = pos[b + 2] - pos[a + 2];
      const acx = pos[c] - pos[a], acy = pos[c + 1] - pos[a + 1], acz = pos[c + 2] - pos[a + 2];
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      norm[a] += nx; norm[a + 1] += ny; norm[a + 2] += nz;
      norm[b] += nx; norm[b + 1] += ny; norm[b + 2] += nz;
      norm[c] += nx; norm[c + 1] += ny; norm[c + 2] += nz;
    }
    for (let i = 0; i < vertCount; i++) {
      const nx = norm[i * 3], ny = norm[i * 3 + 1], nz = norm[i * 3 + 2];
      const len = Math.hypot(nx, ny, nz) || 1;
      norm[i * 3] = nx / len; norm[i * 3 + 1] = ny / len; norm[i * 3 + 2] = nz / len;
    }
  }
  return { positions: pos, normals: norm, indices };
}

export function createSphere(radius = 1, segments = 48, rings = 32): MeshData {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  for (let y = 0; y <= rings; y++) {
    const v = y / rings;
    const phi = v * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const theta = u * Math.PI * 2;
      const nx = sp * Math.cos(theta), ny = cp, nz = sp * Math.sin(theta);
      pos.push(nx * radius, ny * radius, nz * radius);
      norm.push(nx, ny, nz);
    }
  }
  const stride = segments + 1;
  for (let y = 0; y < rings; y++) {
    for (let x = 0; x < segments; x++) {
      const a = y * stride + x;
      const b = a + stride;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm), indices: new Uint32Array(idx) };
}

export function createRoundedBox(size = 1.6, radius = 0.32, segs = 24): MeshData {
  const half = size * 0.5;
  const r = Math.min(radius, half * 0.95);
  const inner = half - r;
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];

  const faces: [number, number, number, number, number, number, number, number, number][] = [
    [0, 0, 1, 1, 0, 0, 0, 1, 0],
    [0, 0, -1, -1, 0, 0, 0, 1, 0],
    [1, 0, 0, 0, 0, -1, 0, 1, 0],
    [-1, 0, 0, 0, 0, 1, 0, 1, 0],
    [0, 1, 0, 1, 0, 0, 0, 0, -1],
    [0, -1, 0, 1, 0, 0, 0, 0, 1],
  ];

  let base = 0;
  for (const [fx, fy, fz, ux, uy, uz, vx, vy, vz] of faces) {
    for (let j = 0; j <= segs; j++) {
      const tv = (j / segs) * 2 - 1;
      for (let i = 0; i <= segs; i++) {
        const tu = (i / segs) * 2 - 1;
        // Cube point projected onto rounded box surface
        const px = fx * half + ux * tu * half + vx * tv * half;
        const py = fy * half + uy * tu * half + vy * tv * half;
        const pz = fz * half + uz * tu * half + vz * tv * half;
        const cx = Math.max(-inner, Math.min(inner, px));
        const cy = Math.max(-inner, Math.min(inner, py));
        const cz = Math.max(-inner, Math.min(inner, pz));
        let nx = px - cx, ny = py - cy, nz = pz - cz;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        pos.push(cx + nx * r, cy + ny * r, cz + nz * r);
        norm.push(nx, ny, nz);
      }
    }
    const stride = segs + 1;
    for (let j = 0; j < segs; j++) {
      for (let i = 0; i < segs; i++) {
        const a = base + j * stride + i;
        const b = a + stride;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    base += stride * stride;
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm), indices: new Uint32Array(idx) };
}

export function createTorus(major = 0.78, minor = 0.34, radialSegs = 48, tubularSegs = 32): MeshData {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= radialSegs; i++) {
    const u = (i / radialSegs) * Math.PI * 2;
    const cu = Math.cos(u), su = Math.sin(u);
    for (let j = 0; j <= tubularSegs; j++) {
      const v = (j / tubularSegs) * Math.PI * 2;
      const cv = Math.cos(v), sv = Math.sin(v);
      const x = (major + minor * cv) * cu;
      const y = minor * sv;
      const z = (major + minor * cv) * su;
      pos.push(x, y, z);
      norm.push(cv * cu, sv, cv * su);
    }
  }
  const stride = tubularSegs + 1;
  for (let i = 0; i < radialSegs; i++) {
    for (let j = 0; j < tubularSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm), indices: new Uint32Array(idx) };
}

/** Zero-dependency Wavefront .obj parser (triangles & n-gon fan triangulation). */
export function parseOBJ(text: string): MeshData {
  const verts: number[] = [];
  const norms: number[] = [];
  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outIdx: number[] = [];
  const cache = new Map<string, number>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === "v" && parts.length >= 4) {
      verts.push(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3]));
    } else if (parts[0] === "vn" && parts.length >= 4) {
      norms.push(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3]));
    } else if (parts[0] === "f" && parts.length >= 4) {
      const face: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const key = parts[i];
        let idx = cache.get(key);
        if (idx === undefined) {
          const [viStr, , niStr] = key.split("/");
          let vi = parseInt(viStr, 10);
          vi = vi < 0 ? verts.length / 3 + vi : vi - 1;
          outPos.push(verts[vi * 3] ?? 0, verts[vi * 3 + 1] ?? 0, verts[vi * 3 + 2] ?? 0);
          if (niStr && norms.length) {
            let ni = parseInt(niStr, 10);
            ni = ni < 0 ? norms.length / 3 + ni : ni - 1;
            outNorm.push(norms[ni * 3] ?? 0, norms[ni * 3 + 1] ?? 1, norms[ni * 3 + 2] ?? 0);
          }
          idx = outPos.length / 3 - 1;
          cache.set(key, idx);
        }
        face.push(idx);
      }
      for (let i = 1; i + 1 < face.length; i++) {
        outIdx.push(face[0], face[i], face[i + 1]);
      }
    }
  }
  if (!outPos.length || !outIdx.length) throw new Error("OBJ file contains no valid mesh geometry.");
  const hasNorms = outNorm.length === outPos.length;
  return normalizeMesh(new Float32Array(outPos), hasNorms ? new Float32Array(outNorm) : null, new Uint32Array(outIdx));
}

/** Zero-dependency glTF 2.0 binary (.glb) mesh parser. */
export function parseGLB(buffer: ArrayBuffer): MeshData {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error("Invalid GLB header (expected glTF binary).");
  }
  let offset = 12;
  let json: any = null;
  let bin: ArrayBuffer | null = null;
  while (offset + 8 <= buffer.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, chunkLen)));
    } else if (chunkType === 0x004e4942) {
      bin = buffer.slice(start, start + chunkLen);
    }
    offset = start + chunkLen;
  }
  if (!json || !bin || !Array.isArray(json.meshes) || !json.meshes.length) {
    throw new Error("GLB file contains no meshes.");
  }

  const readAccessor = (accessorIndex: number) => {
    const acc = json.accessors[accessorIndex];
    const bv = json.bufferViews[acc.bufferView];
    const compSizes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    const typeCounts: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
    const compCount = typeCounts[acc.type] ?? 1;
    const compSize = compSizes[acc.componentType] ?? 4;
    const stride = bv.byteStride || compCount * compSize;
    const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const dv = new DataView(bin!, baseOffset);
    const out = new Float32Array(acc.count * compCount);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < compCount; c++) {
        const at = i * stride + c * compSize;
        let val = 0;
        if (acc.componentType === 5126) val = dv.getFloat32(at, true);
        else if (acc.componentType === 5123) val = dv.getUint16(at, true);
        else if (acc.componentType === 5125) val = dv.getUint32(at, true);
        else if (acc.componentType === 5121) val = dv.getUint8(at);
        else if (acc.componentType === 5122) val = dv.getInt16(at, true);
        out[i * compCount + c] = val;
      }
    }
    return out;
  };

  const allPos: number[] = [];
  const allNorm: number[] = [];
  const allIdx: number[] = [];
  let hasAllNorms = true;

  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.POSITION === undefined) continue;
      const baseVertex = allPos.length / 3;
      const pos = readAccessor(prim.attributes.POSITION);
      for (let i = 0; i < pos.length; i++) allPos.push(pos[i]);

      if (prim.attributes.NORMAL !== undefined) {
        const norm = readAccessor(prim.attributes.NORMAL);
        for (let i = 0; i < norm.length; i++) allNorm.push(norm[i]);
      } else {
        hasAllNorms = false;
      }

      if (prim.indices !== undefined) {
        const idx = readAccessor(prim.indices);
        for (let i = 0; i < idx.length; i++) allIdx.push(baseVertex + idx[i]);
      } else {
        const count = pos.length / 3;
        for (let i = 0; i < count; i++) allIdx.push(baseVertex + i);
      }
    }
  }

  if (!allPos.length || !allIdx.length) throw new Error("GLB meshes contain no triangles.");
  return normalizeMesh(
    new Float32Array(allPos),
    hasAllNorms && allNorm.length === allPos.length ? new Float32Array(allNorm) : null,
    new Uint32Array(allIdx),
  );
}
