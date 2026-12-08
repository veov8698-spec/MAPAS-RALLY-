import * as THREE from 'three';
import { G } from './materials';
import { SKY_GLSL, SKY_U } from './sky';
import { getPBR } from './textures';
import type { Terrain, Water } from './terrain';
import type { TrackDef } from './tracks';
import { mulberry32, smooth } from './noise';

const PALETTE: Record<string, { deep: number; shallow: number; foam: number }> = {
  murky: { deep: 0x2a1e12, shallow: 0x5a4328, foam: 0xd8cdb8 },
  clear: { deep: 0x063a44, shallow: 0x2f8a86, foam: 0xf0f6f6 },
  valley: { deep: 0x06324a, shallow: 0x2a8a8a, foam: 0xf4faf8 },
  canal: { deep: 0x0a1514, shallow: 0x2c3a30, foam: 0xbac4bc },
  ocean: { deep: 0x03203e, shallow: 0x22b5ad, foam: 0xffffff },
  frozen: { deep: 0x6a9ec0, shallow: 0xaed4e8, foam: 0xffffff },
};

const VERT = /* glsl */ `
uniform float uTime; uniform float uWave; uniform vec3 uOrigin; uniform vec2 uSize;
varying vec3 vW; varying vec2 vUv; varying vec3 vN; varying float vFoam;
#include <fog_pars_vertex>
void gw(vec2 p, vec2 dir, float st, float wl, float sp, inout vec3 pos, inout vec3 tg, inout vec3 bn){
  float k=6.28318/wl; float c=sqrt(9.8/k)*sp; vec2 d=normalize(dir); float f=k*(dot(d,p)-c*uTime); float a=st/k*uWave;
  pos.x+=d.x*a*cos(f); pos.z+=d.y*a*cos(f); pos.y+=a*sin(f);
  tg+=vec3(-d.x*d.x*st*uWave*sin(f), d.x*st*uWave*cos(f), -d.x*d.y*st*uWave*sin(f));
  bn+=vec3(-d.x*d.y*st*uWave*sin(f), d.y*st*uWave*cos(f), -d.y*d.y*st*uWave*sin(f));
}
void main(){
  vec4 wp=modelMatrix*vec4(position,1.0);
  vec3 pos=wp.xyz; vec3 tg=vec3(1.0,0.0,0.0), bn=vec3(0.0,0.0,1.0);
  vec2 p=wp.xz; vec3 base=pos;
  gw(p,vec2(-1.0,0.25),0.22,46.0,1.0,pos,tg,bn);
  gw(p,vec2(-0.8,-0.5),0.2,24.0,1.0,pos,tg,bn);
  gw(p,vec2(-0.6,0.8),0.16,13.0,1.0,pos,tg,bn);
  gw(p,vec2(-1.0,-0.1),0.12,6.5,1.0,pos,tg,bn);
  vFoam=smoothstep(0.55,1.2,(pos.y-base.y)*1.6/max(uWave,0.01)*0.4);
  vN=normalize(cross(bn,tg)); vW=pos; vUv=uv;
  vec4 mvPosition=viewMatrix*vec4(pos,1.0);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
uniform sampler2D uHeightTex; uniform float uLevel; uniform vec3 uDeep, uShallow, uFoamCol; uniform float uDepthScale; uniform float uHasTex; uniform vec2 uFlow; uniform float uEdge; uniform float uAlphaBase; uniform float uWave;
varying vec3 vW; varying vec2 vUv; varying vec3 vN; varying float vFoam;
${SKY_GLSL}
#include <fog_pars_fragment>
float terrH(vec2 xz){
  vec2 f=(xz+640.0)/2.5; if(f.x<0.0||f.y<0.0||f.x>511.0||f.y>511.0) return -60.0;
  ivec2 i=ivec2(floor(f)); vec2 t=fract(f);
  float a=texelFetch(uHeightTex,i,0).r, b=texelFetch(uHeightTex,i+ivec2(1,0),0).r, c=texelFetch(uHeightTex,i+ivec2(0,1),0).r, d=texelFetch(uHeightTex,i+ivec2(1,1),0).r;
  return mix(mix(a,b,t.x),mix(c,d,t.x),t.y);
}
void main(){
  vec3 V=normalize(cameraPosition-vW);
  vec2 q=vW.xz*0.45+uFlow*uTime;
  float e=0.15; float n0=fbm3(q), nx=fbm3(q+vec2(e,0.0)), nz=fbm3(q+vec2(0.0,e));
  vec3 dn=vec3(-(nx-n0)/e,0.0,-(nz-n0)/e)*0.5;
  vec2 q2=vW.xz*1.7-uFlow*uTime*1.6; float m0=fbm3(q2), mx=fbm3(q2+vec2(e,0.0)), mz=fbm3(q2+vec2(0.0,e));
  dn+=vec3(-(mx-m0)/e,0.0,-(mz-m0)/e)*0.22;
  vec3 N=normalize(vN+dn*(0.35+0.65*min(uWave+0.35,1.0)));
  float ndv=max(dot(N,V),0.0);
  float fres=0.025+0.975*pow(1.0-ndv,5.0);
  vec3 R=reflect(-V,N); R.y=abs(R.y)+0.02;
  vec3 refl=skyFull(normalize(R));
  float th=terrH(vW.xz); float depth=uLevel-th; if(uHasTex<0.5) depth=3.0;
  float ds=smoothstep(0.0,uDepthScale,depth);
  vec3 body=mix(uShallow,uDeep,ds);
  vec3 sunL=uSunCol*max(dot(N,uSunDir),0.0)*0.08;
  body+=sunL*(1.0-ds*0.7);
  vec3 col=mix(body,refl,clamp(fres*1.1,0.0,1.0));
  float spec=pow(max(dot(R,uSunDir),0.0),700.0)*18.0; col+=uSunCol*spec;
  // espuma de rebentação e de crista
  float sh=1.0-smoothstep(0.0,1.6,depth);
  float fn=fbm3(vW.xz*1.3+vec2(uTime*0.2,-uTime*0.3));
  float foam=sh*smoothstep(0.32,0.7,fn+0.22*sin(depth*7.0-uTime*2.2+fn*5.0));
  foam+=vFoam*smoothstep(0.4,0.8,fn)*0.8*step(0.01,uWave);
  col=mix(col,uFoamCol,clamp(foam,0.0,1.0)*0.9);
  float alpha=mix(uAlphaBase,1.0,smoothstep(0.1,1.4,depth));
  alpha=max(alpha,fres); alpha=clamp(alpha+foam,0.0,1.0)*smoothstep(0.0,0.3,depth+0.15);
  alpha*=smoothstep(0.0,uEdge,min(min(vUv.x,1.0-vUv.x),min(vUv.y,1.0-vUv.y)));
  gl_FragColor=vec4(col,alpha);
  #include <fog_fragment>
}`;

export function makeWaterMaterial(kind: string, hTex: THREE.Texture | null, level: number, o: { wave: number; depthScale: number; flow: THREE.Vector2; edge: number; alpha: number }) {
  const p = PALETTE[kind] ?? PALETTE.clear;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: G.uTime, uSunDir: G.uSunDir, uCover: G.uCover, uWindDir: G.uWindDir,
      uHeightTex: { value: hTex }, uHasTex: { value: hTex ? 1 : 0 }, uLevel: { value: level },
      uDeep: { value: new THREE.Color(p.deep) }, uShallow: { value: new THREE.Color(p.shallow) }, uFoamCol: { value: new THREE.Color(p.foam) },
      uDepthScale: { value: o.depthScale }, uWave: { value: o.wave }, uFlow: { value: o.flow }, uEdge: { value: o.edge }, uAlphaBase: { value: o.alpha },
      uOrigin: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2() },
    }]),
    vertexShader: VERT, fragmentShader: FRAG,
  });
  Object.assign(m.uniforms, SKY_U);
  return m;
}

function oceanGeometry() {
  const rings = 140, seg = 192, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, rad = 4 + Math.pow(t, 3.2) * 9000;
    for (let s = 0; s <= seg; s++) { const a = (s / seg) * Math.PI * 2; pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad); uv.push(0.5, 0.5); }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) { const a = r * (seg + 1) + s, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

export class WaterSystem {
  group = new THREE.Group(); ocean: THREE.Mesh | null = null; mats: THREE.ShaderMaterial[] = [];
  constructor(public terrain: Terrain, def: TrackDef) {
    const hTex = terrain.heightTexture();
    const frozen = def.waterKind === 'frozen';
    const ice = getPBR('ice');
    const iceMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe6f4, map: ice.albedo, normalMap: ice.normal, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.6, reflectivity: 0.6 });
    for (const w of terrain.waters) this.add(w, def, hTex, iceMat, frozen);
  }
  add(w: Water, def: TrackDef, hTex: THREE.Texture, iceMat: THREE.Material, frozen: boolean) {
    if (w.kind === 'ocean') {
      const m = makeWaterMaterial('ocean', hTex, w.y, { wave: 1, depthScale: 9, flow: new THREE.Vector2(-0.02, 0.01), edge: 0, alpha: 0.35 });
      const mesh = new THREE.Mesh(oceanGeometry(), m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.position.y = w.y;
      this.ocean = mesh; this.group.add(mesh); this.mats.push(m); return;
    }
    if (w.kind === 'lake') {
      const g = new THREE.CircleGeometry(w.r! * 1.05, 64); g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv; const p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 6, p.getZ(i) / 6);
      const mesh = new THREE.Mesh(g, iceMat); mesh.position.set(w.x, w.y, w.z); mesh.receiveShadow = true; this.group.add(mesh); return;
    }
    // riacho sob ponte
    const g = new THREE.PlaneGeometry(w.sx, w.sz, 24, 48); g.rotateX(-Math.PI / 2);
    if (frozen) {
      const uv = g.attributes.uv; const p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 6, p.getZ(i) / 6);
      const m = new THREE.Mesh(g, iceMat); m.position.set(w.x, w.y + 0.3, w.z); m.rotation.y = w.rot; m.receiveShadow = true; this.group.add(m); return;
    }
    const rx = Math.sin(w.rot), rz = Math.cos(w.rot);
    const flow = new THREE.Vector2(rz * 0.5, rx * 0.5);
    const mat = makeWaterMaterial(def.waterKind, hTex, w.y, { wave: 0.0, depthScale: 3.2, flow, edge: 0.18, alpha: def.waterKind === 'murky' ? 0.88 : 0.6 });
    const mesh = new THREE.Mesh(g, mat); mesh.position.set(w.x, w.y, w.z); mesh.rotation.y = w.rot; mesh.renderOrder = 4; this.group.add(mesh); this.mats.push(mat);
  }
  update(cam: THREE.Vector3) { if (this.ocean) { this.ocean.position.x = cam.x; this.ocean.position.z = cam.z; } }
}

// ───────────── Cachoeiras ─────────────
export function makeWaterfalls(terrain: Terrain, count: number, seed: number) {
  const grp = new THREE.Group(); const rnd = mulberry32(seed); const bases: THREE.Vector3[] = [];
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: G.uTime }]),
    vertexShader: `varying vec2 vUv;
#include <fog_pars_vertex>
void main(){ vUv=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
#include <fog_pars_fragment>
void main(){
  float edge=smoothstep(0.0,0.25,vUv.x)*smoothstep(1.0,0.75,vUv.x);
  float s=n(vec2(vUv.x*14.0,vUv.y*3.0-uTime*3.2))*0.6+n(vec2(vUv.x*30.0,vUv.y*9.0-uTime*6.0))*0.4;
  float a=edge*smoothstep(0.25,0.8,s+0.2)*0.85;
  vec3 col=mix(vec3(0.62,0.74,0.8),vec3(1.0),s);
  gl_FragColor=vec4(col,a*smoothstep(0.0,0.06,vUv.y));
  #include <fog_fragment>
}`,
  });
  let tries = 0;
  while (grp.children.length < count && tries++ < 4000) {
    const x = (rnd() - 0.5) * 900, z = (rnd() - 0.5) * 900;
    const d = terrain.distAt(x, z); if (d < 26 || d > 85) continue;
    const sl = terrain.slopeAt(x, z); if (sl < 0.55) continue;
    // sobe ao topo e desce seguindo o gradiente
    let px = x, pz = z;
    const grad = (a: number, b: number) => [terrain.hAt(a + 1, b) - terrain.hAt(a - 1, b), terrain.hAt(a, b + 1) - terrain.hAt(a, b - 1)];
    for (let i = 0; i < 14; i++) { const [gx, gz] = grad(px, pz); const l = Math.hypot(gx, gz) || 1; px += (gx / l) * 1.2; pz += (gz / l) * 1.2; }
    const path: THREE.Vector3[] = [];
    for (let i = 0; i < 70; i++) {
      const [gx, gz] = grad(px, pz); const l = Math.hypot(gx, gz); if (l < 0.1 && i > 10) break;
      path.push(new THREE.Vector3(px, terrain.hAt(px, pz), pz)); px -= (gx / (l || 1)) * 1.3; pz -= (gz / (l || 1)) * 1.3;
      if (terrain.distAt(px, pz) < 14) break;
    }
    if (path.length < 14 || path[0].y - path[path.length - 1].y < 9) continue;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    path.forEach((p, i) => {
      const nx = path[Math.min(i + 1, path.length - 1)], pv = path[Math.max(i - 1, 0)];
      const tx = nx.x - pv.x, tz = nx.z - pv.z, l = Math.hypot(tx, tz) || 1; const w = 1.3 + 1.6 * smooth(0, path.length, i);
      pos.push(p.x - (tz / l) * w, p.y + 0.22, p.z + (tx / l) * w, p.x + (tz / l) * w, p.y + 0.22, p.z - (tx / l) * w);
      uv.push(0, i / 5, 1, i / 5);
      if (i < path.length - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mat); m.renderOrder = 6; grp.add(m); bases.push(path[path.length - 1].clone());
  }
  return { group: grp, bases };
}
