import * as THREE from 'three';
import { Noise, clamp, lerp, smooth, mulberry32 } from './noise';
import { getLeafMaps, getPBR } from './textures';
import type { LeafKind } from './textures';
import { makeStd, addWind, G } from './materials';
import { SKY_U } from './sky';
import type { Terrain } from './terrain';
import type { Road } from './road';
import type { TrackDef } from './tracks';
import { STYLES } from './style';

type V3 = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ═════════════ Construtor de geometria procedural ═════════════
class GB {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  vert(p: V3, n: V3, u: number, v: number, c: number[]) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }
  tube(path: V3[], radii: number[], sides: number, uT: number, vT: number, shade: (t: number) => number = () => 1, cap = false, tint: number[] = [1, 1, 1], rib = 0) {
    const n = path.length, rows: number[] = [];
    const tan = V(), nrm = V(), bin = V(), tmp = V(); let acc = 0;
    let t0 = V(), t1 = V();
    for (let i = 0; i < n; i++) {
      tan.subVectors(path[Math.min(i + 1, n - 1)], path[Math.max(i - 1, 0)]).normalize();
      if (i === 0) { const a = Math.abs(tan.y) < 0.9; tmp.set(a ? 0 : 1, a ? 1 : 0, 0); nrm.crossVectors(tan, tmp).normalize(); t0 = tan.clone(); }
      else nrm.addScaledVector(tan, -nrm.dot(tan)).normalize();
      if (i === n - 1) t1 = tan.clone();
      bin.crossVectors(tan, nrm);
      if (i > 0) acc += path[i].distanceTo(path[i - 1]);
      const sh = shade(i / (n - 1)); const c = [sh * tint[0], sh * tint[1], sh * tint[2]];
      const first = this.pos.length / 3;
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const dir = V().copy(nrm).multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
        const r = rib > 0 ? radii[i] * (1 + rib * (Math.sin(a * 5 + i * 1.15) * 0.65 + Math.cos(a * 9 - i * 1.65) * 0.35)) : radii[i];
        this.vert(V().copy(path[i]).addScaledVector(dir, r), dir, (s / sides) * uT, acc / vT, c);
      }
      rows.push(first);
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
      const a = rows[i] + s, b = a + 1, c = rows[i + 1] + s, d = c + 1; this.idx.push(a, b, c, b, d, c);
    }
    if (cap) for (const e of [0, n - 1]) {
      const nn = e === 0 ? t0.clone().negate() : t1; const ctr = this.vert(path[e], nn, 0.5, 0.5, [0.7, 0.7, 0.7]);
      const ring: number[] = [];
      const base = rows[e];
      for (let s = 0; s <= sides; s++) {
        const p = V(this.pos[(base + s) * 3], this.pos[(base + s) * 3 + 1], this.pos[(base + s) * 3 + 2]);
        ring.push(this.vert(p, nn, 0.5 + Math.cos((s / sides) * 6.28) * 0.5, 0.5 + Math.sin((s / sides) * 6.28) * 0.5, [0.7, 0.7, 0.7]));
      }
      for (let s = 0; s < sides; s++) e === 0 ? this.idx.push(ctr, ring[s + 1], ring[s]) : this.idx.push(ctr, ring[s], ring[s + 1]);
    }
  }
  quad(c: V3, ax: V3, ay: V3, n: V3, col: number[], uv: number[] = [0, 0, 1, 1]) {
    const p = [V().copy(c).sub(ax).sub(ay), V().copy(c).add(ax).sub(ay), V().copy(c).add(ax).add(ay), V().copy(c).sub(ax).add(ay)];
    const us = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    const i = p.map((q, k) => this.vert(q, n, us[k][0], us[k][1], col));
    this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3], i[0], i[2], i[1], i[0], i[3], i[2]);
  }
  /** Tufo volumoso 3D (planos cruzados levemente abaulados) para eliminar aspecto de folha de papel */
  tuft3D(c: V3, sz: number, n: V3, col: number[], rnd: () => number, planes = 3, cup = 0.16) {
    const hs = sz * 0.5;
    const baseAz = rnd() * Math.PI;
    const r0 = V().crossVectors(n, Math.abs(n.y) < 0.9 ? UP : V(1, 0, 0)).normalize();
    const b0 = V().crossVectors(n, r0).normalize();
    for (let p = 0; p < planes; p++) {
      const az = baseAz + (p / planes) * Math.PI;
      const tilt = 0.35 + 0.55 * rnd();
      const axis = V().copy(r0).multiplyScalar(Math.cos(az)).addScaledVector(b0, Math.sin(az)).normalize();
      const pn = V().copy(n).multiplyScalar(Math.cos(tilt)).addScaledVector(axis, Math.sin(tilt)).normalize();
      const u = V().crossVectors(pn, rv(rnd)).normalize();
      const v = V().crossVectors(pn, u).normalize();
      const s = hs * (0.85 + 0.28 * rnd());
      const sh = 0.88 + 0.18 * (p / Math.max(1, planes));
      const pc = [col[0] * sh, col[1] * sh, col[2] * sh];
      const off = V().copy(pn).multiplyScalar(s * cup * (rnd() - 0.3));
      const ctr = V().copy(c).add(off);
      // Plano abaulado com vértice central elevado e normal própria por plano para profundidade 3D
      const fn = V().copy(pn).lerp(n, 0.4).normalize();
      const cIdx = this.vert(V().copy(ctr).addScaledVector(pn, s * cup), fn, 0.5, 0.5, [pc[0] * 1.06, pc[1] * 1.06, pc[2] * 1.06]);
      const corners = [
        V().copy(ctr).addScaledVector(u, -s).addScaledVector(v, -s),
        V().copy(ctr).addScaledVector(u, s).addScaledVector(v, -s),
        V().copy(ctr).addScaledVector(u, s).addScaledVector(v, s),
        V().copy(ctr).addScaledVector(u, -s).addScaledVector(v, s),
      ];
      const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const edgeCol = [pc[0] * 0.86, pc[1] * 0.86, pc[2] * 0.86];
      const ci = corners.map((q, k) => this.vert(q, fn, uvs[k][0], uvs[k][1], edgeCol));
      for (let e = 0; e < 4; e++) {
        const a = ci[e], b = ci[(e + 1) & 3];
        this.idx.push(cIdx, a, b, cIdx, b, a);
      }
    }
  }
  strip(pts: V3[], hw: number[], perp: V3, nrm: (i: number) => V3, col: (i: number) => number[], fold = 0) {
    const rows: number[][] = [];
    const down = V(0, -1, 0);
    pts.forEach((p, i) => {
      const l = V().copy(perp).multiplyScalar(-Math.cos(fold)).addScaledVector(down, Math.sin(fold) * 0.9).multiplyScalar(hw[i]);
      const r = V().copy(perp).multiplyScalar(Math.cos(fold)).addScaledVector(down, Math.sin(fold) * 0.9).multiplyScalar(hw[i]);
      const nn = nrm(i), cc = col(i), v = i / (pts.length - 1);
      rows.push([this.vert(V().copy(p).add(l), nn, 0, v, cc), this.vert(V().copy(p).add(r), nn, 1, v, cc)]);
    });
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = rows[i], [c, d] = rows[i + 1];
      this.idx.push(a, b, c, b, d, c, a, c, b, b, c, d);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    if (!this.pos.length) return null;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); return g;
  }
}

const rv = (rnd: () => number) => V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();

interface Built { bark: THREE.BufferGeometry | null; leaf: THREE.BufferGeometry | null; r: number }

export type Shape = 'round' | 'ovoid' | 'spread' | 'columnar' | 'umbrella' | 'weeping';
const SHAPE: Record<Shape, { trunk: number; el: [number, number]; len: [number, number]; t0: [number, number]; lift: number; crownY: number; droop: number }> = {
  round: { trunk: 0.58, el: [0.45, 1.0], len: [0.75, 1.25], t0: [0.55, 1.0], lift: 0, crownY: 0.35, droop: 0 },
  ovoid: { trunk: 0.5, el: [0.75, 1.3], len: [0.5, 0.95], t0: [0.45, 1.0], lift: 0.1, crownY: 0.5, droop: 0 },
  spread: { trunk: 0.42, el: [0.2, 0.7], len: [0.95, 1.65], t0: [0.45, 0.95], lift: 0, crownY: 0.2, droop: 0.1 },
  columnar: { trunk: 0.36, el: [0.95, 1.4], len: [0.35, 0.75], t0: [0.3, 1.0], lift: 0.15, crownY: 0.7, droop: 0 },
  umbrella: { trunk: 0.74, el: [0.22, 0.55], len: [1.0, 1.6], t0: [0.85, 1.0], lift: 0.3, crownY: 0.12, droop: 0 },
  weeping: { trunk: 0.5, el: [0.55, 1.0], len: [0.9, 1.4], t0: [0.6, 1.0], lift: 0, crownY: 0.3, droop: 0.9 },
};

// ═════════════ Árvore folhosa (carvalho / faia / tropical gigante / acácia / árvore morta) ═════════════
function broadTree(rnd: () => number, o: { H: number; R: number; crown: number; nb: number; cards: number; csize: number; lod: number; buttress?: boolean; lianas?: boolean; shape?: Shape; fork?: boolean; dead?: boolean }): Built {
  const bark = new GB(), leaf = new GB(); const l0 = o.lod === 0;
  // ── individualidade: cada exemplar tem proporções, tortuosidade e densidade de copa próprias (mesmas sorteios nos 2 LODs) ──
  o = { ...o }; o.H *= 0.84 + 0.32 * rnd(); o.R *= 0.82 + 0.4 * rnd(); o.crown *= 0.8 + 0.4 * rnd();
  const crook = rnd() < 0.3 ? 2.4 : 1, sparse = !o.dead && rnd() < 0.22 ? 0.42 + 0.2 * rnd() : 1; if (rnd() < 0.15) o.nb = Math.max(4, o.nb - 2);
  const SH = SHAPE[o.shape ?? 'round'];
  const trunkH = o.H * SH.trunk, seg = l0 ? 11 : 4, sides = l0 ? 18 : 6;
  const path: V3[] = [], radii: number[] = []; const ph = rnd() * 6.28, sway = o.H * (o.dead ? 0.045 : 0.022) * (0.3 + rnd()) * crook;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const baseY = -1.1 + t * (trunkH + 1.1);
    path.push(V(Math.sin(t * 2.2 + ph) * sway * Math.max(0, t - 0.1), baseY, Math.cos(t * 1.7 + ph) * sway * Math.max(0, t - 0.1)));
    const flare = (l0 ? 1.25 : 0.8) * Math.exp(-Math.max(0, t - 0.04) * (trunkH > 20 ? 13 : 9));
    const ring = 1 + 0.045 * Math.sin(t * 17.3 + ph) + 0.025 * Math.sin(t * 31.7 - ph * 0.6);
    radii.push(o.R * (1 - 0.42 * t) * (1 + flare) * ring);
  }
  bark.tube(path, radii, sides, Math.max(3, Math.round(o.R * 11)), 1.45, (t) => (0.48 + 0.46 * Math.min(1, t * 4.0)) * (1.0 - (o.dead ? 0.1 : 0.62) * smooth(0.4, 0.96, t)), false, [1, 1, 1], l0 ? 0.065 : 0);
  // base do tronco com transição natural e discreta no solo (sem raízes exageradas salientes)
  const nr = l0 ? 4 : 3;
  for (let i = 0; i < nr; i++) {
    const az = (i / nr) * 6.28 + rnd() * 0.5, c = Math.cos(az), s = Math.sin(az);
    const big = o.buttress ? 0.55 : 0, reach = o.R * (o.buttress ? 1.85 + rnd() * 0.4 : 1.45 + rnd() * 0.32), h0 = o.buttress ? 1.35 : 0.65;
    const pts = [
      V(c * o.R * 0.35, h0, s * o.R * 0.35),
      V(c * o.R * 0.8, h0 * 0.28, s * o.R * 0.8),
      V(c * reach * 0.72, -0.25, s * reach * 0.72),
      V(c * reach, -1.15, s * reach),
    ];
    const rr = [o.R * (0.42 + big * 0.25), o.R * (0.34 + big * 0.2), o.R * 0.16, o.R * 0.07];
    bark.tube(pts, rr, l0 ? 6 : 4, 2, 1.5, (t) => 0.5 + 0.42 * (1 - t * 0.65));
  }
  const crownC = V(0, trunkH + o.crown * SH.crownY, 0); const tips: V3[] = [];
  const nb = Math.round(o.nb * (o.dead ? 1.5 : l0 ? 1.3 : 1));
  const pick = (r: [number, number]) => r[0] + (r[1] - r[0]) * rnd();
  for (let b = 0; b < nb; b++) {
    const major = o.fork && b < 2; // forquilha: dois troncos secundários grossos
    const t0 = major ? 0.58 + 0.1 * rnd() : Math.max(0.6, pick(SH.t0)), bp = path[Math.round(t0 * seg)].clone();
    const az = major ? b * 3.14 + rnd() * 0.8 : b * 2.4 + rnd(), el = major ? 1.05 + 0.2 * rnd() : pick(SH.el);
    const L = o.crown * (major ? 1.05 : pick(SH.len) * 0.88) * (0.9 + 0.2 * (1 - t0));
    const pts: V3[] = [], rr: number[] = []; const bend = (rnd() - 0.5) * 0.9;
    for (let k = 0; k <= 5; k++) {
      const s = k / 5;
      const yy = bp.y + s * L * Math.sin(el) * (1 - 0.45 * s) + SH.lift * s * s * L * 0.35 - SH.droop * s * s * L * 0.6;
      pts.push(V(bp.x + Math.cos(az + bend * s) * s * L * Math.cos(el) + (rnd() - 0.5) * 0.3, yy, bp.z + Math.sin(az + bend * s) * s * L * Math.cos(el) + (rnd() - 0.5) * 0.3));
      rr.push(Math.max(0.025, o.R * (major ? 0.62 : 0.46 - 0.16 * t0) * (1 - 0.88 * s)));
    }
    bark.tube(pts, rr, l0 ? 6 : 4, 1.5, 1.6, (t) => (o.dead ? 0.6 : 0.32) + 0.28 * t);
    for (let k = 2; k <= 5; k++) tips.push(pts[k]);
    if (l0) for (let sb = 0; sb < (o.dead ? 3 : 2); sb++) {
      const k0 = 2 + sb, a2 = az + (sb % 2 ? 0.9 : -0.9) * (1 + 0.3 * sb) + rnd() * 0.4, L2 = L * (0.38 + 0.1 * rnd()), p0 = pts[Math.min(k0, 5)];
      const q: V3[] = [], qr: number[] = [];
      for (let k = 0; k <= 3; k++) { const s = k / 3; q.push(V(p0.x + Math.cos(a2) * s * L2, p0.y + s * L2 * 0.45 - SH.droop * s * s * L2 * 0.5 + 0.2 * Math.sin(s * 3), p0.z + Math.sin(a2) * s * L2)); qr.push(Math.max(0.02, rr[Math.min(k0, 5)] * 0.55 * (1 - 0.85 * s))); }
      bark.tube(q, qr, 5, 1, 1.4, () => (o.dead ? 0.72 : 0.42)); q.forEach((p) => tips.push(p));
    }
  }
  tips.push(V(path[seg].x, path[seg].y + o.crown * 0.55, path[seg].z), V(path[seg].x, path[seg].y + o.crown * 0.3, path[seg].z));
  // folhagem volumosa 3D: tufos multi-planos abaulados mais cheios e limpos (sem ruído pontilhado)
  const ncards = Math.round(o.cards * sparse * (l0 ? 0.58 : 0.25)), cs = o.csize * (l0 ? 0.88 : 1.15);
  for (let i = 0; i < ncards; i++) {
    const tip = tips[Math.floor(rnd() * tips.length)];
    const c = tip.clone().add(rv(rnd).multiplyScalar(cs * 0.42)); c.y -= SH.droop * rnd() * cs * 0.6;
    const kls = rnd(); const size = cs * (kls < 0.22 ? 0.72 + 0.2 * rnd() : kls > 0.86 ? 1.2 + 0.25 * rnd() : 0.94 + 0.25 * rnd());
    const radOut = clamp(c.distanceTo(crownC) / Math.max(o.crown * 1.1, 1), 0.15, 1.1);
    const nrm = V().subVectors(c, crownC).normalize().lerp(UP, 0.35).normalize();
    const ao = 0.52 + 0.52 * clamp(((c.y - trunkH * 0.52) / (o.crown * 1.25)) * 0.65 + radOut * 0.45);
    const tint = ao * (0.88 + 0.22 * rnd());
    leaf.tuft3D(c, size, nrm, [tint, tint, tint], rnd, 2, 0.22);
  }
  if (o.lianas) {
    const nl = l0 ? 12 : 0;
    for (let i = 0; i < nl; i++) {
      const s = tips[Math.floor(rnd() * tips.length)]; if (s.y < trunkH * 0.7) continue;
      const pts: V3[] = [], rr: number[] = []; const len = Math.min(s.y - 1, 6 + rnd() * 14), az = rnd() * 6.28;
      for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(V(s.x + Math.cos(az) * Math.sin(t * 5 + i) * 0.5, s.y - t * len, s.z + Math.sin(az) * Math.sin(t * 4 + i) * 0.5)); rr.push(0.05 * (1 - t * 0.5)); }
      bark.tube(pts, rr, 4, 1, 3, () => 0.7, false, [0.55, 0.75, 0.4]);
    }
  }
  return { bark: bark.build(), leaf: leaf.build(), r: o.R * 1.15 };
}

// ═════════════ Conífera (tronco alto, raízes ancoradas e ramos 3D volumosos) ═════════════
function pineTree(rnd: () => number, o: { H: number; R: number; lod: number; slim?: number; bare?: number; lean?: number }): Built {
  const bark = new GB(), leaf = new GB(); const l0 = o.lod === 0;
  o = { ...o }; o.H *= 0.82 + 0.36 * rnd(); o.R *= 0.85 + 0.35 * rnd(); o.slim = (o.slim ?? 1) * (0.8 + 0.4 * rnd()); o.bare = (o.bare ?? 0.22) * (0.8 + 0.5 * rnd());
  o.lean = (o.lean ?? 0.015) * (rnd() < 0.25 ? 2.8 : 1);
  const seg = l0 ? 12 : 4, sides = l0 ? 16 : 6; const path: V3[] = [], radii: number[] = [];
  const ph = rnd() * 6.28, lean = o.H * (o.lean ?? 0.015);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    path.push(V(Math.sin(t * 3 + ph) * lean * Math.max(0, t - 0.1), -1.1 + t * (o.H + 1.1), Math.cos(t * 2.4 + ph) * lean * Math.max(0, t - 0.1)));
    const ring = 1 + 0.04 * Math.sin(t * 19.1 + ph) + 0.02 * Math.cos(t * 33.7 - ph);
    radii.push(Math.max(0.035, o.R * Math.pow(1 - t * 0.92, 0.78) * (1 + 1.05 * Math.exp(-Math.max(0, t - 0.05) * 12)) * ring));
  }
  bark.tube(path, radii, sides, Math.max(3, Math.round(o.R * 11)), 1.5, (t) => (0.48 + 0.46 * Math.min(1, t * 3.5)) * (1.0 - 0.56 * smooth(0.3, 0.9, t)), false, [1, 1, 1], l0 ? 0.055 : 0);
  const trunkAt = (y: number) => { const t = clamp((y + 1.1) / (o.H + 1.1)); const f = t * seg, i = Math.min(seg - 1, Math.floor(f)); return V().lerpVectors(path[i], path[i + 1], f - i); };
  const nrR = l0 ? 5 : 4;
  for (let i = 0; i < nrR; i++) {
    const az = (i / nrR) * 6.28 + rnd() * 0.5, c = Math.cos(az), s = Math.sin(az), reach = o.R * (2.2 + rnd() * 0.9);
    bark.tube(
      [V(c * o.R * 0.35, 1.05, s * o.R * 0.35), V(c * o.R * 0.92, 0.35, s * o.R * 0.92), V(c * reach * 0.55, 0.02, s * reach * 0.55), V(c * reach, -1.05, s * reach)],
      [o.R * 0.42, o.R * 0.36, o.R * 0.2, o.R * 0.06], l0 ? 6 : 4, 2, 1.5, (t) => 0.5 + 0.42 * (1 - t * 0.7),
    );
  }
  const y0 = o.H * (o.bare ?? 0.22), Lmax = 0.2 * (o.slim ?? 1) * o.H + 0.4, step = l0 ? 1.15 : 2.5;
  const nw = Math.max(3, Math.floor((o.H - y0) / step)), nb = l0 ? 5 : 4;
  for (let w = 0; w < nw; w++) {
    const tt = w / nw, y = y0 + tt * (o.H - y0 - 0.6), L = Math.max(0.65, Lmax * Math.pow(1 - tt * 0.85, 0.78) + 0.25);
    const base = trunkAt(y);
    for (let b = 0; b < nb; b++) {
      const az = w * 2.4 + (b / nb) * 6.28 + (rnd() - 0.5) * 0.55, dir = V(Math.cos(az), 0, Math.sin(az));
      const pts: V3[] = [], hw: number[] = []; const ks = l0 ? 3 : 1;
      const droop = 0.48 + 0.35 * (1 - tt), len = L * (0.8 + 0.42 * rnd());
      for (let k = 0; k <= ks; k++) {
        const s = k / ks;
        pts.push(V(base.x + dir.x * s * len, y - droop * s * s * len * 0.36 + s * len * 0.16 + (rnd() - 0.5) * 0.08, base.z + dir.z * s * len));
        hw.push(Math.min(1.45, 0.48 * len + 0.24));
      }
      const perp = V().crossVectors(dir, UP).normalize();
      const nrm = V().copy(dir).multiplyScalar(0.65).add(V(0, 0.6, 0)).normalize();
      leaf.strip(pts, hw, perp, () => nrm, (i) => { const c = (0.4 + 0.46 * (i / ks) + 0.18 * tt) * (0.9 + 0.2 * rnd()); return [c, c, c]; }, 0.16);
      // tufos 3D de agulhas nos galhos para volume real (não folha achatada)
      const tipP = pts[ks];
      const midP = pts[Math.max(1, Math.floor(ks * 0.6))];
      const tCol = 0.56 + 0.38 * tt + 0.12 * rnd();
      leaf.tuft3D(tipP, Math.min(2.2, len * 0.75 + 0.5), nrm, [tCol, tCol, tCol], rnd, 1, 0.16);
      if (l0 && len > 1.5) leaf.tuft3D(midP, len * 0.52 + 0.35, nrm, [tCol * 0.85, tCol * 0.85, tCol * 0.85], rnd, 1, 0.14);
      if (l0 && tt < 0.7 && rnd() < 0.85) {
        bark.tube([V(base.x, y, base.z), pts[Math.max(1, ks - 1)].clone()], [0.055 + 0.035 * (1 - tt), 0.016], 4, 1, 1, () => 0.68);
      }
    }
  }
  const top = trunkAt(o.H);
  leaf.tuft3D(V(top.x, top.y - 0.35, top.z), 1.65, UP, [0.92, 0.92, 0.92], rnd, l0 ? 3 : 2, 0.2);
  if (l0) for (let y = 1.0; y < y0; y += 1.1) for (let k = 0; k < 2; k++) {
    const az = rnd() * 6.28, d = V(Math.cos(az), -0.15, Math.sin(az)), b = trunkAt(y), L = 0.3 + rnd() * 0.65;
    bark.tube([b, V().copy(b).addScaledVector(d, L)], [0.035, 0.012], 4, 1, 1, () => 0.58);
  }
  return { bark: bark.build(), leaf: leaf.build(), r: o.R * 1.2 };
}

// ═════════════ Palmeira ═════════════
function palmTree(rnd: () => number, o: { H: number; lod: number }): Built {
  const bark = new GB(), leaf = new GB(); const l0 = o.lod === 0, seg = l0 ? 9 : 4;
  const az0 = rnd() * 6.28, lean = o.H * (0.08 + 0.18 * rnd()); const path: V3[] = [], radii: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg; path.push(V(Math.cos(az0) * lean * t * t, -0.3 + t * (o.H + 0.3), Math.sin(az0) * lean * t * t));
    radii.push(0.2 * (1 - 0.3 * t) * (1 + 0.9 * Math.exp(-t * 14)));
  }
  bark.tube(path, radii, l0 ? 10 : 6, 2, 1.2, (t) => 0.6 + 0.4 * Math.min(1, t * 2));
  const top = path[seg]; const nf = l0 ? 15 : 8;
  for (let i = 0; i < nf; i++) {
    const az = i * 2.4 + rnd() * 0.4, e0 = 0.9 - (i / nf) * 1.5 + (rnd() - 0.5) * 0.3, L = 3.4 + rnd() * 1.8;
    const dir = V(Math.cos(az), 0, Math.sin(az)), pts: V3[] = [], hw: number[] = []; const ks = l0 ? 7 : 3;
    for (let k = 0; k <= ks; k++) {
      const s = k / ks;
      pts.push(V(top.x + dir.x * s * L * Math.cos(e0 * 0.6), top.y + s * L * Math.sin(e0) * 0.85 - s * s * L * 0.55, top.z + dir.z * s * L * Math.cos(e0 * 0.6)));
      hw.push(0.72 * (1 - 0.15 * s));
    }
    const perp = V().crossVectors(dir, UP).normalize();
    leaf.strip(pts, hw, perp, () => V(0, 1, 0).addScaledVector(dir, 0.25).normalize(), (k) => { const c = 0.65 + 0.35 * (k / ks); return [c, c, c]; }, 0.35);
  }
  if (l0) for (let i = 0; i < 6; i++) {
    const a = rnd() * 6.28; bark.tube([V(top.x + Math.cos(a) * 0.16, top.y - 0.15, top.z + Math.sin(a) * 0.16), V(top.x + Math.cos(a) * 0.2, top.y - 0.38, top.z + Math.sin(a) * 0.2)], [0.1, 0.09], 6, 1, 1, () => 0.8, true, [0.5, 0.7, 0.25]);
  }
  return { bark: bark.build(), leaf: leaf.build(), r: 0.3 };
}

// ═════════════ Vegetação rasteira ═════════════
function bushPlant(rnd: () => number, o: { size: number; lod: number; n: number }): Built {
  const leaf = new GB(), bark = new GB(); const n = o.lod === 0 ? Math.max(4, Math.ceil(o.n * 0.45)) : Math.max(2, Math.ceil(o.n * 0.22));
  for (let i = 0; i < n; i++) {
    const p = rv(rnd).multiplyScalar(o.size * (0.35 + 0.65 * rnd())); p.y = Math.abs(p.y) * 0.72 + o.size * 0.22;
    const sz = o.size * (0.72 + 0.48 * rnd()); const nrm = V(p.x, p.y - o.size * 0.35, p.z).normalize().lerp(UP, 0.3).normalize();
    const ao = 0.45 + 0.58 * clamp(p.y / (o.size * 1.15));
    leaf.tuft3D(p, sz, nrm, [ao, ao, ao], rnd, o.lod === 0 ? 2 : 1, 0.14);
  }
  if (o.lod === 0) for (let i = 0; i < 4; i++) { const a = rnd() * 6.28; bark.tube([V(0, -0.3, 0), V(Math.cos(a) * o.size * 0.32, o.size * 0.42, Math.sin(a) * o.size * 0.32)], [0.032, 0.012], 4, 1, 1, () => 0.7); }
  return { bark: bark.build(), leaf: leaf.build(), r: 0 };
}
function fernPlant(rnd: () => number, o: { n: number; len: number; w: number; lod: number; lift: number }): Built {
  const leaf = new GB(); const n = o.lod === 0 ? o.n : Math.ceil(o.n / 2);
  for (let i = 0; i < n; i++) {
    const az = i * 2.4 + rnd() * 0.5, len = o.len * (0.7 + 0.5 * rnd()), dir = V(Math.cos(az), 0, Math.sin(az)), pts: V3[] = [], hw: number[] = [];
    const ks = o.lod === 0 ? 4 : 2, e0 = 0.35 + rnd() * 0.5;
    for (let k = 0; k <= ks; k++) { const s = k / ks; pts.push(V(dir.x * s * len * 0.95, 0.04 + o.lift + s * len * Math.sin(e0) - s * s * len * 0.75 * (0.5 + e0), dir.z * s * len * 0.95)); hw.push(o.w * len * (1 - 0.25 * s)); }
    const perp = V().crossVectors(dir, UP).normalize();
    leaf.strip(pts, hw, perp, () => V(0, 1, 0).addScaledVector(dir, 0.2).normalize(), (k) => { const c = 0.6 + 0.4 * (k / ks); return [c, c, c]; }, 0.25);
  }
  return { bark: null, leaf: leaf.build(), r: 0 };
}
function grassPlant(rnd: () => number, o: { h: number; lod: number; blades?: number }): Built {
  const leaf = new GB(); const n = o.lod === 0 ? (o.blades ?? 5) : Math.ceil((o.blades ?? 5) * 0.6);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + rnd() * 0.3, w = o.h * (0.55 + 0.4 * rnd()), ax = V(Math.cos(a) * w / 2, 0, Math.sin(a) * w / 2);
    leaf.quad(V((rnd() - 0.5) * 0.2, o.h / 2, (rnd() - 0.5) * 0.2), ax, V(0, o.h / 2, 0), V(0, 1, 0).add(V(rnd() - 0.5, 0, rnd() - 0.5).multiplyScalar(0.3)).normalize(), [0.75, 0.75, 0.75]);
  }
  return { bark: null, leaf: leaf.build(), r: 0 };
}
function bananaPlant(rnd: () => number, o: { lod: number }): Built {
  const leaf = new GB(), bark = new GB(); const n = o.lod === 0 ? 7 : 4;
  bark.tube([V(0, -0.1, 0), V(0, 0.8, 0), V(0, 1.4, 0)], [0.1, 0.08, 0.05], 6, 1, 1, () => 0.8, false, [0.5, 0.8, 0.4]);
  for (let i = 0; i < n; i++) {
    const az = i * 2.4 + rnd() * 0.4, L = 2.4 + rnd() * 1.1, dir = V(Math.cos(az), 0, Math.sin(az)), pts: V3[] = [], hw: number[] = [];
    for (let k = 0; k <= 4; k++) { const s = k / 4; pts.push(V(dir.x * s * L * 0.85, 1.2 + s * L * 0.6 - s * s * L * 0.85, dir.z * s * L * 0.85)); hw.push(0.55 + 0.05 * Math.sin(s * 3)); }
    const perp = V().crossVectors(dir, UP).normalize();
    leaf.strip(pts, hw, perp, () => V(0, 1, 0).addScaledVector(dir, 0.3).normalize(), (k) => { const c = 0.65 + 0.35 * (k / 4); return [c, c, c]; }, 0.2);
  }
  return { bark: bark.build(), leaf: leaf.build(), r: 0.15 };
}
function logObj(rnd: () => number, o: { len: number; R: number; lod: number }): Built {
  const bark = new GB(); const seg = o.lod === 0 ? 8 : 3; const pts: V3[] = [], rr: number[] = [];
  const sag = (rnd() - 0.5) * 0.25;
  for (let i = 0; i <= seg; i++) { const t = i / seg; pts.push(V(-o.len / 2 + t * o.len, o.R * 0.55 + Math.sin(t * Math.PI) * sag, Math.sin(t * 3) * 0.1)); rr.push(o.R * (1.15 - 0.3 * t)); }
  bark.tube(pts, rr, o.lod === 0 ? 12 : 6, Math.max(2, Math.round(o.R * 6)), 1.8, () => 0.8, true);
  if (o.lod === 0) {
    for (let i = 0; i < 4; i++) { const t = 0.2 + 0.7 * rnd(), p = pts[Math.round(t * seg)], a = rnd() * 6.28; bark.tube([V(p.x, p.y, p.z), V(p.x + 0.1, p.y + Math.sin(a) * 0.5 + 0.1, p.z + Math.cos(a) * 0.5)], [o.R * 0.2, o.R * 0.07], 5, 1, 1, () => 0.8); }
    for (let i = 0; i < 4; i++) { const a = rnd() * 6.28; bark.tube([V(-o.len / 2 + 0.3, o.R * 0.7, 0), V(-o.len / 2 - 0.2, o.R * 0.7 + Math.sin(a) * o.R * 1.2, Math.cos(a) * o.R * 1.2), V(-o.len / 2 - 0.4, o.R * 0.3 + Math.sin(a) * o.R * 2, Math.cos(a) * o.R * 2)], [o.R * 0.3, o.R * 0.2, o.R * 0.08], 5, 1, 1.5, () => 0.6); }
  }
  return { bark: bark.build(), leaf: null, r: o.R };
}
function stumpObj(rnd: () => number, o: { R: number; lod: number }): Built {
  const bark = new GB(); const h = o.R * (1.2 + rnd() * 1.5);
  const pts = [V(0, -0.3, 0), V(0, h * 0.3, 0), V(0.05, h, 0.03)]; const rr = [o.R * 1.5, o.R * 1.0, o.R * 0.85];
  bark.tube(pts, rr, o.lod === 0 ? 12 : 6, Math.max(2, Math.round(o.R * 6)), 1.5, () => 0.8, true);
  return { bark: bark.build(), leaf: null, r: o.R };
}

// ═════════════ Sub-bosque: cogumelos, flores, musgo, folhas secas, galhos caídos ═════════════
function mushroomPlant(rnd: () => number, o: { lod: number }): Built {
  const leaf = new GB(); const n = 3 + Math.floor(rnd() * 5);
  const caps = [[0.5, 0.34, 0.2], [0.78, 0.7, 0.55], [0.62, 0.45, 0.22], [0.56, 0.2, 0.14]];
  const sd = o.lod === 0 ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28, dd = rnd() * 0.3, h = 0.06 + rnd() * 0.13, cr = 0.035 + rnd() * 0.07, cx = Math.cos(a) * dd, cz = Math.sin(a) * dd, ln = (rnd() - 0.5) * 0.05;
    leaf.tube([V(cx, -0.02, cz), V(cx + ln, h * 0.5, cz), V(cx + ln * 2, h, cz)], [cr * 0.4, cr * 0.3, cr * 0.28], sd, 1, 1, () => 1, false, [0.84, 0.8, 0.68]);
    const cc = caps[rnd() < 0.15 ? 3 : Math.floor(rnd() * 3)];
    leaf.tube([V(cx + ln * 2, h * 0.9, cz), V(cx + ln * 2, h * 1.04, cz), V(cx + ln * 2, h * 1.22, cz)], [cr * 0.55, cr * 1.0, cr * 0.3], sd, 1, 1, (t) => 0.8 + 0.2 * t, true, cc);
  }
  return { bark: null, leaf: leaf.build(), r: 0 };
}
function flowerPlant(rnd: () => number, o: { lod: number; col: number[]; n: number }): Built {
  const leaf = new GB(); const n = o.lod === 0 ? o.n : Math.ceil(o.n * 0.6);
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28, dd = rnd() * 0.35, h = 0.22 + rnd() * 0.3, x = Math.cos(a) * dd, z = Math.sin(a) * dd, bx = (rnd() - 0.5) * 0.12, bz = (rnd() - 0.5) * 0.12, pr = 0.028 + rnd() * 0.03;
    leaf.tube([V(x, -0.02, z), V(x + bx * 0.5, h * 0.5, z + bz * 0.5), V(x + bx, h, z + bz)], [0.009, 0.007, 0.006], 4, 1, 1, () => 1, false, [0.3, 0.5, 0.2]);
    leaf.tube([V(x + bx, h - 0.004, z + bz), V(x + bx, h + 0.016, z + bz)], [pr, pr * 0.7], 7, 1, 1, () => 1, true, o.col);
    leaf.tube([V(x + bx, h + 0.012, z + bz), V(x + bx, h + 0.03, z + bz)], [pr * 0.35, pr * 0.2], 5, 1, 1, () => 1, true, [0.9, 0.75, 0.2]);
  }
  return { bark: null, leaf: leaf.build(), r: 0 };
}
function mossMound(rnd: () => number, o: { lod: number }): Built {
  const leaf = new GB(); const n = 4 + Math.floor(rnd() * 4), sd = o.lod === 0 ? 8 : 5;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28, dd = rnd() * 0.45, r = 0.12 + rnd() * 0.26, x = Math.cos(a) * dd, z = Math.sin(a) * dd, k = 0.8 + 0.4 * rnd(), hh = r * (0.5 + 0.3 * rnd());
    leaf.tube([V(x, -0.05, z), V(x, hh * 0.55, z), V(x, hh, z)], [r * 0.95, r * 0.8, r * 0.28], sd, 1, 1, (t) => 0.55 + 0.45 * t, true, [0.2 * k, 0.32 * k, 0.1 * k]);
  }
  return { bark: null, leaf: leaf.build(), r: 0 };
}
function litterPatch(rnd: () => number, o: { lod: number }): Built {
  const leaf = new GB(); const n = o.lod === 0 ? 9 : 5;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28, dd = Math.sqrt(rnd()) * 0.8, s = 0.28 + rnd() * 0.35, th = rnd() * 6.28, sh = 0.62 + 0.4 * rnd();
    leaf.quad(V(Math.cos(a) * dd, 0.02 + i * 0.003, Math.sin(a) * dd), V(Math.cos(th) * s, 0, Math.sin(th) * s), V(-Math.sin(th) * s, 0, Math.cos(th) * s), UP, [sh, sh, sh]);
  }
  return { bark: null, leaf: leaf.build(), r: 0 };
}
function branchObj(rnd: () => number, o: { len: number; R: number; lod: number }): Built {
  const bark = new GB(); const seg = o.lod === 0 ? 6 : 3; const pts: V3[] = [], rr: number[] = []; const bend = (rnd() - 0.5) * 0.6;
  for (let i = 0; i <= seg; i++) { const t = i / seg; pts.push(V(-o.len / 2 + t * o.len, o.R * 0.7 + Math.sin(t * 3 + 1) * 0.06, Math.sin(t * Math.PI) * bend)); rr.push(o.R * (1 - 0.65 * t)); }
  bark.tube(pts, rr, o.lod === 0 ? 6 : 4, 2, 2, () => 0.85, true);
  if (o.lod === 0) for (let i = 0; i < 4; i++) {
    const t = 0.15 + 0.7 * rnd(), p = pts[Math.round(t * seg)], a = (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.7), L = o.len * (0.14 + 0.16 * rnd());
    bark.tube([V(p.x, p.y, p.z), V(p.x + Math.cos(a) * L * 0.5, p.y + 0.08 + rnd() * 0.1, p.z + Math.sin(a) * L), V(p.x + Math.cos(a) * L, p.y + 0.14 + rnd() * 0.15, p.z + Math.sin(a) * L * 1.5)], [o.R * 0.4, o.R * 0.25, o.R * 0.08], 4, 1, 1, () => 0.8);
  }
  return { bark: bark.build(), leaf: null, r: o.R };
}

// ═════════════ Rochas (deslocamento 3D + cortes planos, UV por projeção) ═════════════
function rockGeo(seed: number, detail: number): THREE.BufferGeometry {
  const N = new Noise(seed); const g = new THREE.IcosahedronGeometry(1, detail); const p = g.attributes.position;
  const planes = Array.from({ length: 4 }, (_, i) => { const a = (i / 4) * 6.28 + seed, e = (Math.sin(seed * 3 + i) * 0.5 + 0.1); return { n: V(Math.cos(a), e, Math.sin(a)).normalize(), d: 0.62 + 0.18 * Math.sin(seed + i * 5) }; });
  const v = V();
  const sx = 1 + 0.3 * Math.sin(seed), sz = 1 + 0.25 * Math.cos(seed * 2);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const f = 1.1;
    const n = N.n2(v.x * f + v.z * 1.7, v.y * f + v.x * 2.1) * 0.5 + N.n2(v.x * 3 + 11, v.z * 3 + v.y * 3) * 0.28 + N.n2(v.y * 7 + v.x * 5, v.z * 7) * 0.1;
    const rg = 1 - Math.abs(N.n2(v.x * 2.6 + 3, v.y * 2.6 + v.z * 2)); v.multiplyScalar(0.82 + n * 0.55 + rg * 0.12);
    for (const pl of planes) { const dd = v.dot(pl.n) - pl.d; if (dd > 0) v.addScaledVector(pl.n, -dd * 0.85); }
    v.x *= sx; v.z *= sz; v.y = Math.max(v.y * 0.75, -0.45);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const uv = new Float32Array(p.count * 2), nn = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(nn.getX(i)), ny = Math.abs(nn.getY(i)), nz = Math.abs(nn.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ny >= nx && ny >= nz) { uv[i * 2] = x; uv[i * 2 + 1] = z; } else if (nx >= nz) { uv[i * 2] = z; uv[i * 2 + 1] = y; } else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
    uv[i * 2] *= 0.5; uv[i * 2 + 1] *= 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const cols = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const sh = 0.55 + 0.45 * clamp((p.getY(i) + 0.45) / 1.0); cols.set([sh, sh, sh], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

// ═════════════ Espécies, materiais e instanciamento ═════════════
interface Variant { lods: Built[] }
interface Species { tintBark?: boolean; key: string; variants: Variant[]; bark?: THREE.Material; leaf?: THREE.Material; lod0: number; far: number; shadow: number; top?: number }
export interface Placement { x: number; y: number; z: number; s: number; ry: number; v: number; tint: THREE.Color; barkTint?: THREE.Color; lean?: V3; leanA?: number; tiltX?: number; tiltZ?: number }
export interface Collider { x: number; z: number; r: number; soft?: boolean }

function translucent(m: THREE.Material) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.uSunColT = SKY_U.uSunCol; sh.uniforms.uSunDirT = G.uSunDir;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunColT; uniform vec3 uSunDirT;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 sunV=normalize((viewMatrix*vec4(uSunDirT,0.0)).xyz); float tr=pow(max(0.0,-dot(normalize(vViewPosition),sunV)),3.0); totalEmissiveRadiance+=diffuseColor.rgb*uSunColT*(0.03+0.35*tr); }`);
  };
  const base = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (base ? base() : '') + '|trans';
}

class Foliage {
  root = new THREE.Group();
  groups: { g0: THREE.Group; g1: THREE.Group; cx: number; cz: number; r: number; sphere: THREE.Sphere; sp: Species; sh: boolean; topY: number; occ: number; id: number }[] = [];
  total = 0; tick = 0; hidden = 0; shown = 0;
  add(sp: Species, pl: Placement[]) {
    const B = new Map<number, Placement[]>();
    const cell = sp.far > 160 ? 150 : 75;
    for (const p of pl) { const k = Math.floor(p.x / cell) * 10000 + Math.floor(p.z / cell); const a = B.get(k); if (a) a.push(p); else B.set(k, [p]); }
    const d = new THREE.Object3D(); const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = V(), col = new THREE.Color();
    B.forEach((items) => {
      const g0 = new THREE.Group(), g1 = new THREE.Group(); let mx = 1e9, Mx = -1e9, mz = 1e9, Mz = -1e9, my = 1e9, My = -1e9;
      items.forEach((p) => { mx = Math.min(mx, p.x); Mx = Math.max(Mx, p.x); mz = Math.min(mz, p.z); Mz = Math.max(Mz, p.z); my = Math.min(my, p.y); My = Math.max(My, p.y); });
      const cx = (mx + Mx) / 2, cz = (mz + Mz) / 2, r = Math.hypot(Mx - mx, Mz - mz) / 2 + 20;
      const hSpan = (sp.top ?? 4) * 1.25;
      const sphere = new THREE.Sphere(new THREE.Vector3(cx, (my + My + hSpan) * 0.5, cz), Math.hypot(Mx - mx, My + hSpan - my, Mz - mz) * 0.5 + 16);
      sp.variants.forEach((vr, vi) => {
        const it = items.filter((p) => p.v === vi); if (!it.length) return;
        vr.lods.forEach((b, li) => {
          for (const kind of ['bark', 'leaf'] as const) {
            const geo = b[kind], mat = sp[kind]; if (!geo || !mat) continue;
            const im = new THREE.InstancedMesh(geo, mat, it.length);
            it.forEach((p, i) => {
              q.setFromAxisAngle(UP, p.ry);
              if (p.lean) { ax.copy(UP).cross(p.lean).normalize(); q2.setFromAxisAngle(ax, p.leanA ?? 0.2); q.premultiply(q2); }
              else if (p.tiltX || p.tiltZ) { q2.setFromEuler(new THREE.Euler(p.tiltX ?? 0, 0, p.tiltZ ?? 0)); q.premultiply(q2); }
              d.position.set(p.x, p.y, p.z); d.quaternion.copy(q); d.scale.set(p.s, p.s * (0.96 + 0.08 * ((i * 7) % 5) / 5), p.s); d.updateMatrix();
              im.setMatrixAt(i, d.matrix);
              if (kind === 'leaf' || sp.tintBark) { col.copy(kind === 'bark' ? (p.barkTint ?? p.tint) : p.tint); im.setColorAt(i, col); }
            });
            im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
            im.computeBoundingSphere(); im.castShadow = false; im.receiveShadow = true; (li === 0 ? g0 : g1).add(im);
          }
        });
      });
      this.root.add(g0, g1); g1.visible = false; this.total += items.length;
      this.groups.push({ g0, g1, cx, cz, r, sphere, sp, sh: false, topY: My + (sp.top ?? 0) * 1.0, occ: 0, id: this.groups.length });
    });
  }
  /**
   * Culling 3D por frustum da câmera + oclusão por relevo: renderiza apenas células dentro do campo de visão
   * e não bloqueadas pelo terreno (inclusive na passagem de sombras).
   */
  update(cam: V3, frustum?: THREE.Frustum, blocked?: (cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) => boolean) {
    this.tick++; let hid = 0, vis0 = 0;
    for (const g of this.groups) {
      const dx = cam.x - g.cx, dz = cam.z - g.cz;
      const d = Math.hypot(dx, dz) - g.r;
      let vis = d < g.sp.far;
      if (vis && frustum && d > 18 && !frustum.intersectsSphere(g.sphere)) { vis = false; hid++; }
      const near = vis && d < g.sp.lod0;
      if (vis && blocked && d > 65 && g.sp.top) {
        if ((this.tick + g.id) % 6 === 0) {
          const k = g.r * 0.55; let all = true;
          for (const [ox, oz] of [[0, 0], [k, 0], [-k, 0], [0, k], [0, -k]]) if (!blocked(cam.x, cam.y, cam.z, g.cx + ox, g.topY, g.cz + oz)) { all = false; break; }
          g.occ = all ? Math.min(g.occ + 1, 3) : 0;
        }
        if (g.occ >= 2) { vis = false; hid++; }
      } else g.occ = 0;
      if (vis) vis0++;
      const hasL1 = g.g1.children.length > 0;
      g.g0.visible = vis && (near || !hasL1); g.g1.visible = vis && !near && hasL1;
      const shMax = Math.min(g.sp.shadow, 64);
      const sh = near && shMax > 0 && d < shMax && Math.abs(dx) < 80 && Math.abs(dz) < 80;
      if (sh !== g.sh) { g.sh = sh; for (const c of g.g0.children) c.castShadow = sh; }
    }
    this.hidden = hid; this.shown = vis0;
  }
}

const PAL = {
  oak: ['#385a24', '#476e2c', '#567f34', '#3f6327'], jungle: ['#226425', '#308531', '#429636', '#1e5422'], tropMid: ['#35882e', '#46a839', '#5cb840'],
  yellow: ['#e8c33a', '#f0d050', '#d9a824'], orange: ['#e07a1f', '#d9631a', '#f09030'], red: ['#b3261c', '#c8341f', '#a01c18'], brown: ['#8a5a2a', '#a06a30', '#6e4a24'],
  pine: ['#26472a', '#325a34', '#1f3c23', '#3e6941'], palm: ['#3e842c', '#4e9935', '#317228'], bush: ['#34682b', '#447a34', '#548b3a'], bushA: ['#b8561c', '#c98a2a', '#8a5a2a'],
  dry: ['#8a8452', '#9a9060', '#6d6a40'], snowB: ['#dfe8ee', '#c4d2d8', '#8fa59a'], fern: ['#2d6a2a', '#3f8030', '#2a5a28'], banana: ['#2e7d32'],
  grass: ['#476a26', '#57772d', '#385a1d'], oakLight: ['#3e6326', '#4f762d', '#628836'], olive: ['#58682e', '#697734', '#4a5726'], acacia: ['#7a8a3a', '#8c9a46', '#66783a'], birch: ['#7fa63a', '#98b845', '#6a9632'], grassTall: ['#55702a', '#6a8434', '#42601f'], grassWild: ['#72803a', '#859044', '#5c6d31'], fernA: ['#8a6a2a', '#a07a30', '#6a5a24'], grassD: ['#b8a860', '#a89850', '#c8b870'], grassA: ['#a88a3a', '#9a7a30', '#c09a48'], coastB: ['#3a7a34', '#4e8a3a', '#2f6a2c'],
};

export function buildVegetation(def: TrackDef, terrain: Terrain, road: Road, rnd: () => number, q: number, fogFar: number) {
  const fol = new Foliage(); const colliders: Collider[] = [];
  const S = road.samples, bio = def.biome;
  const noiseC = new Noise(def.seed + 77);
  const halfNominal = def.width / 2 + def.shoulder;
  const natK = bio === 'snow' ? 0.15 : bio === 'autumn' ? 0.5 : 1;
  const nat = (hex: string) => { const c = new THREE.Color(hex), h = { h: 0, s: 0, l: 0 }; c.getHSL(h); h.s *= 1 - 0.24 * natK; h.l *= 1 - 0.07 * natK; if (h.h > 0.17 && h.h < 0.42) h.h = h.h * 0.94 + 0.012; c.setHSL(h.h, h.s, h.l); return '#' + c.getHexString(); };
  const leafMat = (kind: LeafKind, pal0: string[], o: { snow?: boolean; sway?: number; flutter?: number; rough?: number; alpha?: number; tr?: boolean } = {}) => {
    const pal = pal0.map(nat);
    const maps = getLeafMaps(kind, pal, { snow: o.snow, seed: Math.floor(rnd() * 3) });
    const m = new THREE.MeshStandardMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      alphaTest: o.alpha ?? 0.36,
      vertexColors: true,
      roughness: o.rough ?? 0.78,
      metalness: 0,
      envMapIntensity: 0.42,
      alphaToCoverage: true,
    });
    addWind(m, o.sway ?? 0.0005, o.flutter ?? 0.03); if (o.tr !== false) translucent(m); return m;
  };
  const mossK = ({ mudForest: 0.75, jungle: 0.65, pine: 0.4, autumn: 0.28, coast: 0.1, snow: 0, desert: 0, urban: 0.1 } as Record<string, number>)[bio] ?? 0;
  const barkMat = (name: string, sway: number) => {
    const m = makeStd(name, { vertexColors: true, normalScale: 3.1, color: 0xbeb4a6, rough: 0.94, envI: 0.45 }); addWind(m, sway, 0);
    // musgo na base do tronco e em manchas irregulares (altura do objeto + ruído do próprio tronco)
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.(sh, r);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMossP;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING
          // Reamostragem estável por exemplar: casca sem o mesmo alinhamento de textura em toda a floresta.
          float barkSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898,78.233))) * 43758.5453);
          vec2 barkScale = vec2(0.90 + 0.20 * barkSeed, 0.92 + 0.16 * fract(barkSeed * 7.13));
          vec2 barkOffset = vec2(fract(barkSeed * 13.17), fract(barkSeed * 29.31));
          #ifdef USE_MAP
            vMapUv = vMapUv * barkScale + barkOffset;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = vNormalMapUv * barkScale + barkOffset;
          #endif
        #endif`)
        .replace('#include <project_vertex>', '#include <project_vertex>\nvMossP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMossP;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        { float mn = sin(vMossP.x*7.0+vMossP.z*5.0+vMossP.y*1.3)*0.5+sin(vMossP.z*13.0-vMossP.x*9.0+vMossP.y*2.1)*0.3;
          float mo = smoothstep(2.4+mn*1.4, 0.0, vMossP.y) * ${mossK.toFixed(2)};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04,0.062,0.024)*(0.8+0.5*mn), clamp(mo,0.0,0.82)); }`);
    };
    const bk = m.customProgramCacheKey?.bind(m); m.customProgramCacheKey = () => (bk ? bk() : '') + '|moss' + mossK;
    return m;
  };
  let curSeed = 1; let spN = 0;
  const mkSpecies = (key: string, nv: number, make: (i: number, lod: number) => Built, mats: { bark?: THREE.Material; leaf?: THREE.Material }, lod0: number, far: number, shadow: number): Species => withTop({
    key, variants: (() => {
      // variantes extras reutilizam o "molde" (i % nv) com outra semente: diversidade real sem repetir a mesma árvore
      const mult = q < 0.5 ? 1 : q < 0.8 ? 2 : 3, n = Math.min(nv * mult, q < 0.5 ? nv : q < 0.8 ? 4 : q < 0.95 ? 5 : 7); spN++;
      return Array.from({ length: n }, (_, i) => { curSeed = (def.seed * 977 + spN * 7919 + i * 104729) >>> 0; return { lods: [make(i % nv, 0), make(i % nv, 1)] }; });
    })(), bark: mats.bark, leaf: mats.leaf, tintBark: true, lod0, far, shadow,
  });
  // altura máxima (para o teste de oclusão por relevo)
  const withTop = (sp: Species): Species => {
    let t = 0;
    for (const v of sp.variants) for (const g of [v.lods[0].bark, v.lods[0].leaf]) { if (!g) continue; g.computeBoundingBox(); t = Math.max(t, g.boundingBox!.max.y); }
    sp.top = t * 1.45 + 1; return sp;
  };
  const treeFar = Math.min(fogFar, 380), ugFar = 65;
  const SP: Record<string, Species> = {};
  const seedRnd = () => mulberry32(curSeed);

  const oakBark = () => barkMat('barkOak', 0.0005), ashBark = () => barkMat('barkAsh', 0.0005), mossBark = () => barkMat('barkMoss', 0.0005), birchBark = () => barkMat('barkBirch', 0.0005), redBark = () => barkMat('barkRed', 0.0004), pineBark = () => barkMat('barkPine', 0.0004);
  switch (bio) {
    case 'mudForest':
      SP.tree = mkSpecies('oak', 3, (i, l) => broadTree(seedRnd(), { H: 20 + i * 2.5, R: 0.52 + i * 0.07, crown: 8 + i * 0.6, nb: 8, cards: 120, csize: 3.8, lod: l, shape: (['round', 'spread', 'ovoid'] as Shape[])[i], fork: i === 1 }), { bark: oakBark(), leaf: leafMat('broad', PAL.oak) }, 50, treeFar, 64);
      SP.sapling = mkSpecies('sap', 2, (i, l) => broadTree(seedRnd(), { H: 6 + i * 1.5, R: 0.14, crown: 2.8, nb: 5, cards: 40, csize: 1.9, lod: l }), { bark: mossBark(), leaf: leafMat('broad', PAL.oak) }, 35, 190, 0);
      break;
    case 'jungle':
      SP.tree = mkSpecies('giant', 3, (i, l) => broadTree(seedRnd(), { H: 32 + i * 4, R: 1.0 + i * 0.15, crown: 11, nb: 8, cards: 150, csize: 6, lod: l, buttress: true, lianas: true, shape: (['round', 'umbrella', 'ovoid'] as Shape[])[i] }), { bark: barkMat('barkTrop', 0.0003), leaf: leafMat('broad', PAL.jungle, { sway: 0.0003 }) }, 52, treeFar, 64);
      SP.mid = mkSpecies('mid', 3, (i, l) => broadTree(seedRnd(), { H: 14 + i * 3, R: 0.3 + i * 0.05, crown: 5.5, nb: 6, cards: 80, csize: 3.2, lod: l, lianas: true, shape: (['ovoid', 'round', 'spread'] as Shape[])[i] }), { bark: barkMat('barkMoss', 0.0006), leaf: leafMat('broad', PAL.tropMid) }, 42, 270, 48);
      SP.palm = mkSpecies('palm', 3, (i, l) => palmTree(seedRnd(), { H: 8 + i * 3, lod: l }), { bark: barkMat('barkPalm', 0.0014), leaf: leafMat('frond', PAL.palm, { sway: 0.0004, flutter: 0.05, rough: 0.5 }) }, 45, 280, 48);
      SP.banana = mkSpecies('banana', 2, (_, l) => bananaPlant(seedRnd(), { lod: l }), { bark: barkMat('barkTrop', 0.01), leaf: leafMat('banana', PAL.banana, { sway: 0.02, flutter: 0.04, rough: 0.35, alpha: 0.4 }) }, 28, ugFar + 15, 0);
      break;
    case 'pine': case 'snow': {
      const snow = bio === 'snow';
      SP.tree = mkSpecies('pine', 3, (i, l) => pineTree(seedRnd(), { H: 22 + i * 5.5, R: 0.45 + i * 0.08, lod: l, slim: [0.85, 1.05, 1.25][i], bare: [0.22, 0.36, 0.48][i], lean: [0.01, 0.02, 0.032][i] }), { bark: pineBark(), leaf: leafMat('needle', PAL.pine, { snow, sway: 0.0003, flutter: 0.0 }) }, 50, treeFar, 64);
      SP.sapling = mkSpecies('pineS', 2, (i, l) => pineTree(seedRnd(), { H: 7 + i * 3, R: 0.16, lod: l, bare: 0.08, slim: 1.1 }), { bark: redBark(), leaf: leafMat('needle', PAL.pine, { snow, sway: 0.002, flutter: 0 }) }, 35, 190, 0);
      break;
    }
    case 'autumn': {
      const mk = (pal: string[], bk: THREE.Material) => mkSpecies('aut', 2, (i, l) => broadTree(seedRnd(), { H: 18 + i * 3, R: 0.5 + i * 0.08, crown: 8 + i, nb: 8, cards: 120, csize: 3.8, lod: l, shape: i ? 'spread' : 'round', fork: i === 1 }), { bark: bk, leaf: leafMat('broad', pal) }, 50, treeFar, 64);
      SP.tree = mk(PAL.yellow, birchBark()); SP.tree2 = mk(PAL.orange, oakBark()); SP.tree3 = mk(PAL.red, redBark()); SP.tree4 = mk(PAL.brown, ashBark());
      SP.sapling = mkSpecies('sap', 2, (i, l) => broadTree(seedRnd(), { H: 6 + i * 1.5, R: 0.14, crown: 2.8, nb: 5, cards: 40, csize: 1.9, lod: l }), { bark: mossBark(), leaf: leafMat('broad', PAL.orange) }, 35, 190, 0);
      break;
    }
    case 'coast':
      SP.palm = mkSpecies('palm', 4, (i, l) => palmTree(seedRnd(), { H: 8 + i * 2.5, lod: l }), { bark: barkMat('barkPalm', 0.0016), leaf: leafMat('frond', PAL.palm, { sway: 0.0005, flutter: 0.06, rough: 0.5 }) }, 48, 360, 52);
      SP.tree = mkSpecies('tropical', 3, (i, l) => broadTree(seedRnd(), { H: 12 + i * 3, R: 0.32 + i * 0.05, crown: 5.5, nb: 6, cards: 80, csize: 3.4, lod: l, shape: (['spread', 'round', 'umbrella'] as Shape[])[i] }), { bark: barkMat('barkTrop', 0.0007), leaf: leafMat('broad', PAL.coastB) }, 45, 320, 52);
      SP.banana = mkSpecies('banana', 2, (_, l) => bananaPlant(seedRnd(), { lod: l }), { bark: barkMat('barkTrop', 0.01), leaf: leafMat('banana', PAL.banana, { sway: 0.02, flutter: 0.05, rough: 0.35 }) }, 28, ugFar + 15, 0);
      break;
    case 'urban':
      SP.tree = mkSpecies('oak', 2, (i, l) => broadTree(seedRnd(), { H: 10 + i * 3, R: 0.3 + i * 0.05, crown: 5, nb: 6, cards: 70, csize: 3, lod: l }), { bark: ashBark(), leaf: leafMat('broad', PAL.bush) }, 45, 340, 52);
      break;
    case 'desert': break;
  }
  const bushPal = { mudForest: PAL.bush, jungle: PAL.jungle, pine: PAL.bush, autumn: PAL.bushA, desert: PAL.dry, snow: PAL.snowB, coast: PAL.coastB, urban: PAL.bush }[bio];
  SP.bush = mkSpecies('bush', 3, (i, l) => bushPlant(seedRnd(), { size: bio === 'desert' ? 0.9 + i * 0.3 : 1.1 + i * 0.4, lod: l, n: 16 }), { bark: barkMat('barkOak', 0.006), leaf: leafMat('bush', bushPal, { sway: 0.012, flutter: 0.03, alpha: 0.45 }) }, 26, ugFar, 0);
  if (bio === 'mudForest' || bio === 'jungle') SP.fern = mkSpecies('fern', 3, (_, l) => fernPlant(seedRnd(), { n: 10, len: 1.1, w: 0.2, lod: l, lift: 0.05 }), { leaf: leafMat('fern', PAL.fern, { sway: 0.015, flutter: 0.02, alpha: 0.44 }) }, 22, ugFar, 0);
  const gp = { mudForest: PAL.grass, jungle: PAL.grass, pine: PAL.grass, autumn: PAL.grassA, desert: PAL.grassD, snow: PAL.grassD, coast: PAL.grassD, urban: PAL.grassD }[bio];
  if (bio !== 'snow') SP.grass = mkSpecies('grass', 3, (i, l) => grassPlant(seedRnd(), { h: 0.7 + i * 0.25, lod: l }), { leaf: leafMat('grass', gp, { sway: 0.03, flutter: 0.0, alpha: 0.42, tr: false }) }, 20, ugFar - 10, 0);
  if (bio === 'mudForest' || bio === 'autumn' || bio === 'pine') {
    SP.log = mkSpecies('log', 3, (i, l) => logObj(seedRnd(), { len: 5 + i * 2.5, R: 0.32 + i * 0.1, lod: l }), { bark: barkMat(bio === 'pine' ? 'barkPine' : 'barkOak', 0) }, 45, 220, 45);
    SP.stump = mkSpecies('stump', 2, (i, l) => stumpObj(seedRnd(), { R: 0.35 + i * 0.15, lod: l }), { bark: barkMat('barkOak', 0) }, 35, 190, 0);
  }
  // rochas
  const rockName = bio === 'desert' ? 'rockStrata' : 'rock';
  const rockMat = () => { const m = makeStd(rockName, { vertexColors: true, normalScale: 1.5 }); return m; };
  const rockSpecies = (key: string, scaleDetail: number) => ({
    key, variants: [1, 2, 3, 4].map((i) => ({ lods: [{ bark: rockGeo(def.seed + i * 13 + (key === 'rockL' ? 5 : 0), scaleDetail), leaf: null, r: 1 }, { bark: rockGeo(def.seed + i * 13 + (key === 'rockL' ? 5 : 0), Math.max(1, scaleDetail - 2)), leaf: null, r: 1 }] })),
    tintBark: true, bark: rockMat(), lod0: key === 'rockL' ? 220 : 55, far: key === 'rockS' ? 130 : key === 'rockM' ? 320 : 800, shadow: key === 'rockS' ? 0 : 52,
  } as Species);
  SP.rockS = rockSpecies('rockS', 3); SP.rockM = rockSpecies('rockM', 3); SP.rockL = rockSpecies('rockL', 4);

  // ───── Agente 01: espécies extras (variedade de silhuetas, capim alto, arbustos secundários, árvores mortas) ─────
  const st = STYLES[bio];
  {
    const tallPal = { mudForest: PAL.grassTall, jungle: PAL.grassTall, pine: PAL.grassWild, autumn: PAL.grassA, desert: PAL.grassD, snow: PAL.grassD, coast: PAL.grassD, urban: PAL.grassD }[bio];
    if (bio !== 'snow') SP.tall = mkSpecies('tall', 3, (i, l) => grassPlant(seedRnd(), { h: 1.15 + i * 0.38, lod: l, blades: 8 }), { leaf: leafMat('grass', tallPal, { sway: 0.05, flutter: 0, alpha: 0.42, tr: false }) }, 20, ugFar, 0);
    const bush2Pal = { mudForest: PAL.olive, jungle: PAL.tropMid, pine: PAL.olive, autumn: PAL.brown, desert: PAL.dry, snow: PAL.snowB, coast: PAL.olive, urban: PAL.olive }[bio];
    SP.bush2 = mkSpecies('bush2', 3, (i, l) => bushPlant(seedRnd(), { size: bio === 'desert' ? 0.6 + i * 0.25 : 1.6 + i * 0.5, lod: l, n: 18 }), { bark: barkMat('barkOak', 0.006), leaf: leafMat('bush', bush2Pal, { sway: 0.01, flutter: 0.03, alpha: 0.45 }) }, 28, ugFar + 5, 0);
    if ((bio === 'autumn' || bio === 'pine') && !SP.fern) SP.fern = mkSpecies('fern', 3, (_, l) => fernPlant(seedRnd(), { n: 10, len: 1.05, w: 0.2, lod: l, lift: 0.05 }), { leaf: leafMat('fern', bio === 'pine' ? PAL.fern : PAL.fernA, { sway: 0.015, flutter: 0.02, alpha: 0.44 }) }, 22, ugFar, 0);
    if (bio === 'mudForest') SP.tree2 = mkSpecies('beech', 3, (i, l) => broadTree(seedRnd(), { H: 26 + i * 3, R: 0.4 + i * 0.05, crown: 6 + i * 0.4, nb: 8, cards: 130, csize: 3.0, lod: l, shape: 'columnar' }), { bark: ashBark(), leaf: leafMat('broad', PAL.oakLight) }, 50, treeFar, 64);
    if (bio === 'jungle') SP.tree2 = mkSpecies('fig', 3, (i, l) => broadTree(seedRnd(), { H: 22 + i * 3, R: 0.6 + i * 0.06, crown: 9, nb: 7, cards: 120, csize: 4.4, lod: l, shape: 'umbrella', lianas: true, buttress: true }), { bark: barkMat('barkRed', 0.0004), leaf: leafMat('broad', PAL.tropMid, { sway: 0.0003 }) }, 52, treeFar, 64);
    if (bio === 'coast') SP.tree2 = mkSpecies('acacia', 3, (i, l) => broadTree(seedRnd(), { H: 9 + i * 2, R: 0.28, crown: 5.2, nb: 7, cards: 60, csize: 2.7, lod: l, shape: 'umbrella' }), { bark: ashBark(), leaf: leafMat('broad', PAL.olive) }, 45, 300, 48);
    if (bio === 'pine') SP.tree2 = mkSpecies('birch', 2, (i, l) => broadTree(seedRnd(), { H: 12 + i * 2, R: 0.2, crown: 4, nb: 7, cards: 70, csize: 2.3, lod: l, shape: 'ovoid' }), { bark: birchBark(), leaf: leafMat('broad', PAL.birch) }, 45, 260, 48);
    if (bio === 'desert') SP.acacia = mkSpecies('acacia', 3, (i, l) => broadTree(seedRnd(), { H: 7 + i * 1.8, R: 0.26, crown: 4.4, nb: 7, cards: 55, csize: 2.5, lod: l, shape: 'umbrella' }), { bark: oakBark(), leaf: leafMat('broad', PAL.acacia, { sway: 0.0008 }) }, 48, 360, 48);
    if (bio === 'desert' || bio === 'mudForest' || bio === 'autumn' || bio === 'pine') SP.dead = mkSpecies('snag', 2, (i, l) => broadTree(seedRnd(), { H: (bio === 'desert' ? 6 : 13) + i * 3, R: 0.3 + i * 0.05, crown: bio === 'desert' ? 3.6 : 5.5, nb: 8, cards: 0, csize: 1, lod: l, shape: 'spread', dead: true }), { bark: ashBark() }, 42, 240, 45);
  }

  // ───── sub-bosque: ferns grandes, cogumelos, flores, musgo, folhas secas e galhos caídos ─────
  {
    const flatMat = (rough: number) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0, envMapIntensity: 0.35 });
    const forestish = bio === 'mudForest' || bio === 'jungle' || bio === 'pine' || bio === 'autumn';
    if (forestish) {
      SP.fernL = mkSpecies('fernL', 3, (_, l) => fernPlant(seedRnd(), { n: 15, len: 1.75, w: 0.17, lod: l, lift: 0.08 }), { leaf: leafMat('fern', bio === 'autumn' ? PAL.fernA : PAL.fern, { sway: 0.012, flutter: 0.02, alpha: 0.44 }) }, 24, ugFar + 20, 0);
      SP.mush = mkSpecies('mush', 3, (_, l) => mushroomPlant(seedRnd(), { lod: l }), { leaf: flatMat(0.6) }, 16, 55, 0);
      SP.moss = mkSpecies('moss', 3, (_, l) => mossMound(seedRnd(), { lod: l }), { leaf: flatMat(0.95) }, 18, 70, 0);
      SP.litter = mkSpecies('litter', 3, (_, l) => litterPatch(seedRnd(), { lod: l }), { leaf: leafMat('broad', bio === 'autumn' ? PAL.brown.concat(PAL.orange) : ['#6a4a26', '#7a5a30', '#5a4020'], { sway: 0, flutter: 0, alpha: 0.4, tr: false }) }, 20, 70, 0);
    }
    if (bio === 'mudForest' || bio === 'jungle' || bio === 'autumn' || bio === 'coast' || bio === 'pine') {
      const cols: number[][] = bio === 'jungle' ? [[0.8, 0.35, 0.25], [0.9, 0.75, 0.2], [0.75, 0.5, 0.6]] : [[0.88, 0.88, 0.82], [0.85, 0.72, 0.25], [0.6, 0.5, 0.75], [0.8, 0.5, 0.55]];
      SP.flower = mkSpecies('flower', 4, (i, l) => flowerPlant(seedRnd(), { lod: l, col: cols[i % cols.length], n: 7 }), { leaf: flatMat(0.7) }, 18, 50, 0);
    }
    if (SP.mush) { SP.mush.tintBark = false; }
    if (bio !== 'urban') {
      SP.branch = mkSpecies('branch', 3, (i, l) => branchObj(seedRnd(), { len: 2.2 + i * 1.1, R: 0.04 + i * 0.012, lod: l }), { bark: barkMat(bio === 'pine' || bio === 'snow' ? 'barkPine' : 'barkOak', 0) }, 35, 90, 0);
      SP.branch.tintBark = true;
    }
    if (SP.log) SP.log.tintBark = true;
    if (SP.stump) SP.stump.tintBark = true;
  }

  // ───── distribuição ─────
  const occ = new Map<number, { x: number; z: number; r: number }[]>();
  const okey = (x: number, z: number) => Math.floor(x / 10) * 4096 + Math.floor(z / 10);
  const free = (x: number, z: number, r: number) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = occ.get(okey(x + a * 10, z + b * 10)); if (!l) continue;
      for (const o of l) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2) return false;
    }
    return true;
  };
  const claim = (x: number, z: number, r: number) => { const k = okey(x, z); const l = occ.get(k); if (l) l.push({ x, z, r }); else occ.set(k, [{ x, z, r }]); };
  const inWater = (x: number, z: number, y: number) => {
    if (terrain.seaLevel !== null && y < terrain.seaLevel + 1.3) return true;
    for (const l of terrain.lakes) if (Math.hypot(x - l.x, z - l.z) < l.r * 1.12) return true;
    for (const w of terrain.waters) if (w.kind === 'stream') {
      const dx = x - w.x, dz = z - w.z, c = Math.cos(w.rot), s = Math.sin(w.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < w.sx / 2 + 2 && Math.abs(lz) < w.sz / 2 && y < w.y + 1.2) return true;
    }
    return false;
  };
  interface Rule { sp: string; n: number; mode: 'road' | 'field'; e0: number; e1: number; slope: number; s: [number, number]; space: number; pw?: number; sp2?: number; clump?: [number, number, number]; hmin?: number; hmax?: number; sink?: number; col?: number; tint?: (r: () => number) => THREE.Color; tilt?: number; moist?: number; dry?: number; maxD?: number }
  const TREES = new Set(['tree', 'tree2', 'tree3', 'tree4', 'mid', 'palm', 'sapling', 'acacia', 'dead']), SHRUBS = new Set(['bush', 'bush2', 'fern', 'fernL', 'banana']);
  // campo de densidade florestal (mata fechada x bosque ralo, em duas escalas) e campo de umidade (baixadas / concavidades)
  const densAt = (x: number, z: number) => clamp(0.5 + 0.5 * noiseC.fbm(x * 0.0042 + 13, z * 0.0042 - 71, 3), 0, 1) * 0.72 + (0.5 + 0.5 * noiseC.fbm(x * 0.028 - 5, z * 0.028 + 9, 2)) * 0.28;
  const moistAt = (x: number, z: number) => {
    const ix = clamp(Math.round((x + 640) / terrain.cell), 0, terrain.N - 1), iz = clamp(Math.round((z + 640) / terrain.cell), 0, terrain.N - 1);
    return clamp(0.5 + 0.5 * noiseC.fbm(x * 0.012 + 40, z * 0.012, 3) + (1 - terrain.ao[iz * terrain.N + ix]) * 1.1, 0, 1);
  };
  const MOSSY = new THREE.Color(0x56683a);
  // clareiras: áreas abertas intercaladas com floresta fechada (máscara de ruído de baixa frequência)
  const clearThr = 0.76 - 0.2 * st.clearing;
  const clearAt = (x: number, z: number) => smooth(clearThr, clearThr + 0.07, 0.5 + 0.5 * noiseC.fbm(x * 0.0065 + 90, z * 0.0065 - 40, 3));
  const lerpC = (a: number, b: number) => (r: () => number) => new THREE.Color(a).lerp(new THREE.Color(b), r());
  const run = (rule: Rule) => {
    const sp = SP[rule.sp]; if (!sp) return; const list: Placement[] = []; const isTree = TREES.has(rule.sp), isShrub = SHRUBS.has(rule.sp);
    const target = Math.floor(rule.n * q * (isTree ? st.density : isShrub ? st.shrub : 1)); let tries = 0;
    while (list.length < target && tries++ < target * 7) {
      let x: number, z: number;
      if (rule.mode === 'road') {
        const p = S[Math.floor(rnd() * S.length)], side = rnd() < 0.5 ? -1 : 1;
        const e = rule.e0 + (rule.e1 - rule.e0) * Math.pow(rnd(), rule.pw ?? 1.2), lat = p.w / 2 + def.shoulder + e;
        x = p.x + p.rx * side * lat + p.tx * (rnd() - 0.5) * 3; z = p.z + p.rz * side * lat + p.tz * (rnd() - 0.5) * 3;
      } else { x = (rnd() - 0.5) * 1230; z = (rnd() - 0.5) * 1230; }
      if (Math.abs(x) > 625 || Math.abs(z) > 625) continue;
      const dist = terrain.distAt(x, z), edge = dist - halfNominal;
      if (edge < rule.e0 - 0.3 || edge > rule.e1) continue;
      const ri = terrain.ridx[Math.round((z + 640) / terrain.cell) * terrain.N + Math.round((x + 640) / terrain.cell)];
      if (isTree && ri < 48 && edge < 14.5) continue; // mantém visão aberta na largada sem galhos na frente da câmera
      const y = terrain.hAt(x, z);
      if ((rule.hmin !== undefined && y < terrain.meanY + rule.hmin) || (rule.hmax !== undefined && y > terrain.meanY + rule.hmax)) continue;
      if (inWater(x, z, y)) continue;
      if (dist < 60 && S[ri].pit > 0.25) continue;
      const sl = terrain.slopeAt(x, z);
      if (sl > rule.slope) continue;
      if (rule.clump) { const n = 0.5 + 0.5 * noiseC.fbm(x * rule.clump[0] + rule.clump[2], z * rule.clump[0], 3); if (n < rule.clump[1]) continue; }
      if ((isTree || isShrub) && st.clearing > 0) { const c = clearAt(x, z); if (c > 0 && rnd() < c * (isTree ? (rule.mode === 'road' ? 0.8 : 0.95) : 0.45)) continue; }
      if (rule.moist !== undefined && moistAt(x, z) < rule.moist) continue;
      if (rule.dry !== undefined && moistAt(x, z) > rule.dry) continue;
      if (isTree && rule.sp !== 'dead') { const dn = smooth(0.22, 0.66, densAt(x, z)); if (rnd() > 0.16 + 1.0 * dn) continue; }
      const s = lerp(rule.s[0], rule.s[1], Math.pow(rnd(), rule.sp2 ?? 1.5)), rad = rule.space * s;
      if (rule.space > 0) { if (!free(x, z, rad)) continue; claim(x, z, rad); }
      const slopeSink = isTree ? sl * 0.72 * s : isShrub ? sl * 0.25 * s : 0;
      const pl: Placement = { x, y: y - (rule.sink ?? 0) * s - slopeSink, z, s, ry: rnd() * 6.283, v: Math.floor(rnd() * sp.variants.length), tint: rule.tint ? rule.tint(rnd) : lerpC(0xe6e6e6, 0xffffff)(rnd) };
      if (isTree) {
        // Tonalidade de madeira coerente por vizinhança; não interfere na cor das copas nem consome mais sorteios.
        const barkK = 0.5 + 0.5 * noiseC.n2(x * 0.19 + 17, z * 0.19 - 11);
        pl.barkTint = new THREE.Color(0xe1d5c8).lerp(new THREE.Color(0xfff8ec), barkK);
      }
      if (rule.tilt) { pl.tiltX = (rnd() - 0.5) * rule.tilt; pl.tiltZ = (rnd() - 0.5) * rule.tilt; }
      else if (isTree && rule.sp !== 'palm') { const ln = rnd() < 0.1 ? 0.24 : 0.07; pl.tiltX = (rnd() - 0.5) * ln; pl.tiltZ = (rnd() - 0.5) * ln; }
      if (rule.sp.startsWith('rock') || rule.sp === 'log' || rule.sp === 'stump' || rule.sp === 'branch') { const m = moistAt(x, z); if (m > 0.5 && bio !== 'desert' && bio !== 'snow') pl.tint = pl.tint.clone().lerp(MOSSY, Math.min(0.7, (m - 0.5) * 1.5)); }
      if (rule.sp === 'branch' || rule.sp === 'moss') pl.ry = rnd() * 6.283;
      list.push(pl);
      if (rule.col && dist < 45) colliders.push({ x, z, r: rule.col * s * (sp.variants[pl.v].lods[0].r || 1) });
    }
    fol.add(sp, list);
  };

  const T = (b: THREE.Color | number) => b;
  void T;
  const rockT = (bio === 'snow') ? lerpC(0xc8d0d8, 0xffffff) : bio === 'desert' ? lerpC(0xc8905c, 0xf0b684) : lerpC(0x9a9a92, 0xe0ddd0);
  const R = (r: Partial<Rule> & { sp: string; n: number; s: [number, number] }): Rule => ({ mode: 'road', e0: 2, e1: 60, slope: 0.9, space: 1, ...r });
  switch (bio) {
    case 'mudForest':
      run(R({ sp: 'tree', n: 2300, e0: 2.2, e1: 75, s: [0.72, 1.25], space: 2.4, col: 0.5, sink: 0.1, pw: 1.5 }));
      run(R({ sp: 'tree', n: 2400, mode: 'field', e0: 40, e1: 1e9, s: [0.8, 1.3], space: 3.4, slope: 1.1, clump: [0.01, 0.2, 5] }));
      run(R({ sp: 'sapling', n: 1100, e0: 1.8, e1: 40, s: [0.6, 1.2], space: 0.9, col: 0.2 }));
      run(R({ sp: 'bush', n: 1800, e0: 1.2, e1: 35, s: [0.7, 1.4], space: 0.4, tint: lerpC(0xb0c0a0, 0xffffff) }));
      run(R({ sp: 'fern', n: 3000, e0: 0.9, e1: 26, s: [0.8, 1.5], space: 0, sp2: 1 }));
      run(R({ sp: 'grass', n: 2400, e0: 0.8, e1: 20, s: [0.8, 1.4], space: 0 }));
      run(R({ sp: 'log', n: 46, e0: 2.5, e1: 20, s: [0.8, 1.4], space: 3, col: 2, slope: 0.5 }));
      run(R({ sp: 'stump', n: 50, e0: 2.5, e1: 20, s: [0.8, 1.3], space: 1.2, col: 1 }));
      run(R({ sp: 'rockS', n: 240, e0: 0.8, e1: 14, s: [0.25, 0.8], space: 0.4, sink: 0.12, tint: rockT, tilt: 0.6, col: 0.55 }));
      run(R({ sp: 'rockM', n: 70, e0: 3, e1: 30, s: [1.4, 3.2], space: 1.2, sink: 0.35, tint: rockT, col: 0.7 }));
      break;
    case 'jungle':
      run(R({ sp: 'tree', n: 520, e0: 4, e1: 90, s: [0.8, 1.2], space: 3.4, col: 0.5, pw: 1.6 }));
      run(R({ sp: 'mid', n: 1700, e0: 2.5, e1: 70, s: [0.7, 1.3], space: 2.2, col: 0.5, pw: 1.4 }));
      run(R({ sp: 'mid', n: 1500, mode: 'field', e0: 40, e1: 1e9, s: [0.8, 1.3], space: 2.6, slope: 1.1 }));
      run(R({ sp: 'tree', n: 700, mode: 'field', e0: 45, e1: 1e9, s: [0.8, 1.2], space: 4, slope: 1.1 }));
      run(R({ sp: 'palm', n: 600, e0: 2.5, e1: 60, s: [0.7, 1.2], space: 1.4, col: 0.25 }));
      run(R({ sp: 'banana', n: 800, e0: 1.5, e1: 28, s: [0.8, 1.5], space: 0.8 }));
      run(R({ sp: 'fern', n: 3600, e0: 0.8, e1: 28, s: [0.8, 1.6], space: 0, sp2: 1 }));
      run(R({ sp: 'bush', n: 1800, e0: 1.2, e1: 40, s: [0.7, 1.5], space: 0.4 }));
      run(R({ sp: 'grass', n: 2000, e0: 0.8, e1: 22, s: [0.8, 1.5], space: 0 }));
      run(R({ sp: 'rockS', n: 160, e0: 0.8, e1: 14, s: [0.25, 0.8], space: 0.4, sink: 0.12, tint: rockT, tilt: 0.6, col: 0.55 }));
      run(R({ sp: 'rockM', n: 80, e0: 3, e1: 40, s: [1.4, 3.4], space: 1.2, sink: 0.35, tint: rockT, col: 0.7 }));
      break;
    case 'pine':
      run(R({ sp: 'tree', n: 2600, e0: 3.5, e1: 95, s: [0.6, 1.3], space: 2.2, col: 0.5, slope: 1.1, pw: 1.5 }));
      run(R({ sp: 'tree', n: 2400, mode: 'field', e0: 50, e1: 1e9, s: [0.8, 1.4], space: 3, slope: 1.2, clump: [0.008, 0.2, 3] }));
      run(R({ sp: 'sapling', n: 1300, e0: 2.5, e1: 50, s: [0.5, 1.2], space: 0.9, col: 0.15, slope: 1.1 }));
      run(R({ sp: 'bush', n: 700, e0: 1.5, e1: 40, s: [0.6, 1.2], space: 0.4 }));
      run(R({ sp: 'grass', n: 1500, e0: 0.8, e1: 25, s: [0.8, 1.4], space: 0 }));
      run(R({ sp: 'log', n: 24, e0: 3, e1: 25, s: [0.9, 1.4], space: 3, col: 2, slope: 0.5 }));
      run(R({ sp: 'rockS', n: 420, e0: 0.8, e1: 16, s: [0.25, 0.9], space: 0.4, sink: 0.12, tint: rockT, tilt: 0.6, col: 0.55, slope: 1.4 }));
      run(R({ sp: 'rockM', n: 240, e0: 2.5, e1: 60, s: [1.4, 3.8], space: 1.2, sink: 0.35, tint: rockT, col: 0.7, slope: 1.6 }));
      run(R({ sp: 'rockL', n: 70, e0: 14, e1: 90, s: [6, 16], space: 0.5, sink: 1.8, tint: rockT, slope: 3, col: 0.7 }));
      break;
    case 'autumn': {
      const keys = ['tree', 'tree2', 'tree3', 'tree4'];
      keys.forEach((k, i) => { run(R({ sp: k, n: 900, e0: 2.8, e1: 80, s: [0.7, 1.25], space: 2.6, col: 0.5, pw: 1.5 })); run(R({ sp: k, n: 600, mode: 'field', e0: 40 + i, e1: 1e9, s: [0.8, 1.3], space: 3.4, slope: 1.1, clump: [0.01, 0.15, i * 7] })); });
      run(R({ sp: 'sapling', n: 800, e0: 1.8, e1: 35, s: [0.6, 1.2], space: 0.9, col: 0.15 }));
      run(R({ sp: 'bush', n: 1500, e0: 1.2, e1: 35, s: [0.7, 1.4], space: 0.4 }));
      run(R({ sp: 'grass', n: 2400, e0: 0.8, e1: 25, s: [0.8, 1.4], space: 0 }));
      run(R({ sp: 'log', n: 26, e0: 3, e1: 22, s: [0.9, 1.4], space: 3, col: 2, slope: 0.5 }));
      run(R({ sp: 'stump', n: 30, e0: 3, e1: 22, s: [0.9, 1.3], space: 1.2, col: 1 }));
      run(R({ sp: 'rockS', n: 180, e0: 0.8, e1: 14, s: [0.25, 0.8], space: 0.4, sink: 0.12, tint: rockT, tilt: 0.6, col: 0.55 }));
      run(R({ sp: 'rockM', n: 70, e0: 3, e1: 40, s: [1.4, 3.4], space: 1.2, sink: 0.35, tint: rockT, col: 0.7 }));
      break;
    }
    case 'desert':
      run(R({ sp: 'bush', n: 800, e0: 3, e1: 80, s: [0.6, 1.3], space: 0.6, clump: [0.01, 0.35, 2], slope: 0.5 }));
      run(R({ sp: 'bush', n: 700, mode: 'field', e0: 20, e1: 1e9, s: [0.6, 1.3], space: 0.6, clump: [0.01, 0.4, 5], slope: 0.5 }));
      run(R({ sp: 'grass', n: 1500, e0: 3, e1: 60, s: [0.6, 1.2], space: 0, slope: 0.4, clump: [0.012, 0.45, 8] }));
      // pedras e afloramentos em grupos naturais (sem montanhas gigantes)
      run(R({ sp: 'rockS', n: 900, e0: 1, e1: 45, s: [0.25, 0.9], space: 0.4, sink: 0.15, tint: rockT, tilt: 0.6, col: 0.55, slope: 1.6, clump: [0.016, 0.42, 14] }));
      run(R({ sp: 'rockM', n: 360, e0: 3, e1: 110, s: [1.4, 3.8], space: 1.2, sink: 0.35, tint: rockT, col: 0.7, slope: 1.6, clump: [0.012, 0.5, 6] }));
      run(R({ sp: 'rockL', n: 110, e0: 14, e1: 230, s: [3.5, 9], space: 0.5, sink: 1.1, tint: rockT, slope: 3, col: 0.7, clump: [0.01, 0.52, 22] }));
      run(R({ sp: 'rockM', n: 260, mode: 'field', e0: 40, e1: 1e9, s: [1.6, 4.4], space: 1.2, sink: 0.4, tint: rockT, slope: 2.2, clump: [0.008, 0.55, 31] }));
      break;
    case 'snow':
      run(R({ sp: 'tree', n: 2800, e0: 2.6, e1: 90, s: [0.6, 1.3], space: 2.2, col: 0.5, slope: 1.1, pw: 1.5 }));
      run(R({ sp: 'tree', n: 2200, mode: 'field', e0: 45, e1: 1e9, s: [0.8, 1.4], space: 3, slope: 1.2, clump: [0.008, 0.25, 11] }));
      run(R({ sp: 'sapling', n: 1100, e0: 2, e1: 45, s: [0.5, 1.2], space: 0.9, col: 0.15 }));
      run(R({ sp: 'bush', n: 450, e0: 1.5, e1: 40, s: [0.6, 1.2], space: 0.4 }));
      run(R({ sp: 'rockS', n: 260, e0: 0.8, e1: 16, s: [0.25, 0.9], space: 0.4, sink: 0.2, tint: rockT, tilt: 0.6, col: 0.55, slope: 1.4 }));
      run(R({ sp: 'rockM', n: 140, e0: 2.5, e1: 60, s: [1.4, 3.8], space: 1.2, sink: 0.5, tint: rockT, col: 0.7, slope: 1.6 }));
      run(R({ sp: 'rockL', n: 50, e0: 14, e1: 90, s: [6, 15], space: 0.5, sink: 2, tint: rockT, slope: 3, col: 0.7 }));
      break;
    case 'coast':
      run(R({ sp: 'palm', n: 1500, e0: 2.5, e1: 80, s: [0.7, 1.25], space: 1.6, col: 0.25, hmin: -2, pw: 1.4 }));
      run(R({ sp: 'tree', n: 800, e0: 3, e1: 80, s: [0.7, 1.2], space: 2.4, col: 0.5 }));
      run(R({ sp: 'tree', n: 700, mode: 'field', e0: 40, e1: 1e9, s: [0.8, 1.3], space: 3.4, slope: 1.0, clump: [0.01, 0.35, 4] }));
      run(R({ sp: 'banana', n: 260, e0: 2, e1: 30, s: [0.8, 1.4], space: 0.8 }));
      run(R({ sp: 'bush', n: 1600, e0: 1.2, e1: 40, s: [0.7, 1.4], space: 0.4 }));
      run(R({ sp: 'grass', n: 2200, e0: 0.8, e1: 30, s: [0.8, 1.4], space: 0 }));
      run(R({ sp: 'rockS', n: 380, e0: 0.8, e1: 20, s: [0.25, 0.9], space: 0.4, sink: 0.12, tint: rockT, tilt: 0.6, col: 0.55, slope: 1.5 }));
      run(R({ sp: 'rockM', n: 220, e0: 3, e1: 120, s: [1.4, 4], space: 1.2, sink: 0.4, tint: rockT, col: 0.7, slope: 1.6 }));
      run(R({ sp: 'rockL', n: 80, e0: 12, e1: 220, s: [5, 14], space: 0.5, sink: 1.5, tint: rockT, slope: 3, col: 0.7 }));
      break;
    case 'urban':
      run(R({ sp: 'tree', n: 160, e0: 8, e1: 120, s: [0.7, 1.2], space: 3, col: 0.5, clump: [0.01, 0.4, 3] }));
      run(R({ sp: 'bush', n: 900, e0: 2, e1: 50, s: [0.5, 1.2], space: 0.4, clump: [0.02, 0.35, 5] }));
      run(R({ sp: 'grass', n: 1800, e0: 1, e1: 40, s: [0.7, 1.4], space: 0, clump: [0.02, 0.3, 7] }));
      break;
  }

  // ── capim alto nas margens, arbustos secundários, árvores de outras espécies e árvores mortas ──
  if (SP.tall) {
    run(R({ sp: 'tall', n: Math.round(1400 * st.tallGrass), e0: 0.5, e1: 6.5, pw: 1.8, s: [0.75, 1.3], space: 0, slope: 1.3 }));
    run(R({ sp: 'tall', n: Math.round(700 * st.tallGrass), e0: 5, e1: 35, s: [0.75, 1.25], space: 0, slope: 1, clump: [0.03, 0.48, 12] }));
  }
  run(R({ sp: 'bush2', n: 900, e0: 1, e1: 45, s: [0.7, 1.4], space: 0.4, clump: [0.02, 0.4, 21], tint: lerpC(0xc8d0b8, 0xffffff) }));
  if (SP.tree2) {
    run(R({ sp: 'tree2', n: bio === 'jungle' ? 380 : bio === 'coast' ? 300 : 900, e0: 3, e1: 80, s: [0.75, 1.25], space: 2.6, col: 0.5, pw: 1.5, clump: [0.007, 0.35, 33] }));
    run(R({ sp: 'tree2', n: 700, mode: 'field', e0: 45, e1: 1e9, s: [0.8, 1.3], space: 3.2, slope: 1.1, clump: [0.008, 0.3, 17] }));
  }
  if (SP.acacia) {
    run(R({ sp: 'acacia', n: 150, e0: 6, e1: 130, s: [0.8, 1.3], space: 3, col: 0.4, slope: 0.5, clump: [0.008, 0.45, 5] }));
    run(R({ sp: 'acacia', n: 120, mode: 'field', e0: 30, e1: 1e9, s: [0.8, 1.3], space: 3, slope: 0.5, clump: [0.008, 0.5, 9] }));
  }
  if (SP.dead) run(R({ sp: 'dead', n: bio === 'desert' ? 70 : 40, e0: 4, e1: 70, s: [0.8, 1.3], space: 2, col: 0.4, slope: 0.7, clump: [0.01, 0.35, 9] }));

  // ── sub-bosque por umidade e abertura: baixadas úmidas (ferns, musgo, cogumelos), áreas abertas (flores, capim espaçado) ──
  if (SP.fernL) {
    const wet = bio === 'mudForest' || bio === 'jungle';
    run(R({ sp: 'fernL', n: wet ? 4200 : 2400, e0: 0.9, e1: 34, s: [0.8, 1.45], space: 0, sp2: 1, moist: 0.42, clump: [0.05, 0.36, 3] }));
    run(R({ sp: 'fernL', n: wet ? 1200 : 600, e0: 0.9, e1: 7, s: [0.7, 1.2], space: 0, sp2: 1, pw: 1.8 }));
    run(R({ sp: 'moss', n: wet ? 1100 : 500, e0: 0.8, e1: 30, s: [0.8, 1.8], space: 0, moist: 0.5, clump: [0.06, 0.34, 8] }));
    run(R({ sp: 'mush', n: wet ? 520 : 240, e0: 1.2, e1: 32, s: [0.8, 1.6], space: 0, moist: 0.52, clump: [0.07, 0.42, 4] }));
    run(R({ sp: 'litter', n: bio === 'autumn' ? 1500 : 800, e0: 0.6, e1: 24, s: [0.8, 1.5], space: 0, sp2: 1 }));
  }
  if (SP.flower) run(R({ sp: 'flower', n: 900, e0: 0.7, e1: 22, s: [0.8, 1.4], space: 0, dry: 0.62, clump: [0.045, 0.5, 15], tint: lerpC(0xe8e8e8, 0xffffff) }));
  if (SP.branch) run(R({ sp: 'branch', n: bio === 'urban' ? 0 : bio === 'desert' ? 90 : 320, e0: 1.2, e1: 46, s: [0.8, 1.4], space: 1.1, slope: 0.8, tint: lerpC(0xb4aa9c, 0xe8e0d4) }));

  // túneis de árvores: troncos inclinados sobre a pista
  if (SP.tree && S.some((p) => p.canopy)) {
    const list: Placement[] = [];
    for (let i = 0; i < S.length; i += 3) {
      const p = S[i]; if (!p.canopy) continue;
      for (const side of [-1, 1]) {
        const lat = p.w / 2 + def.shoulder + 1.6 + rnd() * 1.2;
        const x = p.x + p.rx * side * lat, z = p.z + p.rz * side * lat, y = terrain.hAt(x, z);
        if (!free(x, z, 1.5) || terrain.slopeAt(x, z) > 1) continue; claim(x, z, 1.8);
        list.push({ x, y, z, s: 1.0 + rnd() * 0.3, ry: rnd() * 6.28, v: Math.floor(rnd() * SP.tree.variants.length), tint: lerpC(0xe6e6e6, 0xffffff)(rnd), lean: V(-p.rx * side, 0, -p.rz * side), leanA: 0.2 + rnd() * 0.08 });
        colliders.push({ x, z, r: 0.55 });
      }
    }
    fol.add(SP.tree, list);
  }
  // teste de linha de visão contra o heightfield do terreno (oclusão por relevo)
  const blocked = (cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) => {
    const dx = tx - cx, dz = tz - cz, dist = Math.hypot(dx, dz); if (dist < 60) return false;
    const n = Math.min(40, Math.max(6, Math.floor(dist / 10)));
    for (let i = 1; i < n; i++) { const t = i / n; if (terrain.hAt(cx + dx * t, cz + dz * t) > cy + (ty - cy) * t + 0.3) return true; }
    return false;
  };
  return { root: fol.root, update: (cam: V3, frustum?: THREE.Frustum) => fol.update(cam, frustum, blocked), colliders, count: fol.total, stats: () => ({ shown: fol.shown, hidden: fol.hidden, total: fol.groups.length }) };
}
void getPBR; void smooth;
