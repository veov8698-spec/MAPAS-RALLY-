import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { G, GLSL_COMMON } from './materials';
import type { TrackDef } from './tracks';

export const SKY_U = {
  uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() }, uCloudDark: { value: 0.4 }, uSunDisk: { value: 1 },
  uEnvHDR: { value: null as THREE.Texture | null }, uHasEnv: { value: 0 }, uEnvRot: { value: 0 }, uEnvExp: { value: 1.0 }, uSkyMax: { value: 0.42 },
};

/** Função de céu reutilizada pela água (reflexos) */
export const SKY_GLSL = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uZenith, uHorizon, uSunCol, uFogCol; uniform float uCloudDark; uniform float uSunDisk;
uniform sampler2D uEnvHDR; uniform float uHasEnv; uniform float uEnvRot; uniform float uEnvExp; uniform float uSkyMax;
vec3 sampleEquirect(vec3 d){
  float c=cos(uEnvRot), s=sin(uEnvRot);
  vec3 rd=vec3(d.x*c-d.z*s, d.y, d.x*s+d.z*c);
  float u=atan(rd.z, rd.x)*0.15915494+0.5;
  // EXRLoader DataTexture (flipY=false): v=0 é o chão (base) e v=1 é o zênite (topo) -> amostra [1-uSkyMax .. 0.985] (100% céu/nuvens)
  float elev=asin(clamp(rd.y,0.0,0.9995))*0.63661977;
  float v=mix(1.0-uSkyMax,0.985,elev);
  vec3 hdr = texture2D(uEnvHDR, vec2(u, v)).rgb*uEnvExp;
  return min(hdr, vec3(3.5));
}
vec3 skyBase(vec3 d){
  float y=max(d.y,0.0); float sunD=max(dot(d,uSunDir),0.0);
  vec3 col=mix(uHorizon,uZenith,pow(y,0.42));
  col+=uSunCol*pow(sunD,7.0)*0.2*(1.0-pow(y,0.5)*0.7);
  col+=uSunCol*pow(sunD,160.0)*0.8;
  col+=uSunCol*smoothstep(0.99935,0.99985,sunD)*28.0*uSunDisk;
  return col;
}
vec3 skyFull(vec3 d){
  if(uHasEnv>0.5){
    vec3 env=sampleEquirect(d);
    float sunD=max(dot(d,uSunDir),0.0);
    // Detecta nuvens no HDRI (brilho alto + baixa saturação azul) para esconder o disco solar atrás das nuvens
    float lumH=dot(env,vec3(0.2126,0.7152,0.0722));
    float blueEx=(env.b-env.r)/(lumH+0.08);
    float cloudM=smoothstep(0.16,0.58,lumH)*smoothstep(0.32,0.04,blueEx);
    float disc=pow(sunD,520.0)*4.8*(1.0-cloudM*0.95);
    float corona=(pow(sunD,68.0)*0.95+pow(sunD,12.0)*0.26)*(0.55+0.45*(1.0-cloudM));
    float cloudRim=pow(sunD,22.0)*0.45*cloudM;
    env+=uSunCol*(disc+corona+cloudRim)*uSunDisk;
    vec3 horiz=mix(uFogCol, uHorizon, 0.45);
    vec3 skyCol=mix(horiz, env, smoothstep(-0.01, 0.075, d.y));
    return mix(uFogCol, skyCol, smoothstep(-0.035, 0.035, d.y));
  }
  vec3 col=skyBase(d);
  if(d.y>0.015){
    float sunD=max(dot(d,uSunDir),0.0);
    vec2 p=d.xz/d.y*1800.0;
    float dn=cloudDensity(p);
    float dn2=cloudDensity(p+uSunDir.xz/max(uSunDir.y,0.1)*260.0);
    float lit=clamp(1.0-(dn2-dn*0.55)*1.35,0.0,1.0);
    vec3 shadow=mix(vec3(0.46,0.5,0.6),vec3(0.2,0.22,0.27),uCloudDark)*(0.6+0.5*uHorizon);
    vec3 bright=mix(vec3(1.0),uSunCol,0.45)*1.15;
    vec3 cl=mix(shadow,bright,lit);
    cl*=1.0-0.28*smoothstep(0.55,1.0,dn);
    cl+=uSunCol*pow(sunD,5.0)*(1.0-dn)*0.55;
    float a=dn*smoothstep(0.015,0.2,d.y);
    cl=mix(cl,uFogCol,0.55*(1.0-smoothstep(0.02,0.35,d.y)));
    col=mix(col,cl,a*0.97);
    // cirros altos
    vec2 p2=d.xz/d.y*4800.0; vec2 q=vec2(p2.x*0.00011+uTime*0.0008,p2.y*0.00048);
    float c2=smoothstep(0.5,0.85,fbm3(q*vec2(1.0,1.0)+3.0))*0.32*smoothstep(0.04,0.3,d.y)*(1.0-uCover*0.4);
    col=mix(col,mix(vec3(1.0),uSunCol,0.4)*0.95,c2);
  }
  col=mix(uFogCol,col,smoothstep(-0.02,0.16,d.y));
  return col;
}
`;

export class Sky {
  mesh: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sunDir = new THREE.Vector3();
  hdrTex: THREE.Texture | null = null;
  envRT: THREE.WebGLRenderTarget | null = null;
  constructor(public def: TrackDef) {
    const e = def.env;
    const az = (e.sunAz * Math.PI) / 180, el = (e.sunEl * Math.PI) / 180;
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    G.uSunDir.value.copy(this.sunDir); G.uCover.value = e.cover; G.uCloudShadow.value = 0.18 + e.cover * 0.2;
    G.uWindK.value = e.wind;
    SKY_U.uZenith.value.set(e.zenith); SKY_U.uHorizon.value.set(e.horizon); SKY_U.uSunCol.value.set(e.sunColor); SKY_U.uFogCol.value.set(e.fog);
    SKY_U.uCloudDark.value = e.cloudDark;
    SKY_U.uHasEnv.value = 0; SKY_U.uEnvHDR.value = null;
    SKY_U.uEnvRot.value = az * 0.35;
    SKY_U.uEnvExp.value = ({ mudForest: 1.62, jungle: 1.38, pine: 1.38, autumn: 1.38, desert: 1.35, snow: 1.55, coast: 1.35, urban: 1.32 } as Record<string, number>)[def.biome] ?? 1.25;
    SKY_U.uSkyMax.value = ({ mudForest: 0.45, jungle: 0.34, pine: 0.48, autumn: 0.47, desert: 0.40, snow: 0.56, coast: 0.34, urban: 0.14 } as Record<string, number>)[def.biome] ?? 0.4;
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { uTime: G.uTime, uSunDir: G.uSunDir, uCover: G.uCover, uWindDir: G.uWindDir, ...SKY_U },
      vertexShader: 'varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `varying vec3 vDir; ${SKY_GLSL}\nvoid main(){ gl_FragColor=vec4(skyFull(normalize(vDir)),1.0); }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(8000, 40, 24), mat);
    this.mesh.renderOrder = -100; this.mesh.frustumCulled = false;
    this.sun = new THREE.DirectionalLight(e.sunColor, e.sunI);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 1; sc.far = 480;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.45; this.sun.shadow.radius = 2.5;
    this.hemi = new THREE.HemisphereLight(e.zenith, e.fog, def.biome === 'snow' ? 0.65 : (def.biome === 'mudForest' || def.biome === 'jungle' || def.biome === 'pine' || def.biome === 'autumn') ? 0.4 : 0.54);
  }
  async loadHDRI(renderer: THREE.WebGLRenderer): Promise<THREE.Texture | null> {
    const fileMap: Record<string, string> = { jungle: 'dayClouds114', coast: 'dayClouds114' };
    const hdriName = fileMap[this.def.biome] ?? this.def.biome;
    try {
      const tex = await new EXRLoader().loadAsync(`./hdri/${hdriName}.exr`);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      this.hdrTex = tex;
      SKY_U.uEnvHDR.value = tex;
      SKY_U.uHasEnv.value = 1;
      const pm = new THREE.PMREMGenerator(renderer);
      pm.compileEquirectangularShader();
      this.envRT = pm.fromEquirectangular(tex);
      pm.dispose();
      return this.envRT.texture;
    } catch {
      SKY_U.uHasEnv.value = 0;
      return null;
    }
  }
  /** gera o ambiente IBL a partir do próprio céu (fallback) */
  environment(renderer: THREE.WebGLRenderer) {
    if (this.envRT) return this.envRT.texture;
    SKY_U.uSunDisk.value = 0;
    const sc = new THREE.Scene(); const m = this.mesh.clone(); sc.add(m);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(sc, 0, 1, 9000);
    pm.dispose(); SKY_U.uSunDisk.value = 1;
    this.envRT = rt;
    return rt.texture;
  }
  dispose() {
    this.hdrTex?.dispose(); this.hdrTex = null;
    this.envRT?.dispose(); this.envRT = null;
    SKY_U.uEnvHDR.value = null; SKY_U.uHasEnv.value = 0;
  }
  update(cam: THREE.Camera, target: THREE.Vector3, shadowRes: number) {
    this.mesh.position.copy(cam.position);
    // sombra segue o veículo com snap por texel
    const texel = 124 / shadowRes;
    const sx = Math.round(target.x / texel) * texel, sy = Math.round(target.y / texel) * texel, sz = Math.round(target.z / texel) * texel;
    this.sun.target.position.set(sx, sy, sz); this.sun.target.updateMatrixWorld();
    this.sun.position.set(sx + this.sunDir.x * 300, sy + this.sunDir.y * 300, sz + this.sunDir.z * 300);
  }
}
