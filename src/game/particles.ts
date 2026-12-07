import * as THREE from 'three';
import { G } from './materials';
import { particleAtlas } from './decals';
import { mulberry32 } from './noise';

export type FxKind = 'dust' | 'sand' | 'mud' | 'gravel' | 'water' | 'snow' | 'leaf' | 'spray' | 'smoke';

// ═══════════════ Partículas dinâmicas (poeira, lama, água, neve, folhas, cascalho) ═══════════════
export class FX {
  N = 5000; head = 0;
  pos: Float32Array; vel: Float32Array; life: Float32Array; max: Float32Array; size: Float32Array; grow: Float32Array;
  col: Float32Array; rot: Float32Array; rotV: Float32Array; tile: Float32Array; grav: Float32Array; drag: Float32Array; alpha0: Float32Array; ballistic: Uint8Array;
  aCol: Float32Array; aSize: Float32Array; aRot: Float32Array; aTile: Float32Array;
  geo = new THREE.BufferGeometry(); points: THREE.Points; mat: THREE.ShaderMaterial; rnd = mulberry32(99);
  ground: ((x: number, z: number) => number) | null = null;
  constructor(public fog: THREE.Color, fogDensity: number, light: THREE.Color) {
    const N = this.N;
    this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.max = new Float32Array(N).fill(1); this.size = new Float32Array(N);
    this.grow = new Float32Array(N); this.col = new Float32Array(N * 3); this.rot = new Float32Array(N); this.rotV = new Float32Array(N); this.tile = new Float32Array(N);
    this.grav = new Float32Array(N); this.drag = new Float32Array(N); this.alpha0 = new Float32Array(N); this.ballistic = new Uint8Array(N);
    this.aCol = new Float32Array(N * 4); this.aSize = new Float32Array(N); this.aRot = new Float32Array(N); this.aTile = new Float32Array(N);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aCol', new THREE.BufferAttribute(this.aCol, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.aSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aRot', new THREE.BufferAttribute(this.aRot, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aTile', new THREE.BufferAttribute(this.aTile, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTex: { value: particleAtlas() }, uScale: { value: 800 }, uFog: { value: fog }, uFogD: { value: fogDensity }, uLight: { value: light } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; attribute float aRot; attribute float aTile; uniform float uScale;
varying vec4 vCol; varying float vRot; varying float vTile; varying float vDepth;
void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(aSize*uScale/max(-mv.z,0.1),0.0,420.0); vCol=aCol; vRot=aRot; vTile=aTile; vDepth=-mv.z; }`,
      fragmentShader: `uniform sampler2D uTex; uniform vec3 uFog; uniform float uFogD; uniform vec3 uLight; varying vec4 vCol; varying float vRot; varying float vTile; varying float vDepth;
void main(){ vec2 p=gl_PointCoord-0.5; float c=cos(vRot), s=sin(vRot); p=vec2(c*p.x-s*p.y, s*p.x+c*p.y)+0.5;
 if(p.x<0.0||p.x>1.0||p.y<0.0||p.y>1.0) discard;
 vec4 t=texture2D(uTex, vec2((vTile+p.x)*0.25, 1.0-p.y)); float a=t.a*vCol.a; if(a<0.01) discard;
 vec3 col=vCol.rgb*uLight; float f=1.0-exp(-pow(uFogD*vDepth,2.0)); col=mix(col,uFog,f*0.85); gl_FragColor=vec4(col,a); }`,
    });
    this.points = new THREE.Points(this.geo, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 8;
  }
  emit(kind: FxKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: [number, number, number], intensity = 1) {
    const r = this.rnd, i = this.head; this.head = (this.head + 1) % this.N;
    this.pos[i * 3] = x + (r() - 0.5) * 0.4; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z + (r() - 0.5) * 0.4;
    const j = (a: number) => (r() - 0.5) * a;
    let life = 1, size = 1, grow = 0, tile = 0, grav = 0, drag = 0.5, rotV = 0, a0 = 0.4, bal = 0;
    switch (kind) {
      case 'dust': life = 1.4 + r() * 1.4; size = 0.8 + r() * 0.8; grow = 1.8 + r(); tile = 0; grav = -0.35; drag = 1.1; a0 = 0.28 * intensity; vy += 0.8 + r(); break;
      case 'sand': life = 1.6 + r() * 1.5; size = 1.0 + r() * 1.0; grow = 2.4; tile = 0; grav = -0.25; drag = 1.0; a0 = 0.34 * intensity; vy += 1.2 + r() * 1.2; break;
      case 'smoke': life = 1.0 + r(); size = 0.6; grow = 1.2; tile = 0; grav = -0.6; drag = 1.5; a0 = 0.2 * intensity; break;
      case 'mud': life = 1.4 + r() * 0.8; size = 0.16 + r() * 0.2; tile = 2; grav = 13; drag = 0.12; rotV = j(14); a0 = 0.95; bal = 1; vy += 1.5 + r() * 2.5; break;
      case 'gravel': life = 1.2 + r() * 0.6; size = 0.06 + r() * 0.09; tile = 2; grav = 14; drag = 0.08; rotV = j(20); a0 = 1; bal = 1; vy += 1 + r() * 2; break;
      case 'water': life = 0.8 + r() * 0.6; size = 0.12 + r() * 0.16; tile = 3; grav = 12; drag = 0.2; a0 = 0.85; bal = 1; vy += 2 + r() * 2.5; break;
      case 'spray': life = 0.9 + r() * 0.7; size = 0.5 + r() * 0.6; grow = 1.6; tile = 0; grav = -0.1; drag = 1.6; a0 = 0.22 * intensity; vy += 0.8 + r(); break;
      case 'snow': life = 1.2 + r() * 1.3; size = 0.7 + r() * 0.8; grow = 1.5; tile = r() < 0.75 ? 0 : 3; grav = 1.0; drag = 1.0; a0 = 0.55 * intensity; vy += 0.8 + r() * 1.5; break;
      case 'leaf': life = 2.5 + r() * 2.5; size = 0.22 + r() * 0.2; tile = 1; grav = 2.2; drag = 1.1; rotV = j(9); a0 = 1; vy += 1.5 + r() * 3.5; break;
    }
    this.vel[i * 3] = vx + j(1.2); this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz + j(1.2);
    this.life[i] = this.max[i] = life; this.size[i] = size; this.grow[i] = grow; this.tile[i] = tile; this.grav[i] = grav; this.drag[i] = drag;
    this.rot[i] = r() * 6.28; this.rotV[i] = rotV || j(1.2); this.alpha0[i] = a0; this.ballistic[i] = bal;
    const v = 0.85 + r() * 0.3; this.col[i * 3] = color[0] * v; this.col[i * 3 + 1] = color[1] * v; this.col[i * 3 + 2] = color[2] * v;
  }
  update(dt: number, wind: THREE.Vector2, windK: number, viewH: number, fov: number) {
    const N = this.N; const t = G.uTime.value;
    for (let i = 0; i < N; i++) {
      const l = this.life[i];
      if (l <= 0) { this.aCol[i * 4 + 3] = 0; this.aSize[i] = 0; continue; }
      const nl = l - dt; this.life[i] = nl;
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] = this.vel[i * 3] * d + wind.x * windK * 0.8 * dt * (this.ballistic[i] ? 0.1 : 1);
      this.vel[i * 3 + 2] = this.vel[i * 3 + 2] * d + wind.y * windK * 0.8 * dt * (this.ballistic[i] ? 0.1 : 1);
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      if (this.tile[i] === 1) { this.vel[i * 3] += Math.sin(t * 3 + i) * 2 * dt; this.vel[i * 3 + 2] += Math.cos(t * 2.6 + i) * 2 * dt; }
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.ballistic[i] && this.ground) {
        const g = this.ground(this.pos[i * 3], this.pos[i * 3 + 2]);
        if (this.pos[i * 3 + 1] < g + 0.04) { this.pos[i * 3 + 1] = g + 0.04; this.vel[i * 3 + 1] *= -0.25; this.vel[i * 3] *= 0.4; this.vel[i * 3 + 2] *= 0.4; this.life[i] = Math.min(this.life[i], 0.6); this.rotV[i] = 0; }
      } else if (this.tile[i] === 1 && this.ground) {
        const g = this.ground(this.pos[i * 3], this.pos[i * 3 + 2]);
        if (this.pos[i * 3 + 1] < g + 0.05) { this.pos[i * 3 + 1] = g + 0.05; this.vel[i * 3 + 1] = 0; this.vel[i * 3] *= 0.5; this.vel[i * 3 + 2] *= 0.5; this.life[i] = Math.min(this.life[i], 1.5); }
      }
      this.rot[i] += this.rotV[i] * dt;
      const u = 1 - nl / this.max[i];
      const fade = Math.min(1, u * 8) * (1 - u * u);
      this.aCol[i * 4] = this.col[i * 3]; this.aCol[i * 4 + 1] = this.col[i * 3 + 1]; this.aCol[i * 4 + 2] = this.col[i * 3 + 2];
      this.aCol[i * 4 + 3] = this.alpha0[i] * (this.ballistic[i] || this.tile[i] === 1 ? Math.min(1, nl * 3) : fade);
      this.aSize[i] = this.size[i] + this.grow[i] * u * (this.size[i] > 0.5 ? 1 : 0.1);
      this.aRot[i] = this.rot[i]; this.aTile[i] = this.tile[i];
    }
    for (const k of ['position', 'aCol', 'aSize', 'aRot', 'aTile']) (this.geo.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
    this.mat.uniforms.uScale.value = viewH * 0.5 / Math.tan((fov * Math.PI) / 360);
  }
}

// ═══════════════ Clima ambiente em GPU (chuva, neve, poeira, folhas, partículas de luz) ═══════════════
export class Ambient {
  group = new THREE.Group(); mats: THREE.ShaderMaterial[] = [];
  constructor(weather: string, I: number, fogColor: THREE.Color, light: THREE.Color) {
    const rnd = mulberry32(1234);
    const mkPoints = (n: number, box: number, vel: [number, number, number], size: number, col: number[], alpha: number, tile: number, sway: number) => {
      const seeds = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) seeds[i] = rnd();
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uTex: { value: particleAtlas() }, uCam: { value: new THREE.Vector3() }, uTime: G.uTime, uVel: { value: new THREE.Vector3(...vel) }, uBox: { value: box }, uSize: { value: size }, uScale: { value: 800 }, uCol: { value: new THREE.Color(...col) }, uAlpha: { value: alpha }, uTile: { value: tile }, uSway: { value: sway }, uLight: { value: light }, uWind: G.uWindDir, uWindK: G.uWindK },
        vertexShader: `attribute vec4 aSeed; uniform vec3 uCam; uniform float uTime; uniform vec3 uVel; uniform float uBox; uniform float uSize; uniform float uScale; uniform float uAlpha; uniform float uSway; uniform vec2 uWind; uniform float uWindK;
varying float vA; varying float vRot;
void main(){ vec3 p=aSeed.xyz*uBox; float sp=0.7+0.6*aSeed.w;
 p+=uVel*uTime*sp+vec3(uWind.x,0.0,uWind.y)*uWindK*uTime*1.5*sp; p.x+=sin(uTime*0.7+aSeed.w*30.0)*uSway; p.z+=cos(uTime*0.6+aSeed.w*20.0)*uSway; p.y+=sin(uTime*0.9+aSeed.z*40.0)*uSway*0.5;
 p=mod(p-uCam+uBox*0.5,uBox)-uBox*0.5; vec4 mv=viewMatrix*vec4(uCam+p,1.0); gl_Position=projectionMatrix*mv;
 gl_PointSize=clamp(uSize*(0.5+aSeed.w)*uScale/max(-mv.z,0.1),1.0,60.0);
 vA=uAlpha*(1.0-smoothstep(uBox*0.3,uBox*0.5,length(p))); vRot=aSeed.w*6.28+uTime*aSeed.z*2.0; }`,
        fragmentShader: `uniform sampler2D uTex; uniform vec3 uCol; uniform vec3 uLight; uniform float uTile; varying float vA; varying float vRot;
void main(){ vec2 p=gl_PointCoord-0.5; float c=cos(vRot),s=sin(vRot); p=vec2(c*p.x-s*p.y,s*p.x+c*p.y)+0.5; if(p.x<0.0||p.x>1.0||p.y<0.0||p.y>1.0) discard;
 vec4 t=texture2D(uTex,vec2((uTile+p.x)*0.25,1.0-p.y)); float a=t.a*vA; if(a<0.01) discard; gl_FragColor=vec4(uCol*uLight,a); }`,
      });
      const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 9; this.group.add(pts); this.mats.push(m); return m;
    };
    const mkRain = (n: number, box: number) => {
      const seeds = new Float32Array(n * 2 * 4), end = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const a = rnd(), b = rnd(), c = rnd(), d = rnd(); for (let k = 0; k < 2; k++) { seeds.set([a, b, c, d], (i * 2 + k) * 4); end[i * 2 + k] = k; } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uCam: { value: new THREE.Vector3() }, uTime: G.uTime, uBox: { value: box }, uAlpha: { value: 0.28 * I }, uCol: { value: fogColor.clone().lerp(new THREE.Color(1, 1, 1), 0.5) }, uWind: G.uWindDir, uWindK: G.uWindK },
        vertexShader: `attribute vec4 aSeed; attribute float aEnd; uniform vec3 uCam; uniform float uTime; uniform float uBox; uniform vec2 uWind; uniform float uWindK; varying float vA;
void main(){ vec3 vel=vec3(uWind.x*uWindK*3.0,-22.0,uWind.y*uWindK*3.0); vec3 p=aSeed.xyz*uBox+vel*uTime*(0.85+0.3*aSeed.w);
 p=mod(p-uCam+uBox*0.5,uBox)-uBox*0.5; p-=vel*aEnd*0.022; vec4 mv=viewMatrix*vec4(uCam+p,1.0); gl_Position=projectionMatrix*mv;
 vA=(1.0-aEnd*0.7)*(1.0-smoothstep(uBox*0.25,uBox*0.5,length(p))); }`,
        fragmentShader: `uniform float uAlpha; uniform vec3 uCol; varying float vA; void main(){ gl_FragColor=vec4(uCol,uAlpha*vA); }`,
      });
      const l = new THREE.LineSegments(g, m); l.frustumCulled = false; l.renderOrder = 9; this.group.add(l); this.mats.push(m);
    };
    const f = Math.max(0.2, I);
    switch (weather) {
      case 'rain': mkRain(Math.floor(7000 * f), 60); break;
      case 'snow': mkPoints(Math.floor(4200 * f), 46, [0.4, -1.7, 0.2], 0.075, [1, 1, 1], 0.9, 3, 1.4); break;
      case 'dust': mkPoints(Math.floor(2600 * f), 80, [3.5, -0.05, 1.2], 0.1, [0.95, 0.7, 0.45], 0.28, 3, 0.6); mkPoints(260, 120, [9, 0.1, 3], 3.2, [0.95, 0.74, 0.5], 0.05, 0, 0.5); break;
      case 'leaves': mkPoints(Math.floor(520 * f), 70, [1.2, -0.9, 0.5], 0.2, [0.9, 0.5, 0.15], 1, 1, 2.6); mkPoints(900, 50, [0.1, 0.02, 0.05], 0.05, [1, 0.9, 0.7], 0.5, 3, 0.7); break;
      case 'mist': mkPoints(900, 50, [0.05, 0.01, 0.03], 0.05, [1, 0.95, 0.8], 0.55, 3, 0.9); mkPoints(40, 140, [0.5, 0, 0.2], 6, fogColor.toArray().map((v) => v * 1.2), 0.06, 0, 1.0); break;
      default: mkPoints(500, 50, [0.1, 0.02, 0.05], 0.045, [1, 0.95, 0.8], 0.4, 3, 0.7);
    }
  }
  update(cam: THREE.Vector3, viewH: number, fov: number) {
    const sc = viewH * 0.5 / Math.tan((fov * Math.PI) / 360);
    for (const m of this.mats) { m.uniforms.uCam.value.copy(cam); if (m.uniforms.uScale) m.uniforms.uScale.value = sc; }
  }
}
