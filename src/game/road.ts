import * as THREE from 'three';
import { Noise, clamp, lerp, smooth } from './noise';
import type { TrackDef } from './tracks';
import { STYLES } from './style';

export interface Sample {
  x: number; y: number; z: number; baseY: number; tx: number; tz: number; rx: number; rz: number;
  w: number; bank: number; k: number; s: number; surf: [number, number, number];
  bridge: number; pit: number; tunnel: number; tunEnv: number; over: number; canopy: number; tilt: number; jump: number;
}
export interface RoadQ { i: number; t: number; d: number; s: number; y: number; w: number }
export interface QA { length: number; minRadius: number; maxGrade: number; gain: number; clearance: number; samples: number; fixes: string[]; ok: boolean; hairpins: number }

function boxSmooth(a: Float32Array, rad: number, passes: number): Float32Array {
  const n = a.length; let src: Float32Array = a, dst: Float32Array = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + src[i];
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - rad), hi = Math.min(n - 1, i + rad);
      dst[i] = (pre[hi + 1] - pre[lo]) / (hi - lo + 1);
    }
    [src, dst] = [dst, src];
  }
  return src;
}

export class Road {
  samples: Sample[] = [];
  length = 0;
  cell = 10;
  grid = new Map<number, number[]>();
  qa!: QA;
  constructor(public def: TrackDef) {}
  key(cx: number, cz: number) { return (cx + 2048) * 4096 + (cz + 2048); }
  buildGrid() {
    this.grid.clear();
    this.samples.forEach((p, i) => {
      const k = this.key(Math.floor(p.x / this.cell), Math.floor(p.z / this.cell));
      const l = this.grid.get(k); if (l) l.push(i); else this.grid.set(k, [i]);
    });
  }
  halfW(i: number) { return this.samples[i].w / 2; }
  /** posição e altura da superfície da estrada para uma amostra com deslocamento lateral s */
  surfaceY(p: Sample, s: number) {
    const H = p.w / 2, sh = this.def.shoulder;
    return p.y + p.bank * s - 0.22 * smooth(H, H + sh, Math.abs(s));
  }
  query(x: number, z: number, out: RoadQ, rad = 1): boolean {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = -1, bd = 1e12;
    for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) {
      const l = this.grid.get(this.key(cx + a, cz + b)); if (!l) continue;
      for (const i of l) { const p = this.samples[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    if (best < 0) { out.d = 1e9; out.i = 0; return false; }
    const S = this.samples;
    let bi = best, bt = 0, bdist = Math.sqrt(bd);
    for (const j of [best - 1, best + 1]) {
      if (j < 0 || j >= S.length) continue;
      const a = S[Math.min(best, j)], b = S[Math.max(best, j)];
      const sx = b.x - a.x, sz = b.z - a.z, L2 = sx * sx + sz * sz;
      const t = clamp(((x - a.x) * sx + (z - a.z) * sz) / L2);
      const px = a.x + sx * t, pz = a.z + sz * t, d = Math.hypot(x - px, z - pz);
      if (d < bdist) { bdist = d; bi = Math.min(best, j); bt = t; }
    }
    const a = S[bi], b = S[Math.min(bi + 1, S.length - 1)];
    const rx = lerp(a.rx, b.rx, bt), rz = lerp(a.rz, b.rz, bt);
    const px = lerp(a.x, b.x, bt), pz = lerp(a.z, b.z, bt);
    const s = (x - px) * rx + (z - pz) * rz;
    out.i = bi; out.t = bt; out.d = Math.abs(s) > bdist ? bdist : Math.abs(s); out.d = bdist; out.s = s;
    const yc = lerp(a.y, b.y, bt), bank = lerp(a.bank, b.bank, bt), w = lerp(a.w, b.w, bt);
    out.w = w;
    const H = w / 2;
    out.y = yc + bank * s - 0.22 * smooth(H, H + this.def.shoulder, Math.abs(s));
    return true;
  }
}

export function buildRoad(def: TrackDef, reliefFn?: (x: number, z: number) => number): Road {
  const road = new Road(def);
  const fixes: string[] = [];
  let total = 0;
  for (const c of def.cmds) total += c.k === 'S' ? c.len : (Math.abs(c.ang) * Math.PI / 180) * c.r;
  const n = Math.ceil(total) + 1;
  let kap: Float32Array = new Float32Array(n), gr: Float32Array = new Float32Array(n);
  let i = 0;
  for (const c of def.cmds) {
    const len = c.k === 'S' ? c.len : (Math.abs(c.ang) * Math.PI / 180) * c.r;
    const m = Math.round(len);
    const k = c.k === 'S' ? 0 : Math.sign(c.ang) / c.r;
    for (let j = 0; j < m && i < n; j++, i++) { kap[i] = k; gr[i] = c.g / 100; }
  }
  for (; i < n; i++) { kap[i] = 0; gr[i] = 0; }
  kap = boxSmooth(kap, 7, 3); gr = boxSmooth(gr, 18, 3);
  // integra rumo e posição
  const px = new Float32Array(n), pz = new Float32Array(n), th = new Float32Array(n);
  let t = (def.heading * Math.PI) / 180, x = 0, z = 0;
  for (let j = 0; j < n; j++) {
    t += kap[j]; th[j] = t; px[j] = x; pz[j] = z;
    x += Math.sin(t); z -= Math.cos(t);
  }
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (let j = 0; j < n; j++) { minX = Math.min(minX, px[j]); maxX = Math.max(maxX, px[j]); minZ = Math.min(minZ, pz[j]); maxZ = Math.max(maxZ, pz[j]); }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const ds = 2, m = Math.floor((n - 1) / ds) + 1;
  const S = road.samples;
  let yy = def.y0;
  const noise = new Noise(def.seed);
  for (let j = 0; j < m; j++) {
    const a = j * ds;
    const tx = Math.sin(th[a]), tz = -Math.cos(th[a]);
    if (j > 0) yy += gr[a] * ds;
    S.push({
      x: px[a] - cx, z: pz[a] - cz, y: yy, baseY: yy, tx, tz, rx: -tz, rz: tx, w: def.width, bank: 0, k: kap[a], s: j * ds,
      surf: [1, 0, 0], bridge: 0, pit: 0, tunnel: 0, tunEnv: 0, over: 0, canopy: 0, tilt: 0, jump: 0,
    });
  }
  road.length = (m - 1) * ds; total = road.length;
  // ── Agente 02: largura orgânica (trechos largos e estreitos), mantendo o traçado central ──
  const st = STYLES[def.biome];
  const wn = new Noise(def.seed + 404);
  const endFade = (j: number) => Math.min(1, (j * ds) / 70, ((m - 1 - j) * ds) / 70);
  for (let j = 0; j < m; j++) {
    const nv = 0.62 * wn.fbm(j * 0.03, 3.1, 3) + 0.38 * wn.n2(j * 0.09, 9.7);
    S[j].w = def.width * (1 + st.widthVar * clamp(nv * 1.7, -1, 1) * endFade(j));
  }
  // relevo seguido (dunas) + limitador de rampa
  if (def.follow > 0 && reliefFn) {
    let rs: Float32Array = new Float32Array(m);
    for (let j = 0; j < m; j++) rs[j] = reliefFn(S[j].x, S[j].z);
    rs = boxSmooth(rs, 14, 3);
    for (let j = 0; j < m; j++) S[j].y = S[j].baseY + def.follow * rs[j];
  }
  // ondulação suave do leito (pequenas elevações e depressões) — respeita o limitador de rampa abaixo
  for (let j = 0; j < m; j++) {
    const u = 0.6 * wn.fbm(j / st.undulLen, 20.1, 2) + 0.4 * wn.n2(j / (st.undulLen * 0.35), 40.3);
    S[j].y += st.undul * u * 1.6 * endFade(j);
  }
  const mx = def.maxGrade * ds;
  let lim = 0;
  for (let j = 1; j < m; j++) { const lo = S[j - 1].y - mx, hi = S[j - 1].y + mx; const v = clamp(S[j].y, lo, hi); if (v !== S[j].y) lim++; S[j].y = v; }
  for (let j = m - 2; j >= 0; j--) { const lo = S[j + 1].y - mx, hi = S[j + 1].y + mx; const v = clamp(S[j].y, lo, hi); if (v !== S[j].y) lim++; S[j].y = v; }
  if (lim) fixes.push(`Agente 01: ${lim} amostras com rampa acima de ${(def.maxGrade * 100).toFixed(0)}% corrigidas`);
  // largura
  def.narrow.forEach((r) => {
    const c = r.at * total;
    for (const p of S) { const e = 1 - smooth(r.len / 2, r.len / 2 + 16, Math.abs(p.s - c)); p.w = Math.min(p.w, lerp(def.width, r.v, e)); }
  });
  // inclinação lateral (cambagem em curvas rápidas)
  for (const p of S) p.bank = clamp(-p.k * 32, -0.09, 0.09);
  // tilt de terreno
  def.tilts.forEach((r) => {
    const c = (r.at + r.len / 2) * total, h = (r.len * total) / 2;
    for (const p of S) p.tilt += r.v * (1 - smooth(h, h + 30, Math.abs(p.s - c)));
  });
  for (const p of S) p.tilt = clamp(p.tilt, -1, 1);
  // plano de superfícies
  for (const p of S) {
    const f = p.s / total; const pl = def.road.plan;
    let a = pl[0], b = pl[pl.length - 1];
    for (let q = 0; q < pl.length - 1; q++) if (f >= pl[q][0] && f <= pl[q + 1][0]) { a = pl[q]; b = pl[q + 1]; break; }
    const u = b[0] === a[0] ? 0 : clamp((f - a[0]) / (b[0] - a[0]));
    const w0 = lerp(a[1], b[1], u), w1 = lerp(a[2], b[2], u), w3 = lerp(a[3], b[3], u);
    const sum = w0 + w1 + w3 || 1;
    p.surf = [w0 / sum, w1 / sum, w3 / sum];
  }
  // features: alinha trechos retos
  const kabs = S.map((p) => Math.abs(p.k));
  const occupied: number[] = [];
  const centers: { f: (typeof def.features)[0]; c: number }[] = [];
  for (const f of def.features) {
    let bestC = f.at * total, bestScore = 1e9;
    for (let off = -0.07; off <= 0.07; off += 0.004) {
      const c = (f.at + off) * total; if (c < 60 || c > total - 60) continue;
      const i0 = Math.floor((c - f.len / 2 - 20) / ds), i1 = Math.ceil((c + f.len / 2 + 20) / ds);
      let sc = 0; for (let q = Math.max(0, i0); q <= Math.min(m - 1, i1); q++) sc += kabs[q];
      sc = sc / (i1 - i0 + 1) + Math.abs(off) * 0.004 + occupied.reduce((a, o) => a + (Math.abs(o - c) < 90 ? 1 : 0), 0) * 10;
      if (sc < bestScore) { bestScore = sc; bestC = c; }
    }
    occupied.push(bestC); centers.push({ f, c: bestC });
    if (Math.abs(bestC - f.at * total) > 5) fixes.push(`Agente 01: ${f.type} deslocado para trecho reto (${Math.round(bestC)} m)`);
  }
  for (const { f, c } of centers) {
    for (const p of S) {
      const u = p.s - c;
      if (f.type === 'jump') {
        const h = f.h ?? 1;
        if (u >= -f.len && u <= 0) { const a = (u + f.len) / f.len; p.y += h * a * a; p.jump = 1; }
        else if (u > 0 && u < 6) p.y += h * (1 - smooth(0, 6, u));
      } else if (f.type === 'bridge') {
        if (Math.abs(u) <= f.len / 2) p.bridge = 1;
        p.pit = Math.max(p.pit, 1 - smooth(f.len / 2 - 2, f.len / 2 + 9, Math.abs(u)));
      } else if (f.type === 'tunnel') {
        if (Math.abs(u) <= f.len / 2) p.tunnel = 1;
        p.tunEnv = Math.max(p.tunEnv, 1 - smooth(f.len / 2 - 4, f.len / 2 + 6, Math.abs(u)));
      } else if (f.type === 'overpass') {
        if (Math.abs(u) <= f.len / 2) p.over = 1;
      } else if (f.type === 'canopy') {
        if (Math.abs(u) <= f.len / 2) p.canopy = 1;
      }
    }
  }
  // pontes e túneis: nivela y
  for (const { f, c } of centers) {
    if (f.type !== 'bridge') continue;
    let a = -1, b = -1;
    S.forEach((p, q) => { if (p.bridge && Math.abs(p.s - c) <= f.len / 2) { if (a < 0) a = q; b = q; } });
    if (a > 0 && b > a) for (let q = a; q <= b; q++) S[q].y = lerp(S[a - 1].y, S[Math.min(b + 1, m - 1)].y, (q - a + 1) / (b - a + 2));
  }
  // rumos suavizados para queries
  road.buildGrid();
  // QA (Agente 05)
  let maxK = 0, maxG = 0, gain = 0, hp = 0;
  for (let q = 0; q < m; q++) {
    maxK = Math.max(maxK, kabs[q]); if (kabs[q] > 1 / 20) hp++;
    if (q) { const g = Math.abs(S[q].y - S[q - 1].y) / ds; maxG = Math.max(maxG, g); gain += Math.max(0, S[q].y - S[q - 1].y); }
  }
  let clear = 1e9;
  for (let a = 0; a < m; a += 2) for (let b = a + 45; b < m; b += 2) {
    const d = Math.hypot(S[a].x - S[b].x, S[a].z - S[b].z); if (d < clear) clear = d;
  }
  road.qa = {
    length: road.length, minRadius: 1 / Math.max(maxK, 1e-4), maxGrade: maxG, gain, clearance: clear, samples: m, fixes,
    ok: clear > def.width * 2.5, hairpins: Math.round(hp / 16),
  };
  void noise;
  return road;
}

/** Fita de estrada com pesos de splat por vértice (Agente 01 + 02) */
export function buildRoadGeometry(road: Road): THREE.BufferGeometry {
  const def = road.def, S = road.samples;
  const NJ = 15;
  const noise = new Noise(def.seed + 99);
  const st = STYLES[def.biome];
  const pos: number[] = [], nor: number[] = [], spl: number[] = [], rd: number[] = [], idx: number[] = [];
  const offs: number[] = [];
  for (let j = 0; j < NJ; j++) offs.push((j / (NJ - 1)) * 2 - 1);
  S.forEach((p, i) => {
    const H = p.w / 2 + def.shoulder;
    for (let j = 0; j < NJ; j++) {
      const s = offs[j] * H;
      const y = road.surfaceY(p, s) + 0.012;
      pos.push(p.x + p.rx * s, y, p.z + p.rz * s);
      nor.push(0, 1, 0);
      const as = Math.abs(s), side = s > 0 ? 1 : 0;
      const pn = Math.max(0, noise.fbm(i * 0.045 + side * 57, 4.2, 3)); // trechos onde a margem invade a pista
      const inner = p.w * (0.36 - 0.1 * st.invade * pn);
      let e = smooth(inner, H * (1 - 0.16 * st.invade * pn), as) + st.edgeNoise * noise.n2(i * 0.13 + side * 9, s * 0.5) + 0.14 * noise.n2(i * 0.5, s * 1.7);
      e = clamp(e * 1.05, 0, 1);
      const n2 = 0.5 + 0.5 * noise.fbm(i * 0.05 + 11, s * 0.2, 2);
      const mixv = clamp(0.5 + (n2 - 0.5) * 1.8, 0, 1);
      const a = p.surf[0] * (1 - e), b = p.surf[1] * (1 - e), d = p.surf[2] * (1 - e);
      void mixv;
      spl.push(a, b, e, d);
      rd.push(s, p.s);
    }
  });
  for (let i = 0; i < S.length - 1; i++) {
    if (S[i].bridge && S[i + 1].bridge) continue;
    for (let j = 0; j < NJ - 1; j++) {
      const a = i * NJ + j, b = a + 1, c = a + NJ, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aSplat', new THREE.Float32BufferAttribute(spl, 4));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(rd, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
