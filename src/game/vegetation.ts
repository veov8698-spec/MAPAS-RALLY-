import * as THREE from 'three';
import { Noise, clamp, lerp, smooth } from './noise';
import { getLeafTex, getPBR } from './textures';
import type { LeafKind } from './textures';
import { makeStd, addWind, G } from './materials';
import { SKY_U } from './sky';
import type { Terrain } from './terrain';
import type { Road } from './road';
import type { TrackDef } from './tracks';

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
  tube(path: V3[], radii: number[], sides: number, uT: number, vT: number, shade: (t: number) => number = () => 1, cap = false, tint: number[] = [1, 1, 1]) {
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
        this.vert(V().copy(path[i]).addScaledVector(dir, radii[i]), dir, (s / sides) * uT, acc / vT, c);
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

// ═════════════ Árvore folhosa (carvalho / tropical gigante) ═════════════
function broadTree(rnd: () => number, o: { H: number; R: number; crown: number; nb: number; cards: number; csize: number; lod: number; buttress?: boolean; lianas?: boolean }): Built {
  const bark = new GB(), leaf = new GB(); const l0 = o.lod === 0;
  const trunkH = o.H * 0.58, seg = l0 ? 10 : 4, sides = l0 ? 14 : 6;
  const path: V3[] = [], radii: number[] = []; const ph = rnd() * 6.28, sway = o.H * 0.02 * (0.3 + rnd());
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    path.push(V(Math.sin(t * 2.2 + ph) * sway * t, -0.4 + t * (trunkH + 0.4), Math.cos(t * 1.7 + ph) * sway * t));
    radii.push(o.R * (1 - 0.42 * t) * (1 + (l0 ? 1.0 : 0.5) * Math.exp(-t * (trunkH > 20 ? 18 : 12))));
  }
  bark.tube(path, radii, sides, Math.max(2, Math.round(o.R * 6)), 2.0, (t) => 0.5 + 0.5 * Math.min(1, t * 2.2));
  const nr = o.buttress ? (l0 ? 7 : 4) : l0 ? 6 : 3;
  for (let i = 0; i < nr; i++) {
    const az = (i / nr) * 6.28 + rnd() * 0.5, c = Math.cos(az), s = Math.sin(az);
    const big = o.buttress ? 1 : 0, reach = o.R * (o.buttress ? 3.6 + rnd() * 1.5 : 2.4 + rnd() * 1.4), h0 = o.buttress ? 3.4 : 1.3;
    const pts = [V(c * o.R * 0.5, h0, s * o.R * 0.5), V(c * reach * 0.3, h0 * 0.45, s * reach * 0.3), V(c * reach * 0.65, 0.18, s * reach * 0.65), V(c * reach, -0.35, s * reach)];
    const rr = [o.R * (0.38 + big * 0.35), o.R * (0.3 + big * 0.28), o.R * (0.17 + big * 0.12), o.R * 0.07];
    bark.tube(pts, rr, l0 ? 7 : 4, 2, 1.5, (t) => 0.55 + 0.4 * (1 - t));
  }
  const crownC = V(0, trunkH + o.crown * 0.35, 0); const tips: V3[] = [];
  for (let b = 0; b < o.nb; b++) {
    const t0 = 0.55 + 0.45 * rnd(), bp = path[Math.round(t0 * seg)].clone();
    const az = b * 2.4 + rnd(), el = 0.45 + 0.55 * rnd(), L = o.crown * (0.75 + 0.5 * rnd());
    const pts: V3[] = [], rr: number[] = [];
    for (let k = 0; k <= 5; k++) {
      const s = k / 5;
      pts.push(V(bp.x + Math.cos(az) * s * L * Math.cos(el) + (rnd() - 0.5) * 0.3, bp.y + s * L * Math.sin(el) * (1 - 0.45 * s), bp.z + Math.sin(az) * s * L * Math.cos(el) + (rnd() - 0.5) * 0.3));
      rr.push(Math.max(0.025, o.R * (0.46 - 0.16 * t0) * (1 - 0.88 * s)));
    }
    bark.tube(pts, rr, l0 ? 6 : 4, 1.5, 1.6, (t) => 0.6 + 0.4 * t);
    for (let k = 2; k <= 5; k++) tips.push(pts[k]);
    if (l0) for (let sb = 0; sb < 2; sb++) {
      const k0 = 2 + sb, a2 = az + (sb ? 0.9 : -0.9) + rnd() * 0.4, L2 = L * 0.42, p0 = pts[k0];
      const q: V3[] = [], qr: number[] = [];
      for (let k = 0; k <= 3; k++) { const s = k / 3; q.push(V(p0.x + Math.cos(a2) * s * L2, p0.y + s * L2 * 0.45 + 0.2 * Math.sin(s * 3), p0.z + Math.sin(a2) * s * L2)); qr.push(Math.max(0.02, rr[k0] * 0.55 * (1 - 0.85 * s))); }
      bark.tube(q, qr, 5, 1, 1.4); q.forEach((p) => tips.push(p));
    }
  }
  tips.push(V(path[seg].x, path[seg].y + o.crown * 0.55, path[seg].z), V(path[seg].x, path[seg].y + o.crown * 0.3, path[seg].z));
  for (let i = 0; i < o.cards; i++) {
    const c = tips[Math.floor(rnd() * tips.length)].clone().add(rv(rnd).multiplyScalar(o.csize * 0.45));
    const n = rv(rnd).add(V(0, 1.1, 0)).normalize(); const u = V().crossVectors(n, rv(rnd)).normalize(); const v = V().crossVectors(n, u);
    const size = o.csize * (0.8 + 0.5 * rnd());
    const nrm = V().subVectors(c, crownC).normalize().lerp(UP, 0.28).normalize();
    const ao = 0.5 + 0.6 * clamp((c.y - trunkH * 0.55) / (o.crown * 1.2));
    const tint = ao * (0.85 + 0.25 * rnd());
    leaf.quad(c, u.multiplyScalar(size / 2), v.multiplyScalar(size / 2), nrm, [tint, tint, tint]);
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

// ═════════════ Conífera ═════════════
function pineTree(rnd: () => number, o: { H: number; R: number; lod: number }): Built {
  const bark = new GB(), leaf = new GB(); const l0 = o.lod === 0;
  const seg = l0 ? 12 : 4, sides = l0 ? 12 : 6; const path: V3[] = [], radii: number[] = [];
  const ph = rnd() * 6.28, lean = o.H * 0.012;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    path.push(V(Math.sin(t * 3 + ph) * lean * t, -0.35 + t * (o.H + 0.35), Math.cos(t * 2.4 + ph) * lean * t));
    radii.push(Math.max(0.03, o.R * Math.pow(1 - t, 0.8) * (1 + 0.8 * Math.exp(-t * 16))));
  }
  bark.tube(path, radii, sides, Math.max(2, Math.round(o.R * 7)), 2.0, (t) => 0.55 + 0.45 * Math.min(1, t * 2));
  const trunkAt = (y: number) => { const t = clamp((y + 0.35) / (o.H + 0.35)); const f = t * seg, i = Math.min(seg - 1, Math.floor(f)); return V().lerpVectors(path[i], path[i + 1], f - i); };
  const nrR = l0 ? 5 : 3;
  for (let i = 0; i < nrR; i++) {
    const az = (i / nrR) * 6.28 + rnd(), c = Math.cos(az), s = Math.sin(az), reach = o.R * (2.2 + rnd());
    bark.tube([V(c * o.R * 0.5, 0.9, s * o.R * 0.5), V(c * reach * 0.5, 0.2, s * reach * 0.5), V(c * reach, -0.3, s * reach)], [o.R * 0.35, o.R * 0.2, o.R * 0.06], 5, 2, 1.5, (t) => 0.6 + 0.3 * (1 - t));
  }
  const y0 = o.H * 0.13, Lmax = 0.19 * o.H + 0.3, step = l0 ? 0.85 : 1.9;
  const nw = Math.max(3, Math.floor((o.H - y0) / step)), nb = l0 ? 7 : 4;
  for (let w = 0; w < nw; w++) {
    const tt = w / nw, y = y0 + tt * (o.H - y0 - 0.5), L = Math.max(0.5, Lmax * Math.pow(1 - tt, 0.85) + 0.25);
    const base = trunkAt(y);
    for (let b = 0; b < nb; b++) {
      const az = w * 2.4 + (b / nb) * 6.28 + (rnd() - 0.5) * 0.5, dir = V(Math.cos(az), 0, Math.sin(az));
      const pts: V3[] = [], hw: number[] = []; const ks = l0 ? 3 : 1;
      const droop = 0.55 + 0.4 * (1 - tt), len = L * (0.85 + 0.3 * rnd());
      for (let k = 0; k <= ks; k++) {
        const s = k / ks;
        pts.push(V(base.x + dir.x * s * len, y - droop * s * s * len * 0.45 + s * len * 0.1 + (rnd() - 0.5) * 0.06, base.z + dir.z * s * len));
        hw.push(Math.min(1.35, 0.5 * len + 0.2));
      }
      const perp = V().crossVectors(dir, UP).normalize();
      const nrm = V().copy(dir).multiplyScalar(0.7).add(V(0, 0.55, 0)).normalize();
      leaf.strip(pts, hw, perp, () => nrm, (i) => { const c = (0.42 + 0.45 * (i / ks) + 0.2 * tt) * (0.9 + 0.2 * rnd()); return [c, c, c]; }, 0.12);
      if (l0 && tt < 0.55 && rnd() < 0.8) bark.tube([V(base.x, y, base.z), V(base.x + dir.x * len * 0.5, y - droop * len * 0.06, base.z + dir.z * len * 0.5)], [0.04 + 0.02 * (1 - tt), 0.012], 4, 1, 1, () => 0.7);
    }
  }
  const top = trunkAt(o.H);
  for (let k = 0; k < 2; k++) { const a = (k * Math.PI) / 2 + rnd(); leaf.quad(V(top.x, top.y - 0.6, top.z), V(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55), V(0, 1.1, 0), V(0, 1, 0), [0.9, 0.9, 0.9], [0, 0, 1, 1]); }
  if (l0) for (let y = 0.8; y < y0; y += 1.0) for (let k = 0; k < 3; k++) {
    const az = rnd() * 6.28, d = V(Math.cos(az), -0.1, Math.sin(az)), b = trunkAt(y), L = 0.35 + rnd() * 0.7;
    bark.tube([b, V().copy(b).addScaledVector(d, L)], [0.035, 0.012], 4, 1, 1, () => 0.6);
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
  const leaf = new GB(), bark = new GB(); const n = o.lod === 0 ? o.n : Math.ceil(o.n / 2.5);
  for (let i = 0; i < n; i++) {
    const p = rv(rnd).multiplyScalar(o.size * (0.35 + 0.65 * rnd())); p.y = Math.abs(p.y) * 0.8 + o.size * 0.25;
    const nn = rv(rnd).add(V(0, 1, 0)).normalize(); const u = V().crossVectors(nn, rv(rnd)).normalize(); const v = V().crossVectors(nn, u);
    const sz = o.size * (0.65 + 0.5 * rnd()); const nrm = V(p.x, p.y - o.size * 0.4, p.z).normalize().lerp(UP, 0.3).normalize();
    const ao = 0.5 + 0.55 * clamp(p.y / (o.size * 1.2));
    leaf.quad(p, u.multiplyScalar(sz / 2), v.multiplyScalar(sz / 2), nrm, [ao, ao, ao]);
  }
  if (o.lod === 0) for (let i = 0; i < 4; i++) { const a = rnd() * 6.28; bark.tube([V(0, -0.1, 0), V(Math.cos(a) * o.size * 0.3, o.size * 0.4, Math.sin(a) * o.size * 0.3)], [0.03, 0.012], 4, 1, 1, () => 0.7); }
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
function grassPlant(rnd: () => number, o: { h: number; lod: number }): Built {
  const leaf = new GB(); const n = o.lod === 0 ? 5 : 3;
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
interface Species { key: string; variants: Variant[]; bark?: THREE.Material; leaf?: THREE.Material; lod0: number; far: number; shadow: number }
export interface Placement { x: number; y: number; z: number; s: number; ry: number; v: number; tint: THREE.Color; lean?: V3; leanA?: number; tiltX?: number; tiltZ?: number }
export interface Collider { x: number; z: number; r: number; soft?: boolean }

function translucent(m: THREE.Material) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.uSunColT = SKY_U.uSunCol; sh.uniforms.uSunDirT = G.uSunDir;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunColT; uniform vec3 uSunDirT;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 sunV=normalize((viewMatrix*vec4(uSunDirT,0.0)).xyz); float tr=pow(max(0.0,-dot(normalize(vViewPosition),sunV)),3.0); totalEmissiveRadiance+=diffuseColor.rgb*uSunColT*(0.06+0.55*tr); }`);
  };
  const base = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (base ? base() : '') + '|trans';
}

class Foliage {
  root = new THREE.Group();
  groups: { g0: THREE.Group; g1: THREE.Group; cx: number; cz: number; r: number; sp: Species; sh: boolean }[] = [];
  total = 0;
  add(sp: Species, pl: Placement[]) {
    const B = new Map<number, Placement[]>();
    for (const p of pl) { const k = Math.floor(p.x / 160) * 1000 + Math.floor(p.z / 160); const a = B.get(k); if (a) a.push(p); else B.set(k, [p]); }
    const d = new THREE.Object3D(); const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = V(), col = new THREE.Color();
    B.forEach((items) => {
      const g0 = new THREE.Group(), g1 = new THREE.Group(); let mx = 1e9, Mx = -1e9, mz = 1e9, Mz = -1e9;
      items.forEach((p) => { mx = Math.min(mx, p.x); Mx = Math.max(Mx, p.x); mz = Math.min(mz, p.z); Mz = Math.max(Mz, p.z); });
      const cx = (mx + Mx) / 2, cz = (mz + Mz) / 2, r = Math.hypot(Mx - mx, Mz - mz) / 2 + 30;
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
              if (kind === 'leaf') { col.copy(p.tint); im.setColorAt(i, col); }
            });
            im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
            im.computeBoundingSphere(); im.castShadow = false; im.receiveShadow = true; (li === 0 ? g0 : g1).add(im);
          }
        });
      });
      this.root.add(g0, g1); g1.visible = false; this.total += items.length;
      this.groups.push({ g0, g1, cx, cz, r, sp, sh: false });
    });
  }
  update(cam: V3) {
    for (const g of this.groups) {
      const d = Math.hypot(cam.x - g.cx, cam.z - g.cz) - g.r;
      const vis = d < g.sp.far, near = d < g.sp.lod0;
      const hasL1 = g.g1.children.length > 0;
      g.g0.visible = vis && (near || !hasL1); g.g1.visible = vis && !near && hasL1;
      const sh = d < g.sp.shadow;
      if (sh !== g.sh) { g.sh = sh; for (const c of g.g0.children) c.castShadow = sh; }
    }
  }
}

const PAL = {
  oak: ['#2f4a1e', '#3a5a22', '#46682a', '#32501f'], jungle: ['#1f5a22', '#2b7a2c', '#3b8a30', '#1a4a1e'], tropMid: ['#2f7a2a', '#3f9a34', '#55aa3a'],
  yellow: ['#e8c33a', '#f0d050', '#d9a824'], orange: ['#e07a1f', '#d9631a', '#f09030'], red: ['#b3261c', '#c8341f', '#a01c18'], brown: ['#8a5a2a', '#a06a30', '#6e4a24'],
  pine: ['#1f3a22', '#294a2a', '#17301c', '#34553a'], palm: ['#3a7a2a', '#4a8f32', '#2c6a24'], bush: ['#2a5a24', '#3a6a2c', '#4a7a30'], bushA: ['#b8561c', '#c98a2a', '#8a5a2a'],
  dry: ['#8a8452', '#9a9060', '#6d6a40'], snowB: ['#dfe8ee', '#c4d2d8', '#8fa59a'], fern: ['#2d6a2a', '#3f8030', '#2a5a28'], banana: ['#2e7d32'],
  grass: ['#4a7a2a', '#6a9a3a', '#3a6a24'], grassD: ['#b8a860', '#a89850', '#c8b870'], grassA: ['#a88a3a', '#9a7a30', '#c09a48'], coastB: ['#3a7a34', '#4e8a3a', '#2f6a2c'],
};

export function buildVegetation(def: TrackDef, terrain: Terrain, road: Road, rnd: () => number, q: number, fogFar: number) {
  const fol = new Foliage(); const colliders: Collider[] = [];
  const S = road.samples, bio = def.biome;
  const noiseC = new Noise(def.seed + 77);
  const halfNominal = def.width / 2 + def.shoulder;
  const leafMat = (kind: LeafKind, pal: string[], o: { snow?: boolean; sway?: number; flutter?: number; rough?: number; alpha?: number; tr?: boolean } = {}) => {
    const m = new THREE.MeshStandardMaterial({ map: getLeafTex(kind, pal, { snow: o.snow, seed: Math.floor(rnd() * 3) }), alphaTest: o.alpha ?? 0.42, vertexColors: true, roughness: o.rough ?? 0.72, metalness: 0, envMapIntensity: 0.9 });
    addWind(m, o.sway ?? 0.0005, o.flutter ?? 0.03); if (o.tr !== false) translucent(m); return m;
  };
  const barkMat = (name: string, sway: number) => { const m = makeStd(name, { vertexColors: true, normalScale: 1.4 }); addWind(m, sway, 0); return m; };
  const mkSpecies = (key: string, nv: number, make: (i: number, lod: number) => Built, mats: { bark?: THREE.Material; leaf?: THREE.Material }, lod0: number, far: number, shadow: number): Species => ({
    key, variants: Array.from({ length: nv }, (_, i) => ({ lods: [make(i, 0), make(i, 1)] })), bark: mats.bark, leaf: mats.leaf, lod0, far, shadow,
  });
  const treeFar = Math.min(fogFar, 950), ugFar = 130;
  const SP: Record<string, Species> = {};
  const seedRnd = () => rnd;

  const oakBark = () => barkMat('barkOak', 0.0005), pineBark = () => barkMat('barkPine', 0.0004);
  switch (bio) {
    case 'mudForest':
      SP.tree = mkSpecies('oak', 3, (i, l) => broadTree(seedRnd(), { H: 20 + i * 2.5, R: 0.52 + i * 0.07, crown: 8 + i * 0.6, nb: 8, cards: 120, csize: 3.8, lod: l }), { bark: oakBark(), leaf: leafMat('broad', PAL.oak) }, 90, treeFar, 110);
      SP.sapling = mkSpecies('sap', 2, (i, l) => broadTree(seedRnd(), { H: 6 + i * 1.5, R: 0.14, crown: 2.8, nb: 5, cards: 40, csize: 1.9, lod: l }), { bark: oakBark(), leaf: leafMat('broad', PAL.oak) }, 60, 300, 50);
      break;
    case 'jungle':
      SP.tree = mkSpecies('giant', 3, (i, l) => broadTree(seedRnd(), { H: 32 + i * 4, R: 1.0 + i * 0.15, crown: 11, nb: 8, cards: 150, csize: 6, lod: l, buttress: true, lianas: true }), { bark: barkMat('barkTrop', 0.0003), leaf: leafMat('broad', PAL.jungle, { sway: 0.0003 }) }, 100, treeFar, 120);
      SP.mid = mkSpecies('mid', 3, (i, l) => broadTree(seedRnd(), { H: 14 + i * 3, R: 0.3 + i * 0.05, crown: 5.5, nb: 6, cards: 80, csize: 3.2, lod: l, lianas: true }), { bark: barkMat('barkTrop', 0.0006), leaf: leafMat('broad', PAL.tropMid) }, 80, 500, 80);
      SP.palm = mkSpecies('palm', 3, (i, l) => palmTree(seedRnd(), { H: 8 + i * 3, lod: l }), { bark: barkMat('barkPalm', 0.0014), leaf: leafMat('frond', PAL.palm, { sway: 0.0004, flutter: 0.05, rough: 0.5 }) }, 80, 450, 70);
      SP.banana = mkSpecies('banana', 2, (_, l) => bananaPlant(seedRnd(), { lod: l }), { bark: barkMat('barkTrop', 0.01), leaf: leafMat('banana', PAL.banana, { sway: 0.02, flutter: 0.04, rough: 0.35, alpha: 0.4 }) }, 40, ugFar + 40, 30);
      break;
    case 'pine': case 'snow': {
      const snow = bio === 'snow';
      SP.tree = mkSpecies('pine', 3, (i, l) => pineTree(seedRnd(), { H: 20 + i * 5, R: 0.42 + i * 0.07, lod: l }), { bark: pineBark(), leaf: leafMat('needle', PAL.pine, { snow, sway: 0.0003, flutter: 0.0 }) }, 90, treeFar, 110);
      SP.sapling = mkSpecies('pineS', 2, (i, l) => pineTree(seedRnd(), { H: 6 + i * 2.5, R: 0.13, lod: l }), { bark: pineBark(), leaf: leafMat('needle', PAL.pine, { snow, sway: 0.002, flutter: 0 }) }, 60, 320, 50);
      break;
    }
    case 'autumn': {
      const mk = (pal: string[]) => mkSpecies('aut', 2, (i, l) => broadTree(seedRnd(), { H: 18 + i * 3, R: 0.5 + i * 0.08, crown: 8 + i, nb: 8, cards: 120, csize: 3.8, lod: l }), { bark: oakBark(), leaf: leafMat('broad', pal) }, 90, treeFar, 110);
      SP.tree = mk(PAL.yellow); SP.tree2 = mk(PAL.orange); SP.tree3 = mk(PAL.red); SP.tree4 = mk(PAL.brown);
      SP.sapling = mkSpecies('sap', 2, (i, l) => broadTree(seedRnd(), { H: 6 + i * 1.5, R: 0.14, crown: 2.8, nb: 5, cards: 40, csize: 1.9, lod: l }), { bark: oakBark(), leaf: leafMat('broad', PAL.orange) }, 60, 300, 50);
      break;
    }
    case 'coast':
      SP.palm = mkSpecies('palm', 4, (i, l) => palmTree(seedRnd(), { H: 8 + i * 2.5, lod: l }), { bark: barkMat('barkPalm', 0.0016), leaf: leafMat('frond', PAL.palm, { sway: 0.0005, flutter: 0.06, rough: 0.5 }) }, 90, 600, 80);
      SP.tree = mkSpecies('tropical', 3, (i, l) => broadTree(seedRnd(), { H: 12 + i * 3, R: 0.32 + i * 0.05, crown: 5.5, nb: 6, cards: 80, csize: 3.4, lod: l }), { bark: barkMat('barkTrop', 0.0007), leaf: leafMat('broad', PAL.coastB) }, 80, 500, 80);
      SP.banana = mkSpecies('banana', 2, (_, l) => bananaPlant(seedRnd(), { lod: l }), { bark: barkMat('barkTrop', 0.01), leaf: leafMat('banana', PAL.banana, { sway: 0.02, flutter: 0.05, rough: 0.35 }) }, 40, 170, 30);
      break;
    case 'urban':
      SP.tree = mkSpecies('oak', 2, (i, l) => broadTree(seedRnd(), { H: 10 + i * 3, R: 0.3 + i * 0.05, crown: 5, nb: 6, cards: 70, csize: 3, lod: l }), { bark: oakBark(), leaf: leafMat('broad', PAL.bush) }, 80, 500, 80);
      break;
    case 'desert': break;
  }
  const bushPal = { mudForest: PAL.bush, jungle: PAL.jungle, pine: PAL.bush, autumn: PAL.bushA, desert: PAL.dry, snow: PAL.snowB, coast: PAL.coastB, urban: PAL.bush }[bio];
  SP.bush = mkSpecies('bush', 3, (i, l) => bushPlant(seedRnd(), { size: bio === 'desert' ? 0.9 + i * 0.3 : 1.1 + i * 0.4, lod: l, n: 18 }), { bark: barkMat('barkOak', 0.006), leaf: leafMat('bush', bushPal, { sway: 0.012, flutter: 0.03, alpha: 0.4 }) }, 40, ugFar, 30);
  if (bio === 'mudForest' || bio === 'jungle') SP.fern = mkSpecies('fern', 3, (_, l) => fernPlant(seedRnd(), { n: 12, len: 1.15, w: 0.2, lod: l, lift: 0.05 }), { leaf: leafMat('fern', PAL.fern, { sway: 0.015, flutter: 0.02, alpha: 0.4 }) }, 35, ugFar, 0);
  const gp = { mudForest: PAL.grass, jungle: PAL.grass, pine: PAL.grass, autumn: PAL.grassA, desert: PAL.grassD, snow: PAL.grassD, coast: PAL.grassD, urban: PAL.grassD }[bio];
  if (bio !== 'snow') SP.grass = mkSpecies('grass', 3, (i, l) => grassPlant(seedRnd(), { h: 0.7 + i * 0.25, lod: l }), { leaf: leafMat('grass', gp, { sway: 0.03, flutter: 0.0, alpha: 0.38, tr: false }) }, 30, ugFar - 20, 0);
  if (bio === 'mudForest' || bio === 'autumn' || bio === 'pine') {
    SP.log = mkSpecies('log', 3, (i, l) => logObj(seedRnd(), { len: 5 + i * 2.5, R: 0.32 + i * 0.1, lod: l }), { bark: barkMat(bio === 'pine' ? 'barkPine' : 'barkOak', 0) }, 70, 350, 60);
    SP.stump = mkSpecies('stump', 2, (i, l) => stumpObj(seedRnd(), { R: 0.35 + i * 0.15, lod: l }), { bark: barkMat('barkOak', 0) }, 60, 300, 40);
  }
  // rochas
  const rockName = bio === 'desert' ? 'rockStrata' : 'rock';
  const rockMat = () => { const m = makeStd(rockName, { vertexColors: true, normalScale: 1.5 }); return m; };
  const rockSpecies = (key: string, scaleDetail: number) => ({
    key, variants: [1, 2, 3, 4].map((i) => ({ lods: [{ bark: rockGeo(def.seed + i * 13 + (key === 'rockL' ? 5 : 0), scaleDetail), leaf: null, r: 1 }, { bark: rockGeo(def.seed + i * 13 + (key === 'rockL' ? 5 : 0), Math.max(1, scaleDetail - 2)), leaf: null, r: 1 }] })),
    bark: rockMat(), lod0: key === 'rockL' ? 400 : 90, far: key === 'rockS' ? 220 : key === 'rockM' ? 520 : 1400, shadow: key === 'rockS' ? 60 : 130,
  } as Species);
  SP.rockS = rockSpecies('rockS', 3); SP.rockM = rockSpecies('rockM', 3); SP.rockL = rockSpecies('rockL', 4);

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
  interface Rule { sp: string; n: number; mode: 'road' | 'field'; e0: number; e1: number; slope: number; s: [number, number]; space: number; pw?: number; sp2?: number; clump?: [number, number, number]; hmin?: number; hmax?: number; sink?: number; col?: number; tint?: (r: () => number) => THREE.Color; tilt?: number; moist?: number; maxD?: number }
  const lerpC = (a: number, b: number) => (r: () => number) => new THREE.Color(a).lerp(new THREE.Color(b), r());
  const run = (rule: Rule) => {
    const sp = SP[rule.sp]; if (!sp) return; const list: Placement[] = []; const target = Math.floor(rule.n * q); let tries = 0;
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
      const y = terrain.hAt(x, z);
      if ((rule.hmin !== undefined && y < terrain.meanY + rule.hmin) || (rule.hmax !== undefined && y > terrain.meanY + rule.hmax)) continue;
      if (inWater(x, z, y)) continue;
      if (dist < 60 && S[terrain.ridx[Math.round((z + 640) / terrain.cell) * terrain.N + Math.round((x + 640) / terrain.cell)]].pit > 0.25) continue;
      if (terrain.slopeAt(x, z) > rule.slope) continue;
      if (rule.clump) { const n = 0.5 + 0.5 * noiseC.fbm(x * rule.clump[0] + rule.clump[2], z * rule.clump[0], 3); if (n < rule.clump[1]) continue; }
      if (rule.moist !== undefined) { const m = 0.5 + 0.5 * noiseC.fbm(x * 0.012 + 40, z * 0.012, 3); if (m < rule.moist) continue; }
      const s = lerp(rule.s[0], rule.s[1], Math.pow(rnd(), rule.sp2 ?? 1.5)), rad = rule.space * s;
      if (rule.space > 0) { if (!free(x, z, rad)) continue; claim(x, z, rad); }
      const pl: Placement = { x, y: y - (rule.sink ?? 0) * s, z, s, ry: rnd() * 6.283, v: Math.floor(rnd() * sp.variants.length), tint: rule.tint ? rule.tint(rnd) : lerpC(0xe6e6e6, 0xffffff)(rnd) };
      if (rule.tilt) { pl.tiltX = (rnd() - 0.5) * rule.tilt; pl.tiltZ = (rnd() - 0.5) * rule.tilt; }
      list.push(pl);
      if (rule.col && dist < 45) colliders.push({ x, z, r: rule.col * s * (sp.variants[pl.v].lods[0].r || 1) });
    }
    fol.add(sp, list);
  };

  const T = (b: THREE.Color | number) => b;
  void T;
  const rockT = (bio === 'snow') ? lerpC(0xc8d0d8, 0xffffff) : bio === 'desert' ? lerpC(0xd8b090, 0xffe0c0) : lerpC(0x9a9a92, 0xe0ddd0);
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
      run(R({ sp: 'rockS', n: 700, e0: 1, e1: 40, s: [0.25, 0.9], space: 0.4, sink: 0.15, tint: rockT, tilt: 0.6, col: 0.55, slope: 1.5 }));
      run(R({ sp: 'rockM', n: 330, e0: 3, e1: 100, s: [1.6, 4.2], space: 1.2, sink: 0.35, tint: rockT, col: 0.7, slope: 1.5 }));
      run(R({ sp: 'rockL', n: 130, e0: 14, e1: 200, s: [7, 20], space: 0.5, sink: 2, tint: rockT, slope: 3, col: 0.7 }));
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
  return { root: fol.root, update: (cam: V3) => fol.update(cam), colliders, count: fol.total };
}
void getPBR; void smooth;
