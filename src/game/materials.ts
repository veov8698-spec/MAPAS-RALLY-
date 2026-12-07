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
};

export const GLSL_COMMON = /* glsl */ `
uniform float uTime; uniform vec3 uSunDir; uniform float uCover; uniform vec2 uWindDir;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x), mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x), f.y); }
float fbm3(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<3;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=0.5; } return s; }
float fbm5(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=0.5; } return s; }
float cloudDensity(vec2 p){
  vec2 q = p*0.00042 + uWindDir*uTime*0.0035;
  float d = fbm5(q)*0.78 + fbm3(q*3.7+7.3)*0.34;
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
 float hfYc = min(cameraPosition.y - ${f(base)}, 60.0); float hfYp = min(vFogWY - ${f(base)}, 60.0); float hfDy = hfYp - hfYc;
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
uniform sampler2D uA0,uA1,uA2,uA3,uN0,uN1,uN2,uN3;
uniform vec3 uTint; uniform vec4 uTile; uniform vec3 uWetCol; uniform float uWet; uniform float uRut; uniform float uPuddle; uniform float uCloudShadow;
varying vec4 vSplat; varying vec2 vRoad; varying vec3 vWPos;
vec3 gNTS; float gRough; float gH; float gPud;
vec4 sA(sampler2D t, vec2 p, float s){ vec4 a=texture2D(t,p*s); vec4 b=texture2D(t,vec2(p.y,-p.x)*s*0.173+vec2(0.37,0.71)); return mix(a,b,0.34); }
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
vec4 a0=sA(uA0,wp,uTile.x), a1=sA(uA1,wp,uTile.y), a2=sA(uA2,wp,uTile.z), a3=sA(uA3,wp,uTile.w);
vec4 n0=sA(uN0,wp,uTile.x), n1=sA(uN1,wp,uTile.y), n2=sA(uN2,wp,uTile.z), n3=sA(uN3,wp,uTile.w);
vec4 hs=vec4(n0.a,n1.a,n2.a,n3.a);
vec4 ww=pow(max(vSplat,vec4(0.0))*(0.3+hs)+1e-4, vec4(2.2)); ww/=dot(ww,vec4(1.0));
vec3 alb=a0.rgb*ww.x+a1.rgb*ww.y+a2.rgb*ww.z+a3.rgb*ww.w;
float rgh=a0.a*ww.x+a1.a*ww.y+a2.a*ww.z+a3.a*ww.w;
gNTS=(n0.rgb*ww.x+n1.rgb*ww.y+n2.rgb*ww.z+n3.rgb*ww.w)*2.0-1.0;
gH=dot(hs,ww);
float macro=fbm3(wp*0.011);
alb*=0.8+0.4*macro;
float macro2=fbm3(wp*0.0035+31.0);
alb*=mix(vec3(0.94,0.97,0.9),vec3(1.07,1.02,0.9),macro2);
alb*=0.9+0.2*fbm3(wp*0.05+5.0);
alb*=uTint;
float rutH=0.0; float pud=0.0; float rutM=0.0;
#ifdef ROAD
 float rs=vRoad.x, rt=vRoad.y;
 float brk=smoothstep(0.25,0.55,fbm3(vec2(rt*0.035,3.1)));
 float rd=abs(abs(rs)-0.98);
 rutM=exp(-rd*rd/0.11)*uRut*mix(0.5,1.0,brk)*(1.0-smoothstep(2.6,3.6,abs(rs)))*(1.0-vSplat.z);
 float berm=exp(-rs*rs/1.6)*uRut*0.45*(1.0-vSplat.z);
 rutH=-rutM*0.11+berm*0.05;
 pud=smoothstep(0.5,0.6,fbm3(vec2(rs*0.32,rt*0.1)+2.3))*uPuddle*(0.35+1.1*rutM)*(1.0-vSplat.z);
 gNTS.xy*=1.0-0.5*rutM;
#else
 vec3 fnn=normalize(cross(dFdx(vWPos),dFdy(vWPos)));
 float flatM=smoothstep(0.94,0.99,abs(fnn.y));
 pud=smoothstep(0.62,0.7,fbm3(wp*0.04+9.0))*uPuddle*flatM;
 float tao=vRoad.x; alb*=mix(0.55,1.0,tao);
#endif
float wetM=clamp(uWet+(macro-0.5)*0.7+rutM*0.5,0.0,1.0);
alb*=mix(1.0,0.58,wetM*wetM*0.9);
rgh=mix(rgh,rgh*0.45,wetM*0.9);
alb=mix(alb,uWetCol,pud*0.85);
rgh=mix(rgh,0.035,pud);
gNTS=normalize(mix(gNTS,vec3(0.0,0.0,1.0),pud));
gPud=pud;
gRough=clamp(rgh,0.03,1.0);
gH=gH*0.03+rutH-pud*0.02;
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
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSplat; attribute vec2 aRoad; varying vec4 vSplat; varying vec2 vRoad; varying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat=aSplat; vRoad=aRoad; vWPos=(modelMatrix*vec4(transformed,1.0)).xyz;');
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
float wsw = sin(uTime*1.25 + wph)*0.6 + sin(uTime*2.7 + wph*1.9)*0.4;
float wgu = 0.65 + 0.35*sin(uTime*0.35 + ipw.x*0.01);
float whh = max(position.y, 0.0);
transformed.xz += uWindDir * wsw * wgu * uWindK * ${sway.toFixed(6)} * whh * whh;
${flutter > 0 ? `transformed += vec3(sin(uTime*7.0+position.x*3.1+position.z*2.3+wph), sin(uTime*6.0+position.y*2.7+wph*1.3), cos(uTime*8.0+position.z*3.7+wph)) * uWindK * ${flutter.toFixed(5)};` : ''}`);
  };
  const base = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (base ? base() : '') + `|wind${sway}_${flutter}`;
}
