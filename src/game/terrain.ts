import * as THREE from 'three';
import { Noise, clamp, lerp, smooth } from './noise';
import type { TrackDef } from './tracks';
import { SURF } from './tracks';
import type { Road, RoadQ } from './road';
import type { Relief } from './relief';
import { STYLES } from './style';

export interface Water { kind: 'stream' | 'lake' | 'ocean'; x: number; z: number; y: number; sx: number; sz: number; rot: number; r?: number }
export interface Ground { y: number; surf: number; onRoad: boolean; bridge: boolean; ni: number }

const N = 513, SIZE = 1280, HALF = SIZE / 2, CELL = SIZE / (N - 1), R = 90;
const GN = 65, GCELL = 32, GORG = -1024;

export class Terrain {
  readonly N = N; readonly size = SIZE; readonly half = HALF; readonly cell = CELL;
  h = new Float32Array(N * N); dist = new Float32Array(N * N).fill(1e9); ridx = new Int32Array(N * N); lat = new Float32Array(N * N);
  ao = new Float32Array(N * N).fill(1); splat = new Float32Array(N * N * 4); bk = new Float32Array(N * N);
  bankN: Noise;
  waters: Water[] = []; lakes: { x: number; z: number; r: number; level: number }[] = [];
  seaLevel: number | null = null;
  coastBins = new Float32Array(121); guideG = new Float32Array(GN * GN);
  noise: Noise; noise2: Noise; tiltAmp: number;
  q: RoadQ = { i: 0, t: 0, d: 0, s: 0, y: 0, w: 0 };
  meanY = 0; bridgeCenters: { i: number; len: number }[] = [];

  constructor(public def: TrackDef, public road: Road, public rel: Relief) {
    this.noise = new Noise(def.seed + 5); this.noise2 = new Noise(def.seed + 17); this.bankN = new Noise(def.seed + 321);
    this.tiltAmp = Math.min(30, Math.max(12, def.relief.amp * 0.55));
    const S = road.samples;
    this.meanY = S.reduce((a, p) => a + p.y, 0) / S.length;
    this.buildGuide(); this.buildLakes(); this.buildCoast();
    this.stamp(); this.buildHeights(); this.buildSplat(); this.buildWaters();
  }

  // ── guia de elevação (IDW) a partir do eixo da pista ──
  buildGuide() {
    const S = this.road.samples; const pts: Sample3[] = [];
    for (let i = 0; i < S.length; i += 5) pts.push({ x: S[i].x, z: S[i].z, y: S[i].baseY });
    for (let a = 0; a < GN; a++) for (let b = 0; b < GN; b++) {
      const x = GORG + b * GCELL, z = GORG + a * GCELL; let sw = 0, sy = 0;
      for (const p of pts) { const d2 = (p.x - x) ** 2 + (p.z - z) ** 2; const w = 1 / Math.pow(d2 + 1225, 1.3); sw += w; sy += w * p.y; }
      this.guideG[a * GN + b] = sy / sw;
    }
  }
  guide(x: number, z: number) {
    const fx = clamp((x - GORG) / GCELL, 0, GN - 1.001), fz = clamp((z - GORG) / GCELL, 0, GN - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, g = this.guideG;
    return lerp(lerp(g[iz * GN + ix], g[iz * GN + ix + 1], tx), lerp(g[(iz + 1) * GN + ix], g[(iz + 1) * GN + ix + 1], tx), tz);
  }
  buildLakes() {
    const S = this.road.samples;
    this.def.lakes.forEach((l) => {
      const i = Math.floor(clamp(l.at, 0, 1) * (S.length - 1)); const p = S[i];
      const off = l.off * l.side;
      this.lakes.push({ x: p.x + p.rx * off, z: p.z + p.rz * off, r: l.r, level: p.y - 1.6 });
    });
  }
  buildCoast() {
    if (this.def.relief.kind !== 'coast') return;
    this.seaLevel = 0;
    const S = this.road.samples, b = this.coastBins; b.fill(-1e9);
    for (const p of S) {
      const k = Math.round((p.z + 1200) / 20);
      for (let o = -2; o <= 2; o++) { const kk = k + o; if (kk >= 0 && kk < 121) b[kk] = Math.max(b[kk], p.x); }
    }
    let last = 0; for (let i = 0; i < 121; i++) if (b[i] > -1e8) { last = b[i]; break; }
    for (let i = 0; i < 121; i++) { if (b[i] < -1e8) b[i] = last; else last = b[i]; }
    for (let it = 0; it < 6; it++) for (let i = 1; i < 120; i++) b[i] = (b[i - 1] + b[i] * 2 + b[i + 1]) / 4;
  }
  coastLine(z: number) {
    const f = clamp((z + 1200) / 20, 0, 119.99), i = Math.floor(f);
    const base = lerp(this.coastBins[i], this.coastBins[i + 1], f - i);
    return base + 22 + 38 * (0.5 + 0.5 * this.noise.n2(z * 0.011, 3.3));
  }
  applyCoast(x: number, z: number, h: number) {
    if (this.seaLevel === null) return h;
    const u = x - this.coastLine(z);
    const w = lerp(70, 7, smooth(2, 30, h));
    const t = smooth(-w * 0.4, w * 0.6, u);
    const floor = -7 - Math.max(0, u) * 0.12 - 3 * Math.max(0, this.noise.n2(x * 0.02, z * 0.02));
    return lerp(h, Math.min(h, floor), t);
  }
  applyLakes(x: number, z: number, h: number) {
    for (const l of this.lakes) {
      const dl = Math.hypot(x - l.x, z - l.z); if (dl > l.r * 2.9) continue;
      const lh = l.level - 3.2 + 3.45 * smooth(l.r * 0.5, l.r * 1.0, dl) + 5 * smooth(l.r, l.r * 1.9, dl);
      h = lerp(lh, h, smooth(l.r * 1.5, l.r * 2.8, dl));
    }
    return h;
  }

  // ── rasteriza distância à pista ──
  stamp() {
    const S = this.road.samples;
    for (let i = 0; i < S.length; i++) {
      const p = S[i];
      const x0 = Math.max(0, Math.floor((p.x - R + HALF) / CELL)), x1 = Math.min(N - 1, Math.ceil((p.x + R + HALF) / CELL));
      const z0 = Math.max(0, Math.floor((p.z - R + HALF) / CELL)), z1 = Math.min(N - 1, Math.ceil((p.z + R + HALF) / CELL));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        const x = -HALF + ix * CELL, z = -HALF + iz * CELL, dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue; const k = iz * N + ix; const d = Math.sqrt(d2);
        if (d < this.dist[k]) { this.dist[k] = d; this.ridx[k] = i; this.lat[k] = dx * p.rx + dz * p.rz; }
      }
    }
  }

  buildHeights() {
    const S = this.road.samples, def = this.def, st = STYLES[def.biome];
    const follow = def.follow > 0;
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const k = iz * N + ix, x = -HALF + ix * CELL, z = -HALF + iz * CELL, d = this.dist[k];
      const near = d < R;
      const wR = follow ? 1 : near ? 0.22 + 0.78 * smooth(6, 90, d) : 1;
      let h = this.guide(x, z) + this.rel.relief(x, z) * wR + this.rel.rim(x, z);
      let p = null as (typeof S)[0] | null, s = 0;
      if (near) {
        p = S[this.ridx[k]]; s = this.lat[k];
        const fall = 1 - smooth(55, 90, d);
        h += p.tilt * this.tiltAmp * smooth(p.w / 2 + 3, p.w / 2 + 40, Math.abs(s)) * Math.sign(s) * fall;
        if (p.pit > 0.01) h -= p.pit * def.pit * (1 - smooth(14, 50, d));
        if (p.tunEnv > 0.01) { const tw = p.w / 2 + def.shoulder + 3.5; h = lerp(h, Math.max(h, p.y + 7.2), p.tunEnv * (1 - smooth(tw + 14, tw + 40, d))); }
      }
      // ── Agente 02: relevo orgânico — ondulações, rugosidade fina e ravinas de erosão (longe da pista) ──
      const farK = smooth(8, 30, d), gK = smooth(14, 45, d);
      h += (this.noise2.fbm(x * 0.022 + 3, z * 0.022 - 7, 3) * st.macro + this.noise.fbm(x * 0.13, z * 0.13, 2) * st.micro + this.noise.n2(x * 0.45, z * 0.45) * st.micro * 0.35) * (0.2 + 0.8 * farK);
      // colinas rolantes (~120 m), pequenos morros e depressões — tudo atenuado perto da pista para não prejudicar o traçado
      { const nearK = 0.25 + 0.75 * smooth(10, 48, d);
        h += this.noise.fbm(x * 0.0085 + 31, z * 0.0085 - 12, 3) * st.macro * 2.7 * nearK;
        h += (this.noise2.ridged(x * 0.013 + 4, z * 0.013 - 9, 3) - 0.42) * st.macro * 2.4 * smooth(14, 55, d);
        // taludes e degraus suaves (terraços irregulares de encosta)
        const tr = this.noise.n2(x * 0.017 - 40, z * 0.017 + 22) * 3.2; h += (tr - Math.floor(tr) - 0.5) * 0.34 * st.macro * smooth(20, 70, d); }
      let gc = 0;
      if (st.gully > 0.05 && gK > 0) {
        // ravinas largas e rasas, concentradas em zonas (máscara de baixa frequência) — wadis/drenagens naturais
        const gn = Math.abs(this.noise2.n2(x * 0.0055 + 11, z * 0.0055 - 5) * 1.1 + 0.3 * this.noise.n2(x * 0.02, z * 0.02));
        const gm = smooth(0.5, 0.68, 0.5 + 0.5 * this.noise.fbm(x * 0.0028 + 50, z * 0.0028 - 20, 2));
        gc = (1 - smooth(0.02, 0.17, gn)) * gm * (0.5 + 0.5 * (0.5 + 0.5 * this.noise.fbm(x * 0.01, z * 0.01, 2))) * gK;
        h -= st.gully * 1.5 * gc;
      }
      let bkv = gc * 0.85;
      h = this.applyLakes(x, z, h);
      h = this.applyCoast(x, z, h);
      if (p) {
        const tun = p.tunnel > 0 || p.tunEnv > 0.5;
        const tw = p.w / 2 + def.shoulder + (tun ? 3.5 : 1.6), bw = tun ? 3 : 8 + 4 * smooth(4, 10, Math.abs(p.y - h));
        const c = smooth(tw, tw + bw, d);
        const target = p.y + p.bank * clamp(s, -tw, tw) - 0.3;
        const cs = p.bridge ? 0 : 1;
        h = lerp(h, lerp(target, h, c), cs);
        // ── barrancos (corte) de um lado, descida (aterro) do outro + berma de terra acumulada ──
        if (!p.bridge && !tun && p.pit < 0.05 && p.tunEnv < 0.05) {
          const bn = this.bankN.fbm(p.s / st.bankLen, 2.7, 2) * 1.6, sd = s >= 0 ? 1 : -1;
          const amp = Math.min(1, Math.abs(bn)), cutSide = bn >= 0 ? 1 : -1, u = Math.abs(s) - tw;
          if (u > 0) {
            const wob = 0.75 + 0.25 * this.noise.n2(p.s * 0.09, sd * 3.1);
            if (sd === cutSide) {
              h += st.bank * amp * wob * smooth(0.3, 4.2, u) * (1 - smooth(7, 16, u));
              bkv = Math.max(bkv, amp * smooth(0.2, 1.8, u) * (1 - smooth(5, 11, u)));
            } else {
              h -= st.ditch * amp * wob * smooth(0.3, 5, u) * (1 - smooth(8, 22, u));
              bkv = Math.max(bkv, 0.55 * amp * smooth(0.2, 2, u) * (1 - smooth(4, 9, u)));
            }
            const berm = 0.2 * (0.5 + 0.5 * this.noise.fbm(p.s * 0.08, sd * 5.5, 2)) * Math.exp(-(((u - 1.2) / 1.0) ** 2));
            h += berm; bkv = Math.max(bkv, berm * 3);
          }
        }
      }
      this.bk[k] = Math.min(1, bkv);
      this.h[k] = h;
    }
    // AO de concavidade
    for (let iz = 2; iz < N - 2; iz++) for (let ix = 2; ix < N - 2; ix++) {
      const k = iz * N + ix, h = this.h;
      const avg = (h[k - 2] + h[k + 2] + h[k - 2 * N] + h[k + 2 * N]) * 0.25;
      this.ao[k] = clamp(1 + (h[k] - avg) * 0.18, 0.5, 1);
    }
  }

  hAt(x: number, z: number) {
    const fx = clamp((x + HALF) / CELL, 0, N - 1.001), fz = clamp((z + HALF) / CELL, 0, N - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, h = this.h;
    const a = h[iz * N + ix], b = h[iz * N + ix + 1], c = h[(iz + 1) * N + ix], d = h[(iz + 1) * N + ix + 1];
    return tx + tz < 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }
  distAt(x: number, z: number) {
    const ix = Math.round((x + HALF) / CELL), iz = Math.round((z + HALF) / CELL);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return 1e9;
    return this.dist[iz * N + ix];
  }
  slopeAt(x: number, z: number) {
    const e = 1.5;
    return Math.hypot(this.hAt(x + e, z) - this.hAt(x - e, z), this.hAt(x, z + e) - this.hAt(x, z - e)) / (2 * e);
  }
  layerAt(x: number, z: number) {
    const ix = clamp(Math.round((x + HALF) / CELL), 0, N - 1), iz = clamp(Math.round((z + HALF) / CELL), 0, N - 1);
    const k = (iz * N + ix) * 4; let b = 0, bv = -1;
    for (let q = 0; q < 4; q++) if (this.splat[k + q] > bv) { bv = this.splat[k + q]; b = q; }
    return b;
  }
  ground(x: number, z: number, out: Ground): Ground {
    const road = this.road, def = this.def, q = this.q;
    out.onRoad = false; out.bridge = false; out.ni = 0;
    if (road.query(x, z, q)) {
      const p = road.samples[q.i];
      const H = q.w / 2 + def.shoulder;
      if (Math.abs(q.s) <= H) {
        out.y = q.y; out.onRoad = true; out.ni = q.i;
        if (p.bridge) { out.bridge = true; out.surf = SURF.WOOD; return out; }
        const sf = p.surf; const e = Math.abs(q.s) > q.w / 2 ? 1 : 0;
        let t = def.road.types[0], bw = sf[0];
        if (sf[1] > bw) { bw = sf[1]; t = def.road.types[1]; }
        if (sf[2] > bw) { t = def.road.types[3]; }
        out.surf = e ? def.road.types[2] : t;
        return out;
      }
    }
    let y = this.hAt(x, z);
    let surf = def.ground.types[this.layerAt(x, z)];
    for (const l of this.lakes) if (Math.hypot(x - l.x, z - l.z) < l.r * 1.02 && y < l.level + 0.05) { y = l.level; surf = SURF.ICE; }
    out.y = y; out.surf = surf; return out;
  }

  // ── splat por vértice ──
  buildSplat() {
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const k = iz * N + ix, x = -HALF + ix * CELL, z = -HALF + iz * CELL;
      const sl = this.slopeAtGrid(ix, iz);
      this.splatAt(x, z, this.h[k], sl, this.splat, k * 4, this.bk[k]);
    }
  }
  slopeAtGrid(ix: number, iz: number) {
    const h = this.h, a = Math.max(ix - 1, 0), b = Math.min(ix + 1, N - 1), c = Math.max(iz - 1, 0), d = Math.min(iz + 1, N - 1);
    return Math.hypot(h[iz * N + b] - h[iz * N + a], h[d * N + ix] - h[c * N + ix]) / (CELL * (b - a || 1)) * 1.0;
  }
  splatAt(x: number, z: number, h: number, sl: number, out: Float32Array, o: number, bk = 0) {
    const g = this.def.ground;
    const wr = clamp(smooth(g.rockS[0], g.rockS[1], sl + 0.05 * this.noise2.n2(x * 0.08, z * 0.08)));
    const n1 = 0.5 + 0.5 * this.noise.fbm(x * g.l1.f, z * g.l1.f, 3);
    const w1 = Math.max(smooth(g.l1.thr - 0.07, g.l1.thr + 0.07, n1), bk);
    let w3 = 0;
    if (g.l3.mode === 'noise') w3 = smooth(g.l3.a, g.l3.b, 0.5 + 0.5 * this.noise2.fbm(x * 0.012 + 9, z * 0.012, 3));
    else if (g.l3.mode === 'low') w3 = 1 - smooth(g.l3.a, g.l3.b, h + 1.5 * this.noise.n2(x * 0.05, z * 0.05));
    else if (g.l3.mode === 'alt') w3 = smooth(g.l3.a, g.l3.b, h);
    const rem = 1 - wr, v3 = w3 * rem, rem2 = rem - v3;
    out[o] = rem2 * (1 - w1); out[o + 1] = rem2 * w1; out[o + 2] = wr; out[o + 3] = v3;
  }

  buildWaters() {
    const S = this.road.samples, def = this.def;
    const done = new Set<number>();
    S.forEach((p, i) => {
      if (!p.bridge || done.has(i)) return;
      let j = i; while (j + 1 < S.length && S[j + 1].bridge) j++;
      for (let q = i; q <= j; q++) done.add(q);
      const c = S[Math.floor((i + j) / 2)], len = (j - i) * 2 + 2;
      this.bridgeCenters.push({ i: Math.floor((i + j) / 2), len });
      this.waters.push({ kind: 'stream', x: c.x, z: c.z, y: c.y - def.pit * 0.8, sx: len + 24, sz: 96, rot: Math.atan2(-c.tz, c.tx) });
    });
    this.lakes.forEach((l) => this.waters.push({ kind: 'lake', x: l.x, z: l.z, y: l.level, sx: l.r * 2.1, sz: l.r * 2.1, rot: 0, r: l.r }));
    if (this.seaLevel !== null) this.waters.push({ kind: 'ocean', x: 0, z: 0, y: this.seaLevel, sx: 14000, sz: 14000, rot: 0 });
  }

  // ── malhas ──
  buildMeshes(mat: THREE.Material): THREE.Group {
    const grp = new THREE.Group();
    const CH = 4, CS = (N - 1) / CH, V = CS + 1;
    const idx: number[] = [];
    for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
      const a = z * V + x, b = a + 1, c = a + V, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const ib = new THREE.Uint16BufferAttribute(idx, 1);
    const h = this.h;
    for (let cz = 0; cz < CH; cz++) for (let cx = 0; cx < CH; cx++) {
      const pos = new Float32Array(V * V * 3), nor = new Float32Array(V * V * 3), spl = new Float32Array(V * V * 4), rd = new Float32Array(V * V * 2);
      for (let z = 0; z < V; z++) for (let x = 0; x < V; x++) {
        const ix = cx * CS + x, iz = cz * CS + z, k = iz * N + ix, v = z * V + x;
        pos[v * 3] = -HALF + ix * CELL; pos[v * 3 + 1] = h[k]; pos[v * 3 + 2] = -HALF + iz * CELL;
        const a = h[iz * N + Math.max(ix - 1, 0)], b = h[iz * N + Math.min(ix + 1, N - 1)], c = h[Math.max(iz - 1, 0) * N + ix], d = h[Math.min(iz + 1, N - 1) * N + ix];
        const nx = (a - b) / (2 * CELL), nz = (c - d) / (2 * CELL), l = Math.hypot(nx, 1, nz);
        nor[v * 3] = nx / l; nor[v * 3 + 1] = 1 / l; nor[v * 3 + 2] = nz / l;
        spl.set(this.splat.subarray(k * 4, k * 4 + 4), v * 4); rd[v * 2] = this.ao[k];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('aSplat', new THREE.BufferAttribute(spl, 4)); g.setAttribute('aRoad', new THREE.BufferAttribute(rd, 2));
      g.setIndex(ib);
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = false; grp.add(m);
    }
    // cenário distante (montanhas / horizonte) em 4 quadrantes com frustum culling
    const FC = 84, FN = 136, FH = (FN * FC) / 2;
    const fh = new Float32Array((FN + 1) * (FN + 1));
    const FV = FN + 1, FQ = FN / 2, QV = FQ + 1;
    for (let iz = 0; iz <= FN; iz++) for (let ix = 0; ix <= FN; ix++) {
      const x = -FH + ix * FC, z = -FH + iz * FC;
      let hh = this.guide(x, z) + this.rel.relief(x, z) + this.rel.rim(x, z);
      hh = this.applyCoast(x, z, hh);
      const q = Math.max(Math.abs(x), Math.abs(z)); hh -= 3.5 * (1 - smooth(650, 820, q));
      fh[iz * FV + ix] = hh;
    }
    const gNor = new Float32Array(fh.length * 3), gSpl = new Float32Array(fh.length * 4);
    for (let iz = 0; iz <= FN; iz++) for (let ix = 0; ix <= FN; ix++) {
      const v = iz * FV + ix, x = -FH + ix * FC, z = -FH + iz * FC;
      const a = fh[iz * FV + Math.max(ix - 1, 0)], b = fh[iz * FV + Math.min(ix + 1, FN)], c = fh[Math.max(iz - 1, 0) * FV + ix], d = fh[Math.min(iz + 1, FN) * FV + ix];
      const nx = (a - b) / (2 * FC), nz = (c - d) / (2 * FC), l = Math.hypot(nx, 1, nz);
      gNor[v * 3] = nx / l; gNor[v * 3 + 1] = 1 / l; gNor[v * 3 + 2] = nz / l;
      this.splatAt(x, z, fh[v], Math.hypot(nx, nz) / l * 1.15, gSpl, v * 4);
    }
    for (let qz = 0; qz < 2; qz++) for (let qx = 0; qx < 2; qx++) {
      const pos = new Float32Array(QV * QV * 3), nor = new Float32Array(QV * QV * 3), spl = new Float32Array(QV * QV * 4), rd = new Float32Array(QV * QV * 2).fill(1);
      for (let z = 0; z < QV; z++) for (let x = 0; x < QV; x++) {
        const ix = qx * FQ + x, iz = qz * FQ + z, k = iz * FV + ix, v = z * QV + x;
        pos[v * 3] = -FH + ix * FC; pos[v * 3 + 1] = fh[k]; pos[v * 3 + 2] = -FH + iz * FC;
        nor[v * 3] = gNor[k * 3]; nor[v * 3 + 1] = gNor[k * 3 + 1]; nor[v * 3 + 2] = gNor[k * 3 + 2];
        spl.set(gSpl.subarray(k * 4, k * 4 + 4), v * 4);
      }
      const fi: number[] = [];
      for (let z = 0; z < FQ; z++) for (let x = 0; x < FQ; x++) {
        const ix = qx * FQ + x, iz = qz * FQ + z;
        const cx = -FH + (ix + 0.5) * FC, cz = -FH + (iz + 0.5) * FC;
        if (Math.abs(cx) < HALF - 2 && Math.abs(cz) < HALF - 2) continue;
        const a = z * QV + x, b = a + 1, c = a + QV, d = c + 1; fi.push(a, c, b, b, c, d);
      }
      if (!fi.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('aSplat', new THREE.BufferAttribute(spl, 4)); g.setAttribute('aRoad', new THREE.BufferAttribute(rd, 2));
      g.setIndex(new THREE.Uint16BufferAttribute(fi, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const far = new THREE.Mesh(g, mat); far.receiveShadow = false; grp.add(far);
    }
    return grp;
  }

  /** textura de altura para o shader de água (profundidade/espuma) */
  heightTexture() {
    const d = new Float32Array(N * N); d.set(this.h);
    const t = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
  }
}
interface Sample3 { x: number; z: number; y: number }
