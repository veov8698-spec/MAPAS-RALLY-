import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, smooth } from './noise';
import { makeStd, G } from './materials';
import { getPBR } from './textures';
import { bannerTex, signTex, cpTex, gantryTex, lineTex, flagTex } from './decals';
import type { Terrain } from './terrain';
import type { Road } from './road';
import type { TrackDef } from './tracks';
import type { Collider } from './vegetation';

type V3 = THREE.Vector3;
export interface Corner { i0: number; i1: number; dir: number; sev: number; radius: number }
export interface Checkpoint { i: number; x: number; y: number; z: number }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ───────── utilitários de geometria ─────────
function paint(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => number[]) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(fn(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}
function merge(list: THREE.BufferGeometry[]) {
  const ng = list.map((g) => { let x = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) x.deleteAttribute(k); if (!x.attributes.uv) x.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2)); return x; });
  return mergeGeometries(ng)!;
}
function boxGeo(w: number, h: number, d: number, tile = 2, col = [1, 1, 1]) {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return paint(g, () => col);
}
const T4 = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1))); return g; };

class InstSet {
  items: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  constructor(public geo: THREE.BufferGeometry, public mat: THREE.Material) {}
  add(x: number, y: number, z: number, ry: number, s: number | V3, c: THREE.Color | number = 0xffffff, tx = 0, tz = 0) {
    const sc = typeof s === 'number' ? V(s, s, s) : s;
    const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tx, ry, tz, 'YXZ')), sc);
    this.items.push({ m, c: new THREE.Color(c) });
  }
  build() {
    if (!this.items.length) return null;
    const im = new THREE.InstancedMesh(this.geo, this.mat, this.items.length);
    this.items.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c); });
    im.instanceMatrix.needsUpdate = true; im.instanceColor!.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
    return im;
  }
}

function netTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(235,120,20,1)'; g.lineWidth = 3;
  for (let i = -128; i < 256; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function fenceTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(170,175,180,1)'; g.lineWidth = 2.5;
  for (let i = -128; i < 256; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildProps(def: TrackDef, terrain: Terrain, road: Road, rnd: () => number, q: number, colliders: Collider[]) {
  const root = new THREE.Group(); const S = road.samples, N = S.length, bio = def.biome;
  const sets: InstSet[] = []; const mk = (g: THREE.BufferGeometry, m: THREE.Material) => { const s = new InstSet(g, m); sets.push(s); return s; };
  const yawOf = (dx: number, dz: number) => Math.atan2(dx, dz);
  const edgeLat = (p: (typeof S)[0], off: number) => p.w / 2 + def.shoulder + off;
  const forest = bio === 'mudForest' || bio === 'jungle' || bio === 'autumn';

  // ───── geometrias reutilizáveis ─────
  const coneG = merge([
    paint(new THREE.LatheGeometry([new THREE.Vector2(0.001, 0.7), new THREE.Vector2(0.05, 0.68), new THREE.Vector2(0.09, 0.45), new THREE.Vector2(0.14, 0.2), new THREE.Vector2(0.17, 0.04), new THREE.Vector2(0.001, 0.04)], 14), (_x, y) => (y > 0.27 && y < 0.38) || (y > 0.41 && y < 0.5) ? [0.95, 0.95, 0.95] : [1, 0.33, 0.04]),
    paint(boxGeo(0.4, 0.04, 0.4), () => [0.05, 0.05, 0.05]),
  ]);
  const coneS = mk(coneG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, envMapIntensity: 0.65 }));
  const barrShape = new THREE.Shape([new THREE.Vector2(-0.26, 0), new THREE.Vector2(0.26, 0), new THREE.Vector2(0.2, 0.28), new THREE.Vector2(0.13, 0.84), new THREE.Vector2(-0.13, 0.84), new THREE.Vector2(-0.2, 0.28)]);
  const barrG = (() => { const g = new THREE.ExtrudeGeometry(barrShape, { depth: 2, bevelEnabled: false }); g.translate(0, 0, -1); g.computeVertexNormals(); return paint(g, (_x, _y, z) => (Math.floor((z + 1) / 0.5) % 2 ? [0.9, 0.9, 0.88] : [0.8, 0.08, 0.06])); })();
  const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, envMapIntensity: 0.75 });
  const barrS = mk(barrG, plastic);
  const jerseyS = mk(paint(((): THREE.BufferGeometry => { const g = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.3, 0), new THREE.Vector2(0.3, 0), new THREE.Vector2(0.24, 0.3), new THREE.Vector2(0.12, 0.8), new THREE.Vector2(-0.12, 0.8), new THREE.Vector2(-0.24, 0.3)]), { depth: 3, bevelEnabled: false }); g.translate(0, 0, -1.5); g.computeVertexNormals(); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.5, u.getY(i) * 0.5); return g; })(), () => [1, 1, 1]), makeStd('concrete', { vertexColors: true }));
  const wPts = [[0, 0.52], [0, 0.6], [0.03, 0.64], [0.03, 0.7], [0, 0.74], [0, 0.82], [0.014, 0.82], [0.014, 0.74], [0.044, 0.7], [0.044, 0.64], [0.014, 0.6], [0.014, 0.52]];
  const guardG = (() => {
    const beam = new THREE.ExtrudeGeometry(new THREE.Shape(wPts.map((p) => new THREE.Vector2(p[0] - 0.12, p[1]))), { depth: 4, bevelEnabled: false }); beam.translate(0, 0, -2); beam.computeVertexNormals();
    const posts = [-1.9, 0, 1.9].map((z) => T4(boxGeo(0.1, 0.9, 0.08, 1), -0.2, 0.45, z));
    return merge([paint(beam, () => [0.8, 0.82, 0.84]), ...posts.map((g) => paint(g, () => [0.5, 0.52, 0.54]))]);
  })();
  const guardS = mk(guardG, makeStd('metal', { vertexColors: true, metal: 0.85, rough: 0.45, envI: 1.2 }));
  const tyreG = merge([0, 1, 2].map((k) => paint(T4(new THREE.TorusGeometry(0.32, 0.14, 12, 20), 0.03 * (k % 2), 0.14 + k * 0.27, 0.02 * k, Math.PI / 2), () => k === 1 ? [0.55, 0.55, 0.55] : [0.12, 0.12, 0.12])));
  const tyreS = mk(tyreG, makeStd('rubber', { vertexColors: true, rough: 0.8 }));
  const hayG = paint(T4(new THREE.CylinderGeometry(0.5, 0.5, 1.2, 18), 0, 0.5, 0, 0, 0, Math.PI / 2), () => [1, 1, 1]);
  { const u = hayG.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2, u.getY(i) * 1.2); }
  const hayS = mk(hayG, makeStd('straw', { vertexColors: true, rough: 0.95 }));
  const fenceG = merge([0, 3].map(() => paint(boxGeo(0.1, 1.25, 0.1, 1), () => [0.8, 0.8, 0.8])).map((g, i) => T4(g, 0, 0.62, i * 3 - 1.5)).concat([0.45, 0.9].map((y) => paint(T4(boxGeo(0.05, 0.14, 3.1, 1), 0.07, y, 0), () => [1, 1, 1])) as any));
  const fenceS = mk(fenceG, makeStd('woodOld', { vertexColors: true }));
  const poleG = merge([paint(new THREE.CylinderGeometry(0.04, 0.04, 3.0, 6), () => [0.9, 0.35, 0.05]) ]); T4(poleG, 0, 1.5, 0);
  const netS = mk(T4(poleG.clone(), 0, 0, 0), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
  const netTex = netTexture(); netTex.repeat.set(2, 1.2);
  const netMat = new THREE.MeshStandardMaterial({ map: netTex, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide, roughness: 0.7 });
  const netPlane = new THREE.PlaneGeometry(4, 2.3); netPlane.translate(0, 1.6, 0);
  const netSheet = new InstSet(netPlane, netMat); sets.push(netSheet);
  const postG = merge([paint(boxGeo(0.12, 1.15, 0.12, 1), () => [1, 1, 1])]); T4(postG, 0, 0.57, 0);
  const postS = mk(postG, makeStd('woodOld', { vertexColors: true }));
  const steelColumn = makeStd('metal', { color: 0x70767c, metal: 0.8, rough: 0.5 });

  // ───── curvas, severidade, sinalização ─────
  const corners: Corner[] = [];
  { let i = 0;
    while (i < N) {
      if (Math.abs(S[i].k) > 1 / 110) {
        const sg = Math.sign(S[i].k); let j = i, mk2 = 0;
        while (j < N && Math.sign(S[j].k) === sg && Math.abs(S[j].k) > 1 / 130) { mk2 = Math.max(mk2, Math.abs(S[j].k)); j++; }
        if (j - i >= 7) { const r = 1 / mk2; corners.push({ i0: i, i1: j, dir: sg, radius: r, sev: r < 14 ? 1 : r < 22 ? 2 : r < 34 ? 3 : r < 52 ? 4 : r < 80 ? 5 : 6 }); }
        i = j + 1;
      } else i++;
    } }

  // ───── proteções ao longo da pista ─────
  const dropAt = (i: number, side: number) => {
    const p = S[i], lat = edgeLat(p, 7); return p.y - terrain.hAt(p.x + p.rx * side * lat, p.z + p.rz * side * lat);
  };
  const dirt = () => new THREE.Color().setHSL(0.08, 0.2, 0.55 + 0.45 * rnd());
  const cursor = { '-1': 0, '1': 0 } as Record<string, number>;
  const kTight = 1 / 30, kMed = 1 / 85;
  for (const side of [-1, 1]) {
    let tyreAlt = 0;
    for (let i = 4; i < N - 4; i++) {
      if (i < cursor[side]) continue; const p = S[i];
      if (p.bridge || p.tunnel) continue;
      const outer = p.k > 0 ? -1 : 1, ak = Math.abs(p.k);
      let type = '';
      const drop = i % 2 === 0 ? dropAt(i, side) : 0;
      if (drop > 2.6) type = bio === 'urban' ? 'jersey' : forest && drop < 6 ? 'fence' : 'guard';
      else if (side === outer && ak > kTight) type = 'tyre';
      else if (side === outer && ak > kMed) type = forest ? (rnd() < 0.5 ? 'fence' : 'hay') : bio === 'urban' ? 'jersey' : 'plastic';
      else if (p.jump && Math.abs(i - cursor[side]) > 1 && i % 3 === 0 && rnd() < 0.7) type = 'hay';
      if (!type) continue;
      const lat = side * edgeLat(p, type === 'guard' ? 0.7 : type === 'tyre' ? 1.0 : 1.0);
      const x = p.x + p.rx * lat, z = p.z + p.rz * lat, y = terrain.hAt(x, z);
      const nx = S[Math.min(i + 2, N - 1)], nlat = side * edgeLat(nx, type === 'guard' ? 0.7 : 1.0);
      const ex = nx.x + nx.rx * nlat, ez = nx.z + nx.rz * nlat;
      const ry = yawOf(ex - x, ez - z) + (rnd() - 0.5) * 0.05; const wear = dirt();
      const tilt = rnd() < 0.08 ? (rnd() - 0.5) * 0.35 : 0;
      switch (type) {
        case 'plastic': barrS.add((x + ex) / 2, y, (z + ez) / 2, ry, V(1, 1 + (rnd() - 0.5) * 0.06, 1), wear, 0, tilt); colliders.push({ x, z, r: 0.5, soft: true }, { x: (x + ex) / 2, z: (z + ez) / 2, r: 0.5, soft: true }); cursor[side] = i + 1; break;
        case 'jersey': jerseyS.add((x + ex) / 2, y, (z + ez) / 2, ry, V(1, 1, 1.33), wear); colliders.push({ x, z, r: 0.6 }, { x: (x + ex) / 2, z: (z + ez) / 2, r: 0.6 }); cursor[side] = i + 3; break;
        case 'guard': { guardS.add((x + ex) / 2, y, (z + ez) / 2, ry, V(1, 1, Math.hypot(ex - x, ez - z) / 4), wear.clone().multiplyScalar(0.8 + 0.4 * rnd())); colliders.push({ x, z, r: 0.5 }, { x: (x + ex) / 2, z: (z + ez) / 2, r: 0.5 }); cursor[side] = i + 2; break; }
        case 'tyre': { const alt = tyreAlt++ % 2; tyreS.add(x + p.rx * side * alt * 0.7, y, z + p.rz * side * alt * 0.7, rnd() * 6.28, V(1, 0.8 + rnd() * 0.5, 1), new THREE.Color().setHSL(0, 0, 0.65 + 0.35 * rnd()), 0, 0); colliders.push({ x, z, r: 0.5, soft: true }); cursor[side] = i + 1; if (ak > 1 / 20 && alt && rnd() < 0.5) { hayS.add(x + p.rx * side * 1.4, y, z + p.rz * side * 1.4, ry + 1.57, 1, wear); colliders.push({ x: x + p.rx * side * 1.4, z: z + p.rz * side * 1.4, r: 0.7, soft: true }); } break; }
        case 'hay': hayS.add(x, y, z, ry + 1.57 + (rnd() - 0.5) * 0.3, 1, wear); colliders.push({ x, z, r: 0.7, soft: true }); cursor[side] = i + 2; break;
        case 'fence': fenceS.add((x + ex) / 2, y, (z + ez) / 2, ry, V(1, 1, 1.33), wear.clone().multiplyScalar(0.8 + 0.3 * rnd()), 0, tilt * 0.4); colliders.push({ x, z, r: 0.35 }, { x: (x + ex) / 2, z: (z + ez) / 2, r: 0.35 }); cursor[side] = i + 2; break;
      }
      // redes de proteção em quedas grandes
      if (type === 'guard' && drop > 7 && i % 4 === 0) { netS.add(x, y, z, ry, 1, 0xffffff); netSheet.add(x, y, z, ry, 1, 0xffffff); }
    }
  }
  // redes e fardos em saltos e curvas fechadas (reforço)
  corners.filter((c) => c.sev <= 3).forEach((c) => {
    const mid = Math.floor((c.i0 + c.i1) / 2), p = S[mid], side = -c.dir;
    for (let k = -3; k <= 3; k++) {
      const pp = S[clamp(mid + k * 3, 0, N - 1)], lat = side * edgeLat(pp, 3.2), x = pp.x + pp.rx * lat, z = pp.z + pp.rz * lat;
      if (!pp.bridge) { netS.add(x, terrain.hAt(x, z), z, yawOf(pp.tx, pp.tz), 1, 0xffffff); netSheet.add(x, terrain.hAt(x, z), z, yawOf(pp.tx, pp.tz), 1, 0xffffff); }
    }
    void p;
  });

  // ───── cones ─────
  const cones: { x: number; y: number; z: number; ry: number; idx: number; vx: number; vz: number; vy: number; rx: number; rz: number; state: number; wx: number; wz: number; col: THREE.Color }[] = [];
  const addCone = (x: number, z: number) => { const y = terrain.hAt(x, z); cones.push({ x, y, z, ry: rnd() * 6, idx: cones.length, vx: 0, vz: 0, vy: 0, rx: 0, rz: 0, state: 0, wx: 0, wz: 0, col: dirt() }); };
  corners.forEach((c) => { for (let i = c.i0; i < c.i1; i += c.sev <= 2 ? 3 : 5) { const p = S[i]; if (p.bridge) continue; const lat = c.dir * (p.w / 2 + 0.55); addCone(p.x + p.rx * lat, p.z + p.rz * lat); } });
  for (let i = 8; i < N - 8; i++) if (S[i].jump && i % 2 === 0) for (const sd of [-1, 1]) { const p = S[i], lat = sd * (p.w / 2 + 0.75); addCone(p.x + p.rx * lat, p.z + p.rz * lat); }
  for (let i = 0; i < N; i += 1) { const p = S[i]; if (!p.bridge || (S[i - 1] && S[i - 1].bridge)) continue; for (let k = 1; k <= 3; k++) for (const sd of [-1, 1]) { const pp = S[Math.max(0, i - k * 3)], lat = sd * (pp.w / 2 + 0.55); addCone(pp.x + pp.rx * lat, pp.z + pp.rz * lat); } }
  for (let i = 6; i < 40; i += 4) for (const sd of [-1, 1]) { const p = S[i], lat = sd * (p.w / 2 + 0.6); addCone(p.x + p.rx * lat, p.z + p.rz * lat); }
  const coneCap = Math.floor(420 * Math.max(q, 0.6)); cones.length = Math.min(cones.length, coneCap);
  const coneMesh = new THREE.InstancedMesh(coneG, coneS.mat, cones.length); coneMesh.castShadow = true; coneMesh.receiveShadow = true; coneMesh.frustumCulled = false;
  const dm = new THREE.Object3D(); const knocked: typeof cones = [];
  cones.forEach((c, i) => { dm.position.set(c.x, c.y, c.z); dm.rotation.set(0, c.ry, 0); dm.scale.setScalar(1); dm.updateMatrix(); coneMesh.setMatrixAt(i, dm.matrix); coneMesh.setColorAt(i, c.col); });
  root.add(coneMesh);

  // ───── placas de direção (pace notes) ─────
    const signPole = new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6); signPole.translate(0, 1.1, 0);
  corners.slice(0, 40).forEach((c) => {
    const i = Math.max(4, c.i0 - 40), p = S[i]; if (p.bridge) return;
    const lat = edgeLat(p, 1.6), x = p.x + p.rx * lat, z = p.z + p.rz * lat, y = terrain.hAt(x, z);
    const gr = new THREE.Group(); gr.position.set(x, y, z); gr.rotation.y = yawOf(-p.tx, -p.tz);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.04), [steelColumn, steelColumn, steelColumn, steelColumn, new THREE.MeshStandardMaterial({ map: signTex(c.dir, c.sev), roughness: 0.68, metalness: 0.08, envMapIntensity: 0.55 }), steelColumn]);
    board.position.y = 2.15; board.castShadow = true; const pole = new THREE.Mesh(signPole, steelColumn); pole.castShadow = true; board.position.z = 0.0;
    gr.add(pole, board); root.add(gr); colliders.push({ x, z, r: 0.2 });
  });

  // ───── bandeiras ─────
  const fabricNormal = getPBR('fabric').normal;
  const flagMats = [flagTex('#d41920', '#f2f2f2'), flagTex('#f2c200', '#111'), flagTex('#1b9a46', '#fff')].map((t) => {
    const m = new THREE.MeshStandardMaterial({ map: t, normalMap: fabricNormal, normalScale: new THREE.Vector2(0.32, 0.32), side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.35 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = G.uTime; sh.uniforms.uWindK = G.uWindK;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWindK;').replace('#include <begin_vertex>', `vec3 transformed=vec3(position); float fw=max(position.x,0.0); float k=(0.35+uWindK*0.65);
transformed.z+=sin(uTime*(5.0+uWindK*3.0)-position.x*5.0)*0.12*fw*k; transformed.y+=sin(uTime*4.0-position.x*4.0+1.3)*0.05*fw*k;`);
    };
    m.customProgramCacheKey = () => 'flag'; return m;
  });
  const flagGeo = new THREE.PlaneGeometry(1.3, 0.85, 12, 4); flagGeo.translate(0.65, 0, 0);
  const flagPole = new THREE.CylinderGeometry(0.03, 0.03, 3.4, 6); flagPole.translate(0, 1.7, 0);
  const placeFlag = (x: number, z: number, i: number) => {
    const y = terrain.hAt(x, z), gr = new THREE.Group(); gr.position.set(x, y, z); gr.rotation.y = rnd() * 6;
    const pole = new THREE.Mesh(flagPole, steelColumn); pole.castShadow = true;
    const fl = new THREE.Mesh(flagGeo, flagMats[i % 3]); fl.position.set(0.03, 3.0, 0); fl.castShadow = true; fl.receiveShadow = true;
    gr.add(pole, fl); root.add(gr);
  };
  corners.forEach((c, ci) => { if (c.sev > 3) return; const m = Math.floor((c.i0 + c.i1) / 2), p = S[m], lat = -c.dir * edgeLat(p, 2.4); placeFlag(p.x + p.rx * lat, p.z + p.rz * lat, ci); });

  // ───── banners de patrocinadores ─────
  const bannerGeo = new THREE.PlaneGeometry(4, 1); bannerGeo.translate(0, 1.55, 0);
  const bannerPoleG = merge([T4(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), -2, 1.1, 0), T4(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), 2, 1.1, 0)]);
  const bpS = mk(paint(bannerPoleG, () => [0.2, 0.2, 0.22]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.6 }));
  let bi = 0;
  const addBanner = (i: number, side: number, off: number) => {
    const p = S[i]; if (p.bridge || p.tunnel) return; const lat = side * edgeLat(p, off), x = p.x + p.rx * lat, z = p.z + p.rz * lat, y = terrain.hAt(x, z), ry = yawOf(p.tx, p.tz) + Math.PI / 2 * 0 + (side > 0 ? 0 : 0);
    const m = new THREE.Mesh(bannerGeo, new THREE.MeshStandardMaterial({ map: bannerTex(bi++), side: THREE.DoubleSide, roughness: 0.75, transparent: false })); m.position.set(x, y, z); m.rotation.set(0, ry + (rnd() - 0.5) * 0.08, 0); m.castShadow = true; root.add(m);
    bpS.add(x, y, z, ry, 1); colliders.push({ x: x + Math.cos(ry) * 2, z: z - Math.sin(ry) * 2, r: 0.2 }, { x: x - Math.cos(ry) * 2, z: z + Math.sin(ry) * 2, r: 0.2 });
  };
  for (let i = 8; i < 50; i += 14) { addBanner(i, -1, 2.2); addBanner(i + 7, 1, 2.2); }
  for (let i = 60; i < N - 20; i += 70 + Math.floor(rnd() * 40)) { if (Math.abs(S[i].k) < 1 / 220) addBanner(i, rnd() < 0.5 ? -1 : 1, 2.4); }
  for (let i = N - 40; i < N - 8; i += 14) { addBanner(i, -1, 2.2); addBanner(i + 7, 1, 2.2); }

  // ───── largada, chegada e checkpoints ─────
  const lights: THREE.Mesh[] = [];
  const gantry = (i: number, kind: 'start' | 'finish') => {
    const p = S[i], hw = p.w / 2 + 2.2, gr = new THREE.Group(); const y = p.y;
    gr.position.set(p.x, y, p.z); gr.rotation.y = yawOf(p.tx, p.tz);
    const mat = makeStd('metal', { color: 0x30343a, metal: 0.9, rough: 0.4 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 7, 0.55), mat); post.position.set(s * hw, 3.5, 0); post.castShadow = true; gr.add(post);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 1.2), makeStd('concrete')); base.position.set(s * hw, 0.1, 0); gr.add(base);
      colliders.push({ x: p.x + p.rx * s * hw, z: p.z + p.rz * s * hw, r: 0.8 });
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.8, 1.1, 0.8), mat); beam.position.y = 6.6; beam.castShadow = true; gr.add(beam);
    for (const sd of [1, -1]) { const ban = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 - 1, 1.0), new THREE.MeshStandardMaterial({ map: gantryTex(kind), roughness: 0.7, emissive: 0x222222, emissiveMap: gantryTex(kind) })); ban.position.set(0, 6.6, sd * 0.42); ban.rotation.y = sd > 0 ? 0 : Math.PI; gr.add(ban); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.15, 0.6), mat); top.position.y = 7.3; gr.add(top);
    if (kind === 'start') for (let k = 0; k < 5; k++) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1000, emissiveIntensity: 0.0, roughness: 0.3 }));
      l.position.set((k - 2) * 0.9, 5.7, 0.5); gr.add(l); lights.push(l);
    }
    root.add(gr);
    // faixa pintada
    const rb = [] as number[], ub = [] as number[], idx: number[] = [];
    for (let k = 0; k < 4; k++) {
      const pp = S[Math.min(N - 1, i + k)], lw = pp.w / 2;
      for (const s of [-lw, lw]) rb.push(pp.x + pp.rx * s, road.surfaceY(pp, s) + 0.04, pp.z + pp.rz * s);
      ub.push(0, k / 3, 1, k / 3); if (k < 3) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(rb, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(ub, 2)); lg.setIndex(idx); lg.computeVertexNormals();
    const lm = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ map: lineTex(kind), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); lm.receiveShadow = true; root.add(lm);
  };
  const startI = 12, finishI = N - 8;
  gantry(startI, 'start'); gantry(finishI, 'finish');
  const checkpoints: Checkpoint[] = [];
  [0.2, 0.4, 0.6, 0.8].forEach((f, n) => {
    let i = Math.floor(f * (N - 1)); for (let k = 0; k < 60 && (S[i].bridge || S[i].tunnel || Math.abs(S[i].k) > 1 / 120); k++) i++;
    const p = S[i], hw = p.w / 2 + 1.8, gr = new THREE.Group(); gr.position.set(p.x, p.y, p.z); gr.rotation.y = yawOf(p.tx, p.tz);
    const mat = makeStd('metal', { color: 0xc9a200, metal: 0.6, rough: 0.5 });
    for (const s of [-1, 1]) { const po = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.6, 8), mat); po.position.set(s * hw, 2.3, 0); po.castShadow = true; gr.add(po); colliders.push({ x: p.x + p.rx * s * hw, z: p.z + p.rz * s * hw, r: 0.3 }); }
    const cb = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.12, 0.12), mat); cb.position.y = 4.55; gr.add(cb);
    const pan = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 - 0.6, 1.4), new THREE.MeshStandardMaterial({ map: cpTex(`CP ${n + 1}`, `${Math.round(f * road.length)} m`), roughness: 0.6 }));
    pan.position.set(0, 3.8, 0); gr.add(pan); const pan2 = pan.clone(); pan2.rotation.y = Math.PI; gr.add(pan2);
    root.add(gr); checkpoints.push({ i, x: p.x, y: p.y, z: p.z });
    for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { const pp = S[Math.max(0, i - 4 - k * 3)], lat = sd * (pp.w / 2 + 0.55); addCone(pp.x + pp.rx * lat, pp.z + pp.rz * lat); }
  });

  // ───── pontes ─────
  const woody = bio !== 'urban' && def.pit < 10; const heavy = def.pit >= 10 || bio === 'urban';
  const deckMat = woody ? makeStd('wood', { side: THREE.DoubleSide, color: 0xc8b8a0 }) : makeStd('concrete', { side: THREE.DoubleSide, color: 0xbab8b0 });
  const sideMat = woody ? makeStd('woodOld', { side: THREE.DoubleSide }) : makeStd('concrete', { side: THREE.DoubleSide, color: 0x8e8c86 });
  const sweep = (i0: number, i1: number, prof: number[][], uvS = 2) => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let e = 0; e < prof.length - 1; e++) {
      const base = pos.length / 3; let acc = 0;
      for (let i = i0; i <= i1; i++) {
        const p = S[i]; if (i > i0) acc += 2;
        for (const pt of [prof[e], prof[e + 1]]) pos.push(p.x + p.rx * pt[0], p.y + pt[1], p.z + p.rz * pt[0]);
        const len = Math.hypot(prof[e + 1][0] - prof[e][0], prof[e + 1][1] - prof[e][1]);
        uv.push(0, acc / uvS, len / uvS, acc / uvS);
        if (i < i1) { const a = base + (i - i0) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  terrain.bridgeCenters.forEach((b) => {
    let i0 = b.i, i1 = b.i; while (S[i0 - 1]?.bridge) i0--; while (S[i1 + 1]?.bridge) i1++;
    const W = S[b.i].w + 1.2, hw = W / 2;
    const dk = new THREE.Mesh(sweep(i0, i1, [[-hw, -0.02], [hw, -0.02]], 2.2), deckMat); dk.receiveShadow = true; dk.castShadow = true; root.add(dk);
    const fas = new THREE.Mesh(sweep(i0, i1, [[-hw, -0.02], [-hw, heavy ? -0.9 : -0.5], [hw, heavy ? -0.9 : -0.5], [hw, -0.02]], 2.2), sideMat); fas.castShadow = true; fas.receiveShadow = true; root.add(fas);
    const rail = (side: number, y0: number, y1: number) => new THREE.Mesh(sweep(i0, i1, [[side * (hw - 0.1), y0], [side * (hw - 0.1), y1], [side * (hw - 0.04), y1], [side * (hw - 0.04), y0], [side * (hw - 0.1), y0]], 2), woody ? sideMat : steelColumn);
    for (const s of [-1, 1]) {
      for (const [a, c] of woody ? [[0.5, 0.62], [0.95, 1.07]] : [[0.9, 1.1]]) { const r = rail(s, a, c); r.castShadow = true; root.add(r); }
      for (let i = i0; i <= i1; i += 1) {
        const p = S[i], lat = s * (hw - 0.07), x = p.x + p.rx * lat, z = p.z + p.rz * lat;
        if ((i - i0) % 1 === 0) postS.add(x, p.y, z, yawOf(p.tx, p.tz), V(1, 1, 1), 0xd8cdb8);
        if ((i - i0) % 2 === 0) colliders.push({ x, z, r: 0.28 });
      }
    }
    // pilares e encontros
    const stations = [i0, Math.floor((i0 + i1) / 2), i1];
    stations.forEach((i) => {
      const p = S[i];
      for (const s of [-1, 1]) {
        const x = p.x + p.rx * s * (hw - 0.9), z = p.z + p.rz * s * (hw - 0.9), yb = terrain.hAt(x, z) - 0.8, h = p.y - 0.5 - yb;
        if (h < 0.5) continue; const r = heavy ? 0.45 : 0.2;
        const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, h, 10), woody ? sideMat : makeStd('concrete', { color: 0x9a9890 })); c.position.set(x, yb + h / 2, z); c.castShadow = true; root.add(c);
      }
    });
    for (const [i, dir] of [[i0, -1], [i1, 1]] as [number, number][]) {
      const p = S[i], x = p.x + p.tx * dir * 1.4, z = p.z + p.tz * dir * 1.4, yb = Math.min(terrain.hAt(x + p.rx * hw, z + p.rz * hw), terrain.hAt(x - p.rx * hw, z - p.rz * hw), terrain.hAt(x, z)) - 1.2;
      const h = p.y - 0.3 - yb; if (h < 0.3) continue;
      const w = new THREE.Mesh(boxGeo(W + 0.4, h, 1.6, 2.5), makeStd('rock', { color: 0xa09a90 })); w.position.set(x, yb + h / 2, z); w.rotation.y = yawOf(p.tx, p.tz); w.castShadow = true; w.receiveShadow = true; root.add(w);
    }
  });

  // ───── túneis (urbano) ─────
  const tunnelMat = makeStd('concrete', { side: THREE.DoubleSide, color: 0x8a8a85, rough: 0.85 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffcf90, emissiveIntensity: 3, roughness: 0.4 });
  const lampS = new InstSet(boxGeo(0.25, 0.1, 1.2), lampMat); sets.push(lampS);
  { let i = 0;
    while (i < N) {
      if (!S[i].tunnel) { i++; continue; } let j = i; while (j + 1 < N && S[j + 1].tunnel) j++;
      const hw = S[i].w / 2 + def.shoulder + 0.6, H = 5.6;
      const inner = [[-hw, -0.1], [-hw, H - 1], [-hw + 1, H], [hw - 1, H], [hw, H - 1], [hw, -0.1]], outer = [[-hw - 0.8, -0.4], [-hw - 0.8, H + 0.1], [hw + 0.8, H + 0.1], [hw + 0.8, -0.4]];
      const ti = new THREE.Mesh(sweep(i, j, inner, 3), tunnelMat); ti.receiveShadow = true; root.add(ti);
      const to = new THREE.Mesh(sweep(i, j, [[-hw - 0.8, -0.4], [-hw - 0.8, H + 0.8], [hw + 0.8, H + 0.8], [hw + 0.8, -0.4]], 3), tunnelMat); to.castShadow = true; to.receiveShadow = true; root.add(to);
      void outer;
      for (let k = i; k <= j; k++) { const p = S[k]; if ((k - i) % 4 === 0) { lampS.add(p.x - p.rx * 0, p.y + H - 0.2, p.z, yawOf(p.tx, p.tz), 1); lampS.add(p.x + p.rx * hw * 0.6, p.y + H - 0.2, p.z + p.rz * hw * 0.6, yawOf(p.tx, p.tz), 1); } if ((k - i) % 2 === 0) for (const s of [-1, 1]) colliders.push({ x: p.x + p.rx * s * (hw + 0.1), z: p.z + p.rz * s * (hw + 0.1), r: 0.55 }); }
      for (const e of [i, j]) { const p = S[e]; for (const s of [-1, 1]) { const f = new THREE.Mesh(boxGeo(1.8, H + 1.2, 1.6, 2), tunnelMat); f.position.set(p.x + p.rx * s * (hw + 0.4), p.y + H / 2, p.z + p.rz * s * (hw + 0.4)); f.rotation.y = yawOf(p.tx, p.tz); root.add(f); }
        const lint = new THREE.Mesh(boxGeo(hw * 2 + 3.6, 1.0, 1.6, 2), new THREE.MeshStandardMaterial({ color: 0xe8b800, roughness: 0.6 })); lint.position.set(p.x, p.y + H + 0.5, p.z); lint.rotation.y = yawOf(p.tx, p.tz); root.add(lint); }
      i = j + 1;
    } }

  // ───── viadutos ─────
  S.forEach((p, i) => {
    if (!p.over || (S[i - 1] && S[i - 1].over)) return; let j = i; while (S[j + 1]?.over) j++;
    const c = S[Math.floor((i + j) / 2)], len = (j - i) * 2 + 4, hy = c.y + 7.4, L = 120, ry = yawOf(c.tx, c.tz), grp = new THREE.Group();
    grp.position.set(c.x, hy, c.z); grp.rotation.y = ry;
    const deck = new THREE.Mesh(boxGeo(len, 1.1, L, 3), makeStd('concrete', { color: 0xa8a69e })); deck.castShadow = true; deck.receiveShadow = true; grp.add(deck);
    const rd = new THREE.Mesh(boxGeo(len - 1.2, 0.05, L - 4, 4), makeStd('asphalt', { rough: 0.4 })); rd.position.y = 0.58; rd.receiveShadow = true; grp.add(rd);
    for (const s of [-1, 1]) { const w = new THREE.Mesh(boxGeo(len, 0.9, 0.4, 2), makeStd('concrete', { color: 0x9a988f })); w.position.set(0, 1.0, s * (L / 2 - 0.3)); grp.add(w); }
    for (const lz of [-L / 2 + 6, -c.w / 2 - 4.5, c.w / 2 + 4.5, L / 2 - 6]) for (const lx of [-len / 2 + 1.2, len / 2 - 1.2]) {
      const gx = c.x + Math.cos(ry) * lx + Math.sin(ry) * lz, gz = c.z - Math.sin(ry) * lx + Math.cos(ry) * lz, gy = terrain.hAt(gx, gz) - 1;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, hy - gy, 12), makeStd('concrete', { color: 0x98968e })); col.position.set(lx, -(hy - gy) / 2 + 0.0, lz); col.castShadow = true; grp.add(col);
      if (Math.abs(lz) < 20) colliders.push({ x: gx, z: gz, r: 0.95 });
    }
    root.add(grp);
  });

  // ───── complexo industrial ─────
  if (bio === 'urban') buildIndustrial(def, terrain, road, rnd, root, colliders, mk, q);

  sets.forEach((s) => { const m = s.build(); if (m) root.add(m); });

  // ───── cones dinâmicos ─────
  const gtmp = { y: 0, surf: 0, onRoad: false, bridge: false, ni: 0 };
  function update(dt: number, cx: number, cz: number, vx: number, vz: number, speed: number) {
    // detecção de impacto
    if (speed > 2) for (const c of cones) {
      if (c.state !== 0) continue; const dx = c.x - cx, dz = c.z - cz; if (dx * dx + dz * dz > 6.25) continue;
      c.state = 1; const l = Math.hypot(dx, dz) || 1; const k = Math.min(1.1, speed * 0.4 + 2);
      c.vx = vx * 0.7 + (dx / l) * k * 2; c.vz = vz * 0.7 + (dz / l) * k * 2; c.vy = 3 + speed * 0.12; c.wx = (rnd() - 0.5) * 14; c.wz = (rnd() - 0.5) * 14; knocked.push(c);
    }
    for (let k = knocked.length - 1; k >= 0; k--) {
      const c = knocked[k];
      if (c.state === 1) {
        c.vy -= 9.81 * dt; c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt; c.rx += c.wx * dt; c.rz += c.wz * dt;
        terrain.ground(c.x, c.z, gtmp as any);
        if (c.y < gtmp.y + 0.18) { c.y = gtmp.y + 0.18; c.vy *= -0.3; c.vx *= 0.7; c.vz *= 0.7; c.wx *= 0.5; c.wz *= 0.5; if (Math.abs(c.vy) < 0.8 && Math.hypot(c.vx, c.vz) < 1.2) { c.state = 2; c.rx = Math.round(c.rx / 1.5708) * 1.5708 + 1.5708 * 0; c.rz = 1.4; c.y = gtmp.y + 0.12; } }
      }
      dm.position.set(c.x, c.y, c.z); dm.rotation.set(c.rx, c.ry, c.rz); dm.updateMatrix(); coneMesh.setMatrixAt(c.idx, dm.matrix); coneMesh.instanceMatrix.needsUpdate = true;
      if (c.state === 2) knocked.splice(k, 1);
    }
  }
  const setStartLights = (n: number, green = false) => lights.forEach((l, i) => { const m = l.material as THREE.MeshStandardMaterial; m.emissive.set(green ? 0x20ff40 : 0xff1000); m.emissiveIntensity = green ? 4 : i < n ? 5 : 0; });
  void smooth; void getPBR;
  return { root, update, checkpoints, corners, startI, finishI, setStartLights, coneCount: cones.length };
}

// ═════════════ Complexo industrial ═════════════
function buildIndustrial(def: TrackDef, terrain: Terrain, road: Road, rnd: () => number, root: THREE.Group, colliders: Collider[], mk: (g: THREE.BufferGeometry, m: THREE.Material) => InstSet, q: number) {
  const S = road.samples; const placed: { x: number; z: number; r: number }[] = [];
  const corr = ['#4f6f86', '#8c4a34', '#6b6f72', '#2f5c4a', '#8a7a52'].map((c) => makeStd('corrugated', { color: new THREE.Color(c).getHex(), metal: 0.5, rough: 0.55 }));
  const brick = makeStd('brick'); const conc = [0xa8a69c, 0x8f8d86, 0xbdbab0].map((c) => makeStd('concrete', { color: c }));
  const glass = new THREE.MeshStandardMaterial({ color: 0x1c2a36, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.6 });
  const metal = makeStd('metal', { color: 0x8a8f94, metal: 0.8, rough: 0.5 }); const rustM = makeStd('metalRust', { color: 0xb0704c, metal: 0.6, rough: 0.7 });
  const doorM = makeStd('corrugated', { color: 0x2a3036, metal: 0.6, rough: 0.5 });
  const target = Math.floor(46 * q); let tries = 0, count = 0;
  const probe = (x: number, z: number, w: number, d: number, ry: number) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const px = x + (a * w / 2) * c + (b * d / 2) * s, pz = z - (a * w / 2) * s + (b * d / 2) * c;
      if (terrain.distAt(px, pz) < def.width / 2 + def.shoulder + 11 || Math.abs(px) > 610 || Math.abs(pz) > 610) return false;
    }
    return true;
  };
  while (count < target && tries++ < 3000) {
    const x = (rnd() - 0.5) * 1150, z = (rnd() - 0.5) * 1150; const dist = terrain.distAt(x, z); if (dist > 150) { if (rnd() < 0.7) continue; }
    // alinha com a rua mais próxima
    const k = Math.round((z + 640) / terrain.cell) * terrain.N + Math.round((x + 640) / terrain.cell); const near = dist < 90 ? S[terrain.ridx[k]] : null;
    const ry = near ? Math.atan2(near.tx, near.tz) + (rnd() < 0.5 ? 0 : Math.PI / 2) : rnd() * 3.14;
    const kind = rnd(); const w = 22 + rnd() * 38, d = 28 + rnd() * 50, h = kind < 0.55 ? 8 + rnd() * 5 : 12 + rnd() * 10;
    const rad = Math.hypot(w, d) / 2;
    if (!probe(x, z, w, d, ry) || placed.some((o) => Math.hypot(o.x - x, o.z - z) < (o.r + rad) * 0.85)) continue;
    // terreno plano
    let hmax = -1e9, hmin = 1e9; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const hh = terrain.hAt(x + a * w / 2, z + b * d / 2); hmax = Math.max(hmax, hh); hmin = Math.min(hmin, hh); }
    if (hmax - hmin > 3.5) continue;
    placed.push({ x, z, r: rad }); count++;
    const g = new THREE.Group(); g.position.set(x, hmax, z); g.rotation.y = ry; root.add(g);
    const found = new THREE.Mesh(boxGeo(w + 0.6, 4 + (hmax - hmin), d + 0.6, 4), conc[0]); found.position.y = -(4 + (hmax - hmin)) / 2 + 0.6; found.receiveShadow = true; g.add(found);
    if (kind < 0.55) { // galpão
      const wall = corr[Math.floor(rnd() * corr.length)];
      const body = new THREE.Mesh(boxGeo(w, h, d, 2.2), wall); body.position.y = h / 2; body.castShadow = true; body.receiveShadow = true; g.add(body);
      const roof = new THREE.Mesh((() => { const sh = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.4, 0), new THREE.Vector2(w / 2 + 0.4, 0), new THREE.Vector2(0, 2.6)]); const e = new THREE.ExtrudeGeometry(sh, { depth: d + 0.8, bevelEnabled: false }); e.translate(0, 0, -d / 2 - 0.4); const u = e.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.2, u.getY(i) * 0.2); return e; })(), metal);
      roof.position.y = h; roof.castShadow = true; g.add(roof);
      for (let i = 0; i < 3; i++) { const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.9, 10), rustM); vent.position.set((rnd() - 0.5) * w * 0.6, h + 2.6, (rnd() - 0.5) * d * 0.7); g.add(vent); }
      const band = new THREE.Mesh(boxGeo(w + 0.05, 1.4, d + 0.05, 2), glass); band.scale.set(0.999, 1, 0.999); band.position.y = h - 2.2; band.visible = false; g.add(band);
      for (const sd of [-1, 1]) { const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 1.3, 0.1), glass); win.position.set(0, h - 2.4, sd * (d / 2 + 0.05)); g.add(win); const dr = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 0.12), doorM); dr.position.set((rnd() - 0.5) * w * 0.4, 2.5, sd * (d / 2 + 0.06)); g.add(dr); }
    } else if (kind < 0.8) { // fábrica de tijolos + chaminé
      const body = new THREE.Mesh(boxGeo(w, h, d, 2.4), brick); body.position.y = h / 2; body.castShadow = true; body.receiveShadow = true; g.add(body);
      const cap = new THREE.Mesh(boxGeo(w + 0.5, 0.6, d + 0.5, 3), conc[1]); cap.position.y = h + 0.3; g.add(cap);
      for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) { const win = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 0.1), glass); win.position.set(-w / 2 + (i + 0.5) * w / 4, h * 0.6, sd * (d / 2 + 0.05)); g.add(win); }
      const chH = 28 + rnd() * 14, ch = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.8, chH, 16), brick); ch.position.set(w * 0.3, h + chH / 2, d * 0.2); ch.castShadow = true; g.add(ch);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.1, 0.7, 16), conc[2]); rim.position.set(w * 0.3, h + chH, d * 0.2); g.add(rim);
      for (let i = 0; i < 3; i++) { const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, d * 0.6, 10), rustM); pipe.rotation.x = Math.PI / 2; pipe.position.set(-w / 2 - 0.5, 3 + i * 1.1, 0); g.add(pipe); }
    } else { // tanques e silos
      const n = 2 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const r = 4 + rnd() * 3, hh = 10 + rnd() * 10, tk = new THREE.Mesh(new THREE.CylinderGeometry(r, r, hh, 24), rnd() < 0.5 ? metal : rustM);
        tk.position.set((i - (n - 1) / 2) * (r * 2 + 2), hh / 2, 0); tk.castShadow = true; tk.receiveShadow = true; g.add(tk);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), metal); dome.position.set(tk.position.x, hh, 0); dome.scale.y = 0.35; g.add(dome);
        const ladder = new THREE.Mesh(boxGeo(0.4, hh, 0.1, 1), metal); ladder.position.set(tk.position.x + r + 0.1, hh / 2, 0); g.add(ladder);
      }
      const walkway = new THREE.Mesh(boxGeo((n) * 12, 0.15, 1.1, 1), metal); walkway.position.set(0, 9, 5.6); g.add(walkway);
    }
    colliders.push({ x, z, r: rad * 0.55 }, ...[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0], [-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]].map(([a, b]) => ({ x: x + (a * w) * Math.cos(ry) + (b * d) * Math.sin(ry), z: z - (a * w) * Math.sin(ry) + (b * d) * Math.cos(ry), r: Math.min(w, d) * 0.5 })));
  }
  // contêineres empilhados e muros de proteção
  const palette = [0xb4361e, 0x1f5f8b, 0x2e7d4f, 0xd09a1c, 0x6b6f72, 0x8a2f2f];
  const contS = mk((() => { const g = boxGeo(2.4, 2.6, 6.1, 2.4); return g; })(), makeStd('corrugated', { vertexColors: true, metal: 0.5, rough: 0.6 }));
  for (let n = 0; n < 34 * q; n++) {
    const i = Math.floor(rnd() * S.length), p = S[i], side = rnd() < 0.5 ? -1 : 1, lat = side * (p.w / 2 + def.shoulder + 9 + rnd() * 18);
    const x = p.x + p.rx * lat, z = p.z + p.rz * lat; if (p.bridge || p.tunnel || p.over || terrain.distAt(x, z) < p.w / 2 + def.shoulder + 7 || placed.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 6)) continue;
    const y = terrain.hAt(x, z), ry = Math.atan2(p.tx, p.tz) + (rnd() < 0.3 ? 1.5708 : 0); const col = new THREE.Color(palette[Math.floor(rnd() * palette.length)]).multiplyScalar(0.6 + 0.4 * rnd());
    const stack = 1 + Math.floor(rnd() * 3); for (let s = 0; s < stack; s++) contS.add(x, y + 1.3 + s * 2.6, z, ry + (rnd() - 0.5) * 0.06, 1, col);
    colliders.push({ x, z, r: 2.2 }); placed.push({ x, z, r: 4 });
  }
  const jers = mk(paint((() => { const g = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.3, 0), new THREE.Vector2(0.3, 0), new THREE.Vector2(0.24, 0.3), new THREE.Vector2(0.12, 1.2), new THREE.Vector2(-0.12, 1.2), new THREE.Vector2(-0.24, 0.3)]), { depth: 3, bevelEnabled: false }); g.translate(0, 0, -1.5); g.computeVertexNormals(); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.5, u.getY(i) * 0.5); return g; })(), () => [1, 1, 1]), makeStd('concrete', { vertexColors: true }));
  const fenceTex = fenceTexture(); fenceTex.repeat.set(6, 2);
  const chain = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 });
  const chainG = new THREE.PlaneGeometry(4, 2.2); chainG.translate(0, 1.1, 0);
  const chS = mk(chainG, chain);
  for (let i = 10; i < S.length - 10; i += 2) {
    const p = S[i]; if (p.bridge || p.tunnel || p.over) continue;
    for (const side of [-1, 1]) {
      if (((i * 7 + (side > 0 ? 3 : 0)) % 61) > 22) continue;
      const lat = side * (p.w / 2 + def.shoulder + 4.6), x = p.x + p.rx * lat, z = p.z + p.rz * lat; if (terrain.distAt(x, z) < p.w / 2 + def.shoulder + 3) continue;
      const y = terrain.hAt(x, z), ry = Math.atan2(p.tx, p.tz);
      if (i % 4 === 0) { chS.add(x, y, z, ry + 0.0, 1, 0xffffff); const e = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6), metal); e.position.set(x, y + 1.15, z); root.add(e); colliders.push({ x, z, r: 0.35 }); }
    }
  }
  void rnd; for (const s of [] as number[]) void s; void jers;
}
