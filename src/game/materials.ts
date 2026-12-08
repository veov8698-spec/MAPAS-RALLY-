import * as THREE from 'three';
import { getPBR } from './textures';

// Uniformes globais compartilhados (tempo, sol, vento, nuvens)
export const G = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
  uCover: { value: 0.5 },
  uWindDir: { value: new THREE.Vector2(1, 0.35) },
  uWindK: { value: 1 },
  uCloudShadow: { value: 0.3 },
  uDefTex: { value: null as THREE.Texture | null },
  uDefCenter: { value: new THREE.Vector2() },
};

// ───────────── Deformação dinâmica do solo pelos pneus (janela toroidal 96m x 96m) ─────────────
const DEF_RES = 512;
const DEF_SPAN = 96;
const DEF_CELL = DEF_SPAN / DEF_RES;

export class GroundDeformer {
  data = new Uint8Array(DEF_RES * DEF_RES * 4);
  tex: THREE.DataTexture;
  private lastIx = 0;
  private lastIz = 0;
  private init = false;

  constructor() {
    this.tex = new THREE.DataTexture(this.data, DEF_RES, DEF_RES, THREE.RGBAFormat);
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.needsUpdate = true;
    G.uDefTex.value = this.tex;
  }

  clear() {
    this.data.fill(0);
    this.init = false;
    this.tex.needsUpdate = true;
  }

  private clearRow(iz: number) {
    const row = ((iz % DEF_RES) + DEF_RES) % DEF_RES;
    this.data.fill(0, row * DEF_RES * 4, (row + 1) * DEF_RES * 4);
  }

  private clearCol(ix: number) {
    const col = ((ix % DEF_RES) + DEF_RES) % DEF_RES;
    for (let z = 0; z < DEF_RES; z++) {
      const o = (z * DEF_RES + col) * 4;
      this.data[o] = this.data[o + 1] = this.data[o + 2] = this.data[o + 3] = 0;
    }
  }

  updateCenter(cx: number, cz: number) {
    G.uDefCenter.value.set(cx, cz);
    const ix = Math.floor(cx / DEF_CELL);
    const iz = Math.floor(cz / DEF_CELL);
    if (!this.init) {
      this.lastIx = ix;
      this.lastIz = iz;
      this.init = true;
      return;
    }
    const dx = ix - this.lastIx;
    const dz = iz - this.lastIz;
    if (Math.abs(dx) >= DEF_RES || Math.abs(dz) >= DEF_RES) {
      this.data.fill(0);
      this.lastIx = ix;
      this.lastIz = iz;
      this.tex.needsUpdate = true;
      return;
    }
    const half = DEF_RES >> 1;
    if (dx !== 0) {
      const s = Math.sign(dx);
      for (let i = 0; i < Math.abs(dx); i++) {
        this.clearCol(s > 0 ? this.lastIx + half + 1 + i : this.lastIx - half - i);
      }
      this.lastIx = ix;
      this.tex.needsUpdate = true;
    }
    if (dz !== 0) {
      const s = Math.sign(dz);
      for (let i = 0; i < Math.abs(dz); i++) {
        this.clearRow(s > 0 ? this.lastIz + half + 1 + i : this.lastIz - half - i);
      }
      this.lastIz = iz;
      this.tex.needsUpdate = true;
    }
  }

  stampWheel(wx: number, wz: number, depth: number, berm: number, wet: number) {
    if (depth <= 0.01) return;
    const cx = wx / DEF_CELL;
    const cz = wz / DEF_CELL;
    const rad = 4;
    const ix0 = Math.floor(cx);
    const iz0 = Math.floor(cz);
    for (let dz = -rad; dz <= rad; dz++) {
      const gz = (((iz0 + dz) % DEF_RES) + DEF_RES) % DEF_RES;
      for (let dx = -rad; dx <= rad; dx++) {
        const gx = (((ix0 + dx) % DEF_RES) + DEF_RES) % DEF_RES;
        const distM = Math.hypot((ix0 + dx + 0.5 - cx) * DEF_CELL, (iz0 + dz + 0.5 - cz) * DEF_CELL);
        if (distM > 0.72) continue;
        // Sulco central sob o pneu (raio ~0.24 m) + borda de terra deslocada ao lado (pico em ~0.38 m)
        const dVal = Math.exp(-(distM * distM) / 0.045) * depth;
        const bDist = (distM - 0.38) / 0.14;
        const bVal = Math.exp(-(bDist * bDist)) * berm * (1 - dVal * 0.5);
        const wVal = Math.exp(-(distM * distM) / 0.07) * wet;
        const o = (gz * DEF_RES + gx) * 4;
        const nr = Math.min(255, Math.round(dVal * 255));
        const ng = Math.min(255, Math.round(bVal * 255));
        const nb = Math.min(255, Math.round(wVal * 255));
        if (nr > this.data[o]) this.data[o] = nr;
        if (ng > this.data[o + 1]) this.data[o + 1] = ng;
        if (nb > this.data[o + 2]) this.data[o + 2] = nb;
        this.data[o + 3] = 255;
      }
    }
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.tex.dispose();
    if (G.uDefTex.value === this.tex) G.uDefTex.value = null;
  }
}

export const GLSL_COMMON = /* glsl */ `
uniform float uTime; uniform vec3 uSunDir; uniform float uCover; uniform vec2 uWindDir;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x), mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x), f.y); }
float fbm2(vec2 p){ return 0.67*vn(p)+0.33*vn(p*2.13+13.7); }
float fbm3(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<3;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=0.5; } return s; }
float cloudDensity(vec2 p){
  vec2 q = p*0.00042 + uWindDir*uTime*0.0035;
  float d = fbm3(q)*0.78 + vn(q*3.4+7.3)*0.28;
  float t = 0.92 - uCover*0.55;
  return smoothstep(t, t+0.26, d);
}
`;

// ───────────── Névoa global com altura (neblina volumétrica analítica) ─────────────
export function installFog(hd: number, hf: number, base: number) {
  const C = THREE.ShaderChunk as Record<string, string>;
  const f = (n: number) => n.toFixed(6);
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying float vFogDepth; varying float vFogWY;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n vFogDepth = -mvPosition.z; vFogWY = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz);\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor; varying float vFogDepth; varying float vFogWY;
 #ifdef FOG_EXP2
  uniform float fogDensity;
 #else
  uniform float fogNear; uniform float fogFar;
 #endif
#endif`;
  C.fog_fragment = `#ifdef USE_FOG
 #ifdef FOG_EXP2
  float fogF1 = 1.0 - exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
 #else
  float fogF1 = smoothstep(fogNear,fogFar,vFogDepth);
 #endif
 float hfYc = clamp(cameraPosition.y - ${f(base)}, 0.0, 60.0); float hfYp = clamp(vFogWY - ${f(base)}, 0.0, 60.0); float hfDy = hfYp - hfYc;
 float hfEc = exp(-${f(hf)}*hfYc);
 float hfK = abs(hfDy*${f(hf)}) < 0.02 ? hfEc : (hfEc - exp(-${f(hf)}*hfYp))/(${f(hf)}*hfDy);
 float hfF2 = 1.0 - exp(-${f(hd)}*vFogDepth*max(hfK,0.0));
 float fogF = 1.0 - (1.0-fogF1)*(1.0-hfF2);
 gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);
#endif`;
}

// ───────────── Material de splat (terreno e estrada) ─────────────
const SPLAT_FRAG_PARS = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uA0,uA1,uA2,uA3,uN0,uN1,uN2,uN3,uDefTex;
uniform vec3 uTint; uniform vec4 uTile; uniform vec3 uWetCol; uniform float uWet; uniform float uRut; uniform float uPuddle; uniform float uCloudShadow; uniform vec2 uDefCenter;
varying vec4 vSplat; varying vec2 vRoad; varying vec3 vWPos;
vec3 gNTS; float gRough; float gH; float gPud;
vec4 sA(sampler2D t, vec2 p, float s, float nearW){
  vec4 a=texture2D(t,p*s);
  if(nearW<=0.01) return a;
  vec4 b=texture2D(t,vec2(p.y,-p.x)*s*0.173+vec2(0.37,0.71));
  return mix(a,b,0.34*nearW);
}
mat3 tbnD(vec3 p, vec3 N, vec2 uv){
  vec3 q0=dFdx(p), q1=dFdy(p); vec2 st0=dFdx(uv), st1=dFdy(uv);
  vec3 q1p=cross(q1,N), q0p=cross(N,q0);
  vec3 T=q1p*st0.x+q0p*st1.x; vec3 B=q1p*st0.y+q0p*st1.y;
  float det=max(dot(T,T),dot(B,B)); float sc=(det==0.0)?0.0:inversesqrt(det);
  return mat3(T*sc,B*sc,N);
}
vec3 bumpN(vec3 pos, vec3 N, float H){
  vec3 sx=dFdx(pos), sy=dFdy(pos); float dhx=dFdx(H), dhy=dFdy(H);
  vec3 R1=cross(sy,N), R2=cross(N,sx); float det=dot(sx,R1);
  vec3 g=sign(det)*(dhx*R1+dhy*R2); return normalize(abs(det)*N-g);
}
`;
const SPLAT_MAP = /* glsl */ `
vec2 wp = vWPos.xz;
float camDist = length(wp - cameraPosition.xz);
float nearTile = 1.0 - smoothstep(32.0, 58.0, camDist);
float nearNrm = 1.0 - smoothstep(75.0, 115.0, camDist);
vec4 a0=vec4(0.5), a1=vec4(0.5), a2=vec4(0.5), a3=vec4(0.5);
vec4 n0=vec4(0.5,0.5,1.0,0.5), n1=vec4(0.5,0.5,1.0,0.5), n2=vec4(0.5,0.5,1.0,0.5), n3=vec4(0.5,0.5,1.0,0.5);
if(vSplat.x>0.004){ a0=sA(uA0,wp,uTile.x,nearTile); if(nearNrm>0.01) n0=sA(uN0,wp,uTile.x,nearTile); }
if(vSplat.y>0.004){ a1=sA(uA1,wp,uTile.y,nearTile); if(nearNrm>0.01) n1=sA(uN1,wp,uTile.y,nearTile); }
if(vSplat.z>0.004){ a2=sA(uA2,wp,uTile.z,nearTile); if(nearNrm>0.01) n2=sA(uN2,wp,uTile.z,nearTile); }
if(vSplat.w>0.004){ a3=sA(uA3,wp,uTile.w,nearTile); if(nearNrm>0.01) n3=sA(uN3,wp,uTile.w,nearTile); }
vec4 hs=vec4(n0.a,n1.a,n2.a,n3.a);
vec4 ww=pow(max(vSplat,vec4(0.0))*(0.3+hs)+1e-4, vec4(2.2)); ww/=dot(ww,vec4(1.0));
vec3 alb=a0.rgb*ww.x+a1.rgb*ww.y+a2.rgb*ww.z+a3.rgb*ww.w;
float rgh=a0.a*ww.x+a1.a*ww.y+a2.a*ww.z+a3.a*ww.w;
float baseRgh=rgh;
gNTS=mix(vec3(0.0,0.0,1.0), (n0.rgb*ww.x+n1.rgb*ww.y+n2.rgb*ww.z+n3.rgb*ww.w)*2.0-1.0, nearNrm);
gH=dot(hs,ww);
float macro=fbm2(wp*0.011);
alb*=0.8+0.4*macro;
float macro2=vn(wp*0.0035+31.0);
alb*=mix(vec3(0.94,0.97,0.9),vec3(1.07,1.02,0.9),macro2);
if(nearTile>0.01) alb*=mix(1.0, 0.9+0.2*vn(wp*0.05+5.0), nearTile);
alb*=uTint;
float rutH=0.0; float pud=0.0; float rutM=0.0;
vec2 defD=abs(wp-uDefCenter);
float defFade=1.0-smoothstep(38.0,46.0,max(defD.x,defD.y));
vec4 defS=defFade>0.005 ? texture2D(uDefTex,wp/96.0)*defFade : vec4(0.0);
float defDisp=-defS.r*0.16+defS.g*0.065;
#ifdef ROAD
 float rs=vRoad.x, rt=vRoad.y;
 float brk=smoothstep(0.25,0.55,fbm2(vec2(rt*0.035,3.1)));
 float rd=abs(abs(rs)-0.98);
 rutM=exp(-rd*rd/0.11)*uRut*mix(0.5,1.0,brk)*(1.0-smoothstep(3.2,4.8,abs(rs)))*(1.0-vSplat.z);
 float berm=exp(-rs*rs/1.6)*uRut*0.45*(1.0-vSplat.z);
 rutH=-rutM*0.11+berm*0.05;
 pud=uPuddle>0.01 ? smoothstep(0.5,0.6,fbm2(vec2(rs*0.32,rt*0.1)+2.3))*uPuddle*(0.35+1.1*rutM)*(1.0-vSplat.z) : 0.0;
 gNTS.xy*=1.0-0.5*rutM;
#else
 vec3 fnn=normalize(cross(dFdx(vWPos),dFdy(vWPos)));
 float flatM=smoothstep(0.94,0.99,abs(fnn.y));
 pud=(uPuddle>0.01 && flatM>0.01) ? smoothstep(0.62,0.7,fbm2(wp*0.04+9.0))*uPuddle*flatM : 0.0;
 float tao=vRoad.x; alb*=mix(0.55,1.0,tao);
#endif
float wetM=clamp(uWet+(macro-0.5)*0.7+rutM*0.5+defS.b*0.5,0.0,1.0);
alb*=mix(1.0,0.56,wetM*wetM*0.9);
alb=mix(alb,alb*0.52,defS.b*0.65);
#ifdef ROAD
 rgh=mix(rgh,rgh*0.45,wetM*0.9);
#else
 // Terra úmida continua fosca entre as poças; só a água acumulada ganha especular intenso.
 rgh=mix(rgh,rgh*0.68,wetM*0.75);
#endif
rgh=mix(rgh,min(rgh,0.22),defS.b*(0.2+0.65*max(uWet,uPuddle)));
alb=mix(alb,uWetCol,pud*0.75);
rgh=mix(rgh,0.16,pud);
gNTS=normalize(mix(gNTS,vec3(0.0,0.0,1.0),clamp(pud+defS.r*0.35,0.0,1.0)));
gPud=pud;
#ifdef ROAD
 gRough=clamp(rgh,0.08,1.0);
#else
 // Piso de rugosidade específico por material: preserva gelo, sem transformar laterais de terra em espelho.
 float roughFloor=mix(0.52,0.12,1.0-smoothstep(0.12,0.35,baseRgh));
 roughFloor=mix(roughFloor,0.08,pud);
 gRough=clamp(max(rgh,roughFloor),0.08,1.0);
#endif
gH=gH*0.03+rutH-pud*0.02+defDisp*0.6;
vec3 cloudWP=vWPos+uSunDir*max(0.0,(1800.0-vWPos.y)/max(uSunDir.y,0.15));
alb*=1.0-uCloudShadow*cloudDensity(cloudWP.xz);
diffuseColor.rgb=alb;
`;

export interface SplatOpts { road?: boolean; tile: number[]; rut?: number; wet?: number; puddle?: number; wetColor?: number; envI?: number; tint?: number }

export function makeSplatMaterial(layers: string[], o: SplatOpts) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: o.envI ?? 1 });
  const p = layers.map(getPBR);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uA0: { value: p[0].albedo }, uA1: { value: p[1].albedo }, uA2: { value: p[2].albedo }, uA3: { value: p[3].albedo },
      uN0: { value: p[0].normal }, uN1: { value: p[1].normal }, uN2: { value: p[2].normal }, uN3: { value: p[3].normal },
      uTile: { value: new THREE.Vector4(...o.tile.map((t) => 1 / t)) }, uTint: { value: new THREE.Color(o.tint ?? 0xffffff) },
      uWetCol: { value: new THREE.Color(o.wetColor ?? 0x2a1d12) }, uWet: { value: o.wet ?? 0 }, uRut: { value: o.rut ?? 0 }, uPuddle: { value: o.puddle ?? 0 },
      uTime: G.uTime, uSunDir: G.uSunDir, uCover: G.uCover, uWindDir: G.uWindDir, uCloudShadow: G.uCloudShadow,
      uDefTex: G.uDefTex, uDefCenter: G.uDefCenter,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSplat; attribute vec2 aRoad; varying vec4 vSplat; varying vec2 vRoad; varying vec3 vWPos;\nuniform sampler2D uDefTex; uniform vec2 uDefCenter;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat=aSplat; vRoad=aRoad; vWPos=(modelMatrix*vec4(transformed,1.0)).xyz;\n{ vec2 dd=abs(vWPos.xz-uDefCenter); float dm=1.0-smoothstep(38.0,46.0,max(dd.x,dd.y)); vec4 dv=texture2D(uDefTex,vWPos.xz/96.0)*dm; transformed.y+=(-dv.r*0.16+dv.g*0.065); vWPos.y+= (-dv.r*0.16+dv.g*0.065); }');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + (o.road ? '#define ROAD\n' : '') + SPLAT_FRAG_PARS)
      .replace('#include <map_fragment>', SPLAT_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', `
        { mat3 tb = tbnD(-vViewPosition, normal, vWPos.xz);
          normal = normalize(tb * gNTS);
          normal = bumpN(-vViewPosition, normal, gH);
          #ifdef ROAD
          #endif
        }`);
  };
  m.customProgramCacheKey = () => 'splat' + (o.road ? 'R' : 'T');
  return m;
}

// ───────────── Materiais padrão a partir da biblioteca PBR ─────────────
export function makeStd(name: string, o: { color?: number; side?: THREE.Side; rough?: number; metal?: number; envI?: number; normalScale?: number; vertexColors?: boolean } = {}) {
  const p = getPBR(name);
  const m = new THREE.MeshStandardMaterial({
    map: p.albedo, normalMap: p.normal, roughness: o.rough ?? p.rough, metalness: o.metal ?? 0,
    color: o.color ?? 0xffffff, side: o.side ?? THREE.FrontSide, envMapIntensity: o.envI ?? 1, vertexColors: o.vertexColors ?? false,
  });
  m.normalScale.setScalar(o.normalScale ?? 1);
  return m;
}

/** Vento: balanço por altura² + tremulação de folhas. */
export function addWind(m: THREE.Material, sway: number, flutter = 0) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.uTime = G.uTime; sh.uniforms.uWindDir = G.uWindDir; sh.uniforms.uWindK = G.uWindK;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWindDir; uniform float uWindK;')
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
#ifdef USE_INSTANCING
 vec3 ipw = instanceMatrix[3].xyz;
#else
 vec3 ipw = modelMatrix[3].xyz;
#endif
float wph = dot(ipw.xz, vec2(0.31,0.23));
float wrn = fract(sin(dot(ipw.xz, vec2(12.9898,78.233)))*43758.5453);
float wfr = 0.78 + 0.46*wrn;
float wan = (wrn-0.5)*0.9 + sin(uTime*0.23 + ipw.z*0.013)*0.35;
vec2 wdir = mat2(cos(wan), sin(wan), -sin(wan), cos(wan)) * uWindDir;
float wsw = sin(uTime*1.25*wfr + wph)*0.6 + sin(uTime*2.7*wfr + wph*1.9)*0.4;
float wgu = 0.65 + 0.35*sin(uTime*0.35 + ipw.x*0.01);
float whh = max(position.y, 0.0);
transformed.xz += wdir * wsw * wgu * uWindK * ${sway.toFixed(6)} * whh * whh;
${flutter > 0 ? `transformed += vec3(sin(uTime*7.0+position.x*3.1+position.z*2.3+wph), sin(uTime*6.0+position.y*2.7+wph*1.3), cos(uTime*8.0+position.z*3.7+wph)) * uWindK * ${flutter.toFixed(5)};` : ''}`);
  };
  const base = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (base ? base() : '') + `|wind${sway}_${flutter}`;
}
