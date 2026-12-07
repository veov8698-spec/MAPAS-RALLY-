import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeStd } from './materials';
import { decalTex } from './decals';
import { clamp, lerp } from './noise';
import { SURF } from './tracks';
import type { Collider } from './vegetation';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ═══════════════ Superfícies ═══════════════
export const SURF_INFO: Record<number, { grip: number; roll: number; name: string; fx: string }> = {
  [SURF.MUD]: { grip: 0.6, roll: 0.075, name: 'Lama', fx: 'mud' },
  [SURF.DIRT]: { grip: 0.82, roll: 0.035, name: 'Terra', fx: 'dust' },
  [SURF.GRAVEL]: { grip: 0.74, roll: 0.04, name: 'Cascalho', fx: 'gravel' },
  [SURF.SAND]: { grip: 0.66, roll: 0.07, name: 'Areia', fx: 'sand' },
  [SURF.SNOW]: { grip: 0.5, roll: 0.06, name: 'Neve', fx: 'snow' },
  [SURF.ICE]: { grip: 0.2, roll: 0.012, name: 'Gelo', fx: 'ice' },
  [SURF.ASPHALT]: { grip: 1.05, roll: 0.014, name: 'Asfalto', fx: 'spray' },
  [SURF.GRASS]: { grip: 0.6, roll: 0.05, name: 'Vegetação', fx: 'leaf' },
  [SURF.WOOD]: { grip: 0.72, roll: 0.02, name: 'Ponte', fx: 'none' },
  [SURF.ROCK]: { grip: 0.85, roll: 0.03, name: 'Rocha', fx: 'gravel' },
  [SURF.CONCRETE]: { grip: 0.95, roll: 0.015, name: 'Concreto', fx: 'spray' },
};

// ═══════════════ Modelo do carro (buggy de rali) ═══════════════
export interface CarModel {
  group: THREE.Group; wheels: { steer: THREE.Group; spin: THREE.Group; pivot: THREE.Group }[]; body: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial; brake: THREE.MeshStandardMaterial; links: { a: THREE.Vector3; b: () => THREE.Vector3; m: THREE.Mesh }[];
  headlight: THREE.SpotLight; wheelPos: THREE.Vector3[];
}
export const WB = 2.9, TRACK = 1.9, WR = 0.42, REST = 0.62;

function tubeMesh(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const len = a.distanceTo(b); const g = new THREE.CylinderGeometry(r, r, 1, 8); const m = new THREE.Mesh(g, mat);
  placeTube(m, a, b, r); void len; m.castShadow = true; return m;
}
function placeTube(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const d = V().subVectors(b, a), len = d.length() || 0.001;
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.divideScalar(len)); m.scale.set(1, len, 1); void r;
}

export function buildCar(): CarModel {
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0f, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1.3 });
  const red = new THREE.MeshPhysicalMaterial({ color: 0xc4121a, roughness: 0.38, metalness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 1.2 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4, metalness: 0.2 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f95, roughness: 0.32, metalness: 0.95, envMapIntensity: 1.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.7, metalness: 0.4 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b141c, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.72, envMapIntensity: 2.2, clearcoat: 1 });
  const prof = new THREE.Shape([[-2.0, 0.42], [2.05, 0.42], [2.18, 0.6], [2.12, 0.82], [1.45, 0.98], [0.7, 1.06], [-0.2, 1.1], [-1.2, 1.08], [-1.9, 0.96], [-2.06, 0.7]].map((p) => new THREE.Vector2(p[0], p[1])));
  const tub = new THREE.ExtrudeGeometry(prof, { depth: 1.5, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.08, bevelSegments: 3, curveSegments: 4 });
  tub.rotateY(-Math.PI / 2); tub.translate(0.75, 0, 0); tub.computeVertexNormals();
  const tubM = new THREE.Mesh(tub, bodyMat); tubM.castShadow = true; tubM.receiveShadow = true; body.add(tubM);
  // bandas vermelhas laterais e nariz
  for (const s of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 2.6), red); stripe.position.set(s * 0.93, 0.7, 0.1); body.add(stripe);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 2.4), white); sill.position.set(s * 0.94, 0.5, 0.0); body.add(sill);
  }
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.26), red); nose.position.set(0, 0.62, 2.2); nose.castShadow = true; body.add(nose);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.9), red); hood.position.set(0, 1.04, 1.15); hood.rotation.x = -0.18; body.add(hood);
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.34, 0.8), red); scoop.position.set(0, 1.9, -0.55); scoop.castShadow = true; body.add(scoop);
  const scoopHole = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.04), dark); scoopHole.position.set(0, 1.9, -0.14); body.add(scoopHole);
  // para-lamas largos
  const wp = [V(-TRACK / 2 - 0.05, 0, WB / 2), V(TRACK / 2 + 0.05, 0, WB / 2), V(-TRACK / 2 - 0.05, 0, -WB / 2), V(TRACK / 2 + 0.05, 0, -WB / 2)];
  wp.forEach((p, i) => {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 1.2), bodyMat); f.position.set(p.x + (p.x < 0 ? -0.05 : 0.05), 0.98, p.z); f.castShadow = true; body.add(f);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.04, 6, 18, Math.PI), red); arch.rotation.y = Math.PI / 2; arch.position.set(p.x + (p.x < 0 ? -0.26 : 0.26), 0.98 - 0.0, p.z); arch.rotation.z = 0; body.add(arch);
    void i;
  });
  // gaiola de proteção
  const cage: [number[], number[]][] = [
    [[0.74, 1.05, 0.62], [0.66, 1.78, -0.12]], [[-0.74, 1.05, 0.62], [-0.66, 1.78, -0.12]],
    [[0.66, 1.78, -0.12], [0.66, 1.8, -1.1]], [[-0.66, 1.78, -0.12], [-0.66, 1.8, -1.1]],
    [[0.74, 1.08, -1.0], [0.66, 1.8, -1.1]], [[-0.74, 1.08, -1.0], [-0.66, 1.8, -1.1]],
    [[0.66, 1.78, -0.12], [-0.66, 1.78, -0.12]], [[0.66, 1.8, -1.1], [-0.66, 1.8, -1.1]], [[0.66, 1.79, -0.6], [-0.66, 1.79, -0.6]],
    [[0.74, 1.1, -1.0], [0.6, 1.05, -1.85]], [[-0.74, 1.1, -1.0], [-0.6, 1.05, -1.85]],
    [[0.66, 1.8, -1.1], [0.6, 1.05, -1.85]], [[-0.66, 1.8, -1.1], [-0.6, 1.05, -1.85]],
    [[0.7, 1.1, 0.5], [-0.66, 1.7, -0.1]], [[-0.7, 1.1, 0.5], [0.66, 1.7, -0.1]],
    [[0.76, 0.75, 0.55], [0.76, 1.08, 0.58]], [[-0.76, 0.75, 0.55], [-0.76, 1.08, 0.58]],
  ];
  cage.forEach(([a, b]) => body.add(tubeMesh(V(...a), V(...b), 0.034, red)));
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 1.0), bodyMat); roof.position.set(0, 1.82, -0.62); roof.castShadow = true; body.add(roof);
  const wind = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), glass); wind.position.set(0, 1.4, 0.26); wind.rotation.x = -0.82; body.add(wind);
  for (const s of [-1, 1]) { const win = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5), glass); win.position.set(s * 0.76, 1.35, -0.2); win.rotation.y = s * Math.PI / 2; body.add(win); }
  // interior
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.2), dark); seat.position.set(-0.3, 1.0, -0.45); body.add(seat);
  const seat2 = seat.clone(); seat2.position.x = 0.3; body.add(seat2);
  // asa traseira
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 0.38), bodyMat); wing.position.set(0, 1.5, -2.1); wing.castShadow = true; body.add(wing);
  for (const s of [-1, 1]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.5), red); pl.position.set(s * 0.85, 1.45, -2.1); body.add(pl); body.add(tubeMesh(V(s * 0.5, 1.0, -1.85), V(s * 0.6, 1.45, -2.1), 0.03, steel)); }
  const exh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.5, 12), steel); exh.rotation.x = Math.PI / 2; exh.position.set(0.4, 0.55, -2.15); body.add(exh);
  // luzes
  const lampM = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff2d8, emissiveIntensity: 2.4, roughness: 0.2 });
  for (const x of [-0.55, -0.2, 0.2, 0.55]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 14), lampM); l.rotation.x = Math.PI / 2; l.position.set(x, 0.82, 2.17); body.add(l); }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.07, 0.07), lampM); bar.position.set(0, 1.72, 0.0); body.add(bar);
  const brake = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff0000, emissiveIntensity: 0.6, roughness: 0.3 });
  const tl = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.07, 0.04), brake); tl.position.set(0, 1.0, -2.12); body.add(tl);
  const headlight = new THREE.SpotLight(0xfff0d8, 220, 100, 0.45, 0.6, 1.4); headlight.position.set(0, 1.0, 2.0); headlight.target.position.set(0, 0.2, 30); headlight.castShadow = false;
  body.add(headlight, headlight.target);
  // decalques
  const mkDecal = (text: string, color: string, bg: string, w: number, h: number, x: number, y: number, z: number, ry: number, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: decalTex(text, color, bg), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); body.add(m);
  };
  for (const s of [-1, 1]) {
    mkDecal('201', '#ffffff', 'rgba(0,0,0,0)', 0.55, 0.28, s * 0.96, 0.8, -0.05, s * Math.PI / 2);
    mkDecal('VOLTRA', '#ffffff', 'rgba(196,22,28,0.95)', 0.9, 0.22, s * 0.96, 0.62, 0.9, s * Math.PI / 2);
    mkDecal('KAIRO', '#ffd400', 'rgba(10,10,12,0.9)', 0.7, 0.16, s * 0.96, 0.7, -1.2, s * Math.PI / 2);
  }
  mkDecal('APEX', '#ffffff', 'rgba(196,22,28,0.95)', 0.6, 0.3, 0, 1.115, 1.1, 0, -Math.PI / 2 + 0.18);
  // rodas
  const tyreMat = makeStd('rubber', { rough: 0.85 }); const rimMat = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.35, metalness: 0.9, envMapIntensity: 1.3 });
  const tyreGeo = (() => {
    const pts = [[0.27, -0.17], [0.35, -0.18], [0.41, -0.14], [0.435, -0.06], [0.44, 0], [0.435, 0.06], [0.41, 0.14], [0.35, 0.18], [0.27, 0.17]].map((p) => new THREE.Vector2(p[0], p[1]));
    const lathe = new THREE.LatheGeometry(pts, 36); lathe.rotateZ(Math.PI / 2);
    const lugs: THREE.BufferGeometry[] = [lathe.toNonIndexed()];
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2; for (const s of [-1, 1]) {
        const b = new THREE.BoxGeometry(0.12, 0.05, 0.11); b.rotateZ(s * 0.5); b.translate(s * 0.095, 0.455, 0); b.rotateX(a + (s > 0 ? 0 : 0.1)); lugs.push(b.toNonIndexed());
      }
    }
    return mergeGeometries(lugs.map((g) => { g.deleteAttribute('uv'); return g; }))!;
  })();
  (tyreGeo as THREE.BufferGeometry).setAttribute('uv', new THREE.BufferAttribute(new Float32Array(tyreGeo.attributes.position.count * 2), 2));
  const rimGeo = (() => {
    const c = new THREE.CylinderGeometry(0.28, 0.28, 0.3, 28, 1, true); c.rotateZ(Math.PI / 2);
    const lip = new THREE.TorusGeometry(0.27, 0.025, 8, 28); lip.rotateY(Math.PI / 2); const lipR = lip.clone(); lip.translate(0.14, 0, 0); lipR.translate(-0.14, 0, 0);
    const parts: THREE.BufferGeometry[] = [c, lip, lipR];
    for (let i = 0; i < 6; i++) { const sp = new THREE.BoxGeometry(0.05, 0.5, 0.07); sp.rotateX((i / 6) * Math.PI); sp.translate(0.08, 0, 0); parts.push(sp); }
    const hub = new THREE.CylinderGeometry(0.07, 0.07, 0.24, 12); hub.rotateZ(Math.PI / 2); hub.translate(0.05, 0, 0); parts.push(hub);
    return mergeGeometries(parts.map((g) => { const x = g.index ? g.toNonIndexed() : g; x.deleteAttribute('uv'); return x; }))!;
  })();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20), new THREE.MeshStandardMaterial({ color: 0x777b80, metalness: 0.9, roughness: 0.4 })); disc.rotation.z = Math.PI / 2;
  const wheels: CarModel['wheels'] = [];
  wp.forEach((p) => {
    const pivot = new THREE.Group(), steer = new THREE.Group(), spin = new THREE.Group();
    pivot.position.copy(p); pivot.add(steer); steer.add(spin);
    const tyre = new THREE.Mesh(tyreGeo, tyreMat); tyre.castShadow = true; tyre.receiveShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat); rim.castShadow = true; if (p.x < 0) { rim.rotation.y = Math.PI; }
    const d = disc.clone(); spin.add(tyre, rim, d); if (p.x < 0) tyre.rotation.y = Math.PI;
    group.add(pivot); wheels.push({ steer, spin, pivot });
  });
  // suspensão visível
  const links: CarModel['links'] = [];
  const armMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.5, metalness: 0.7 });
  const springMat = new THREE.MeshStandardMaterial({ color: 0xe8b000, roughness: 0.4, metalness: 0.5 });
  wp.forEach((p, i) => {
    const sx = p.x < 0 ? -1 : 1;
    const hub = () => wheels[i].pivot.position.clone().add(V(-sx * 0.22, 0, 0));
    for (const dz of [-0.35, 0.35]) {
      const up = V(sx * 0.35, 0.72, p.z + dz * 0.6 * 0), lo = V(sx * 0.3, 0.44, p.z + dz);
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 6), armMat); a.castShadow = true; group.add(a); links.push({ a: lo, b: hub, m: a });
      void up;
    }
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8), springMat); sh.castShadow = true; group.add(sh); links.push({ a: V(sx * 0.5, 1.0, p.z), b: () => wheels[i].pivot.position.clone().add(V(-sx * 0.15, 0.1, 0)), m: sh });
  });
  return { group, wheels, body, bodyMat, brake, links, headlight, wheelPos: wp };
}

// ═══════════════ Física arcade/sim híbrida ═══════════════
export interface Input { throttle: number; brake: number; steer: number; hand: number }
export interface GroundQ { y: number; surf: number; onRoad: boolean; bridge: boolean; ni: number }
export interface WheelState { pos: THREE.Vector3; grounded: boolean; slip: number; spin: number; surf: number; compress: number; y: number }

export class CarPhysics {
  pos = V(); vel = V(); yaw = 0; yawRate = 0; up = V(0, 1, 0); fwd = V(0, 0, 1); lft = V(1, 0, 0);
  steer = 0; speed = 0; fSpeed = 0; lSpeed = 0; rpm = 0.2; gear = 1; grounded = true; airTime = 0;
  wheels: WheelState[] = [0, 1, 2, 3].map(() => ({ pos: V(), grounded: true, slip: 0, spin: 0, surf: 1, compress: 0, y: 0 }));
  pitch = 0; roll = 0; impact = 0; slipAngle = 0; wheelSpin = 0; surface = 1; onRoad = true; flipTimer = 0; vSpeedAir = 0;
  private grid = new Map<number, Collider[]>(); private g: GroundQ = { y: 0, surf: 1, onRoad: true, bridge: false, ni: 0 };
  private tmpN = V(); private tmpF = V(); private tmpL = V();
  wet = 0; soft = 1;
  constructor(private ground: (x: number, z: number, o: GroundQ) => GroundQ, colliders: Collider[]) {
    for (const c of colliders) { const k = this.key(c.x, c.z); const l = this.grid.get(k); if (l) l.push(c); else this.grid.set(k, [c]); }
  }
  key(x: number, z: number) { return Math.floor(x / 12) * 4096 + Math.floor(z / 12); }
  place(x: number, y: number, z: number, yaw: number) {
    this.pos.set(x, y + REST, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.yawRate = 0; this.up.set(0, 1, 0); this.steer = 0; this.flipTimer = 0;
  }
  private surfInfo(s: number) { const i = SURF_INFO[s] ?? SURF_INFO[1]; let grip = i.grip; if (this.wet > 0 && (s === SURF.ASPHALT || s === SURF.CONCRETE || s === SURF.DIRT)) grip *= 1 - 0.22 * this.wet; return { grip, roll: i.roll }; }

  step(dt: number, inp: Input) {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.fwd.set(sy, 0, cy); this.lft.set(cy, 0, -sy);
    // pontos de contato
    const offs = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
    const hs: number[] = []; let hAvg = 0, surfMain = 1, onRoad = false;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], ox = offs[i][0] * TRACK / 2, oz = offs[i][1] * WB / 2;
      w.pos.set(this.pos.x + this.lft.x * -ox + this.fwd.x * oz, 0, this.pos.z + this.lft.z * -ox + this.fwd.z * oz);
      this.ground(w.pos.x, w.pos.z, this.g); w.y = this.g.y; w.surf = this.g.surf; hs.push(this.g.y); hAvg += this.g.y / 4;
      if (i === 2 || i === 3) { surfMain = this.g.surf; } if (this.g.onRoad) onRoad = true;
    }
    this.onRoad = onRoad; this.surface = surfMain;
    const hF = (hs[0] + hs[1]) / 2, hR = (hs[2] + hs[3]) / 2, hL = (hs[0] + hs[2]) / 2, hRg = (hs[1] + hs[3]) / 2;
    // hs[0] = esquerda-frente (ox=-1 → -(-1)*TRACK/2*lft → +lft). esquerda = +lft
    const slopeF = (hF - hR) / WB, slopeL = (hL - hRg) / TRACK;
    const n = this.tmpN.set(-(slopeF * this.fwd.x + slopeL * this.lft.x), 1, -(slopeF * this.fwd.z + slopeL * this.lft.z)).normalize();
    const h = this.pos.y - hAvg;
    const contact = h < REST + 0.12;
    this.grounded = contact;
    // atitude suave
    const k = 1 - Math.exp(-(contact ? 14 : 2.2) * dt);
    if (contact) this.up.lerp(n, k); else this.up.lerp(V(0, 1, 0).addScaledVector(this.vel.clone().normalize(), 0.25).normalize(), k * 0.5);
    this.up.normalize();
    for (let i = 0; i < 4; i++) { const w = this.wheels[i]; w.grounded = contact && this.pos.y - w.y < REST + 0.25 + (i < 2 ? 0.1 : 0); w.compress = clamp(1 - (this.pos.y - hs[i] - 0.15) / (REST + 0.1), 0, 1.3); }
    const info = this.surfInfo(surfMain);
    const gravity = 9.81;
    // projeções no plano do solo
    const fP = this.tmpF.copy(this.fwd).addScaledVector(n, -this.fwd.dot(n)).normalize();
    const lP = this.tmpL.crossVectors(n, fP).normalize();
    let vf = this.vel.dot(fP), vl = this.vel.dot(lP);
    this.fSpeed = vf; this.lSpeed = vl;
    if (contact) {
      // mola vertical ao longo da normal
      const vn = this.vel.dot(n);
      const comp = REST - h;
      let a = 0;
      if (comp > -0.1) a = clamp(230 * comp - 30 * vn, -40, 120);
      if (h < 0.32) { this.pos.y += (0.32 - h); if (vn < 0) { this.vel.addScaledVector(n, -vn * 1.12); this.impact = Math.max(this.impact, -vn * 0.15); } }
      this.vel.addScaledVector(n, a * dt);
      // gravidade tangencial é obtida pela diferença (gravidade total - reação normal)
      this.vel.y -= gravity * dt; this.vel.addScaledVector(n, gravity * n.y * dt);
      // controle
      const grip = info.grip;
      const v = Math.abs(vf);
      const steerMax = lerp(0.5, 0.075, clamp(v / 52, 0, 1) ** 0.6);
      const steerWant = -inp.steer * steerMax;
      this.steer += (steerWant - this.steer) * (1 - Math.exp(-9 * dt));
      // motor
      const gearTop = [0, 14, 24, 35, 48, 66];
      let gear = 1; while (gear < 5 && v > gearTop[gear]) gear++;
      this.gear = gear; const lo = gearTop[gear - 1], hi = gearTop[gear];
      const rpmT = clamp(0.28 + 0.72 * (v - lo) / (hi - lo + 0.001), 0.2, 1);
      this.rpm += ((inp.throttle > 0.05 ? Math.max(rpmT, 0.35 + 0.65 * inp.throttle * 0.6) : rpmT * 0.85) - this.rpm) * (1 - Math.exp(-8 * dt));
      const engine = 14.5 * (1 - Math.pow(clamp(v / 62, 0, 1), 1.7)) * (0.85 + 0.15 * (1 - (gear - 1) / 5));
      const tractionMax = grip * gravity * 0.92 * n.y;
      let accel = 0;
      const want = engine * inp.throttle;
      this.wheelSpin = clamp((want - tractionMax) / Math.max(tractionMax, 1), 0, 1.5) * (inp.throttle > 0.1 ? 1 : 0);
      accel += Math.min(want, tractionMax * 1.1);
      if (inp.brake > 0.05) {
        if (vf > 0.8) accel -= inp.brake * Math.min(16, tractionMax * 1.15 + 2);
        else if (inp.throttle < 0.1) accel -= inp.brake * 6 * (vf > -10 ? 1 : 0);
      }
      if (inp.throttle < 0.05 && inp.brake < 0.05) accel -= Math.sign(vf) * Math.min(Math.abs(vf) / dt * 0.9, 1.1);
      const rollRes = (info.roll + (this.onRoad ? 0 : 0.02)) * gravity * this.soft;
      accel -= Math.sign(vf) * Math.min(Math.abs(vf) / dt * 0.5, rollRes + 0.0007 * vf * vf);
      vf += accel * dt;
      // lateral
      const handbrake = inp.hand > 0.5;
      const latMu = grip * (handbrake ? 0.3 : 1) * (1 - 0.3 * this.wheelSpin * clamp(v / 25, 0, 1)) * (1 - 0.25 * inp.brake * clamp(v / 20, 0, 1));
      const maxDv = latMu * gravity * n.y * dt * 1.0;
      const dv = clamp(vl, -maxDv, maxDv);
      vl -= dv;
      // guinada
      const yawTarget = (vf * Math.tan(this.steer)) / (WB * 0.92) * (handbrake ? 1.55 : 1);
      const resp = clamp(2 + grip * 9, 2, 11);
      this.yawRate += (yawTarget - this.yawRate) * (1 - Math.exp(-resp * dt));
      // alinhamento (estabilidade): frente puxa o nariz para a direção do movimento
      const align = (vl / Math.max(Math.abs(vf), 4)) * 2.6 * grip * (handbrake ? 0.15 : 1) * (1 - 0.55 * inp.throttle * (1 - grip));
      this.yawRate += align * dt * clamp(v / 8, 0, 1) * 2.2;
      this.yaw += this.yawRate * dt;
      this.slipAngle = Math.atan2(vl, Math.max(Math.abs(vf), 0.5));
      // reconstrói velocidade
      this.vel.addScaledVector(fP, vf - this.vel.dot(fP)).addScaledVector(lP, vl - this.vel.dot(lP));
      // paredes naturais: encostas muito íngremes
      if (n.y < 0.55) { this.vel.x += n.x * 14 * dt; this.vel.z += n.z * 14 * dt; this.vel.multiplyScalar(1 - 1.2 * dt); }
      this.airTime = 0;
    } else {
      this.vel.y -= gravity * dt; this.airTime += dt;
      this.vel.multiplyScalar(1 - 0.01 * dt);
      this.yaw += this.yawRate * dt; this.yawRate *= 1 - 0.4 * dt;
      this.steer += (0 - this.steer) * dt;
      this.rpm += (0.9 * inp.throttle + 0.3 - this.rpm) * dt * 3; this.wheelSpin = inp.throttle;
    }
    this.pos.addScaledVector(this.vel, dt);
    // colisões
    this.collide();
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.vSpeedAir = this.vel.y;
    // atitude para renderização
    const f2 = V(Math.sin(this.yaw), 0, Math.cos(this.yaw)); void f2;
    // capotamento
    if (this.up.y < 0.3) this.flipTimer += dt; else this.flipTimer = Math.max(0, this.flipTimer - dt);
    this.impact *= Math.exp(-4 * dt);
    this.pitch = Math.atan2(hF - hR, WB); this.roll = Math.atan2(hL - hRg, TRACK);
  }

  private collide() {
    const radii = [[1.55, 1.05], [0, 1.1], [-1.55, 1.05]];
    for (const [off, rc] of radii) {
      const cx = this.pos.x + this.fwd.x * off, cz = this.pos.z + this.fwd.z * off;
      const gx = Math.floor(cx / 12), gz = Math.floor(cz / 12);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const l = this.grid.get((gx + a) * 4096 + gz + b); if (!l) continue;
        for (const c of l) {
          const dx = cx - c.x, dz = cz - c.z, min = rc + c.r, d2 = dx * dx + dz * dz;
          if (d2 >= min * min || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = min - d;
          this.pos.x += nx * pen; this.pos.z += nz * pen;
          const vn = this.vel.x * nx + this.vel.z * nz;
          if (vn < 0) {
            const e = c.soft ? 0.05 : 0.28;
            this.vel.x -= (1 + e) * vn * nx; this.vel.z -= (1 + e) * vn * nz;
            const k = c.soft ? 0.93 : 0.8; this.vel.x *= k; this.vel.z *= k;
            this.impact = Math.max(this.impact, -vn * (c.soft ? 0.08 : 0.2));
            this.yawRate += (nx * this.fwd.z - nz * this.fwd.x) * -vn * 0.03 * Math.sign(off || 1) * 1.0;
          }
        }
      }
    }
  }
}

// ═══════════════ Marcas de pneu ═══════════════
export class Trails {
  mesh: THREE.Mesh; cap = 900; pos: Float32Array; col: Float32Array; idx: Uint32Array; head = 0; count = 0;
  last = V(); lastLeft = V(); has = false; geo: THREE.BufferGeometry;
  constructor(public wi: number) {
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.cap * 2 * 3); this.col = new Float32Array(this.cap * 2 * 4); this.idx = new Uint32Array((this.cap - 1) * 6);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(new THREE.BufferAttribute(this.idx, 1)); this.geo.setDrawRange(0, 0);
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.mesh = new THREE.Mesh(this.geo, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 3;
  }
  add(p: THREE.Vector3, y: number, rgba: number[], width = 0.34) {
    if (this.has) {
      const dx = p.x - this.last.x, dz = p.z - this.last.z, d = Math.hypot(dx, dz);
      if (d < 0.55) return;
      if (d > 6) { this.breakStrip(); this.has = false; }
      else {
        const lx = -dz / d, lz = dx / d; const i = this.head; const w = width / 2;
        if (this.count === 0) { this.writeV(this.head, this.last.x, this.last.y, this.last.z, lx, lz, w, [rgba[0], rgba[1], rgba[2], 0]); this.head = (this.head + 1) % this.cap; this.count++; }
        this.writeV(this.head, p.x, y + 0.045, p.z, lx, lz, w, rgba); this.head = (this.head + 1) % this.cap; this.count = Math.min(this.cap, this.count + 1);
        void i; this.rebuildIdx();
        this.last.set(p.x, y + 0.045, p.z); return;
      }
    }
    this.last.set(p.x, y + 0.045, p.z); this.has = true; if (!this.has) return;
  }
  breakStrip() { if (this.has && this.count > 0) { const j = (this.head - 1 + this.cap) % this.cap; for (let k = 0; k < 2; k++) this.col[(j * 2 + k) * 4 + 3] = 0; } this.has = false; this.brk = this.head; }
  brk = -1;
  private writeV(i: number, x: number, y: number, z: number, lx: number, lz: number, w: number, c: number[]) {
    this.pos.set([x + lx * w, y, z + lz * w, x - lx * w, y, z - lz * w], i * 6);
    this.col.set([c[0], c[1], c[2], c[3], c[0], c[1], c[2], c[3]], i * 8);
  }
  private rebuildIdx() {
    let n = 0; const cap = this.cap;
    for (let k = 0; k < this.count - 1; k++) {
      const a = (this.head - this.count + k + cap) % cap, b = (a + 1) % cap;
      if (b === this.brk) continue;
      this.idx.set([a * 2, a * 2 + 1, b * 2, a * 2 + 1, b * 2 + 1, b * 2], n); n += 6;
    }
    this.geo.index!.needsUpdate = true; this.geo.setDrawRange(0, n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true; (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}
