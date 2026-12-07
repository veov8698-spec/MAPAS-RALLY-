import * as THREE from 'three';
import { G, GLSL_COMMON } from './materials';
import type { TrackDef } from './tracks';

export const SKY_U = {
  uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() }, uCloudDark: { value: 0.4 }, uSunDisk: { value: 1 },
};

/** Função de céu reutilizada pela água (reflexos) */
export const SKY_GLSL = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uZenith, uHorizon, uSunCol, uFogCol; uniform float uCloudDark; uniform float uSunDisk;
vec3 skyBase(vec3 d){
  float y=max(d.y,0.0); float sunD=max(dot(d,uSunDir),0.0);
  vec3 col=mix(uHorizon,uZenith,pow(y,0.42));
  col+=uSunCol*pow(sunD,7.0)*0.2*(1.0-pow(y,0.5)*0.7);
  col+=uSunCol*pow(sunD,160.0)*0.8;
  col+=uSunCol*smoothstep(0.99935,0.99985,sunD)*28.0*uSunDisk;
  return col;
}
vec3 skyFull(vec3 d){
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
  constructor(public def: TrackDef) {
    const e = def.env;
    const az = (e.sunAz * Math.PI) / 180, el = (e.sunEl * Math.PI) / 180;
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    G.uSunDir.value.copy(this.sunDir); G.uCover.value = e.cover; G.uCloudShadow.value = 0.18 + e.cover * 0.2;
    G.uWindK.value = e.wind;
    SKY_U.uZenith.value.set(e.zenith); SKY_U.uHorizon.value.set(e.horizon); SKY_U.uSunCol.value.set(e.sunColor); SKY_U.uFogCol.value.set(e.fog);
    SKY_U.uCloudDark.value = e.cloudDark;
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
    sc.left = -120; sc.right = 120; sc.top = 120; sc.bottom = -120; sc.near = 1; sc.far = 700;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.5;
    this.hemi = new THREE.HemisphereLight(e.zenith, e.fog, 0.35);
  }
  /** gera o ambiente IBL a partir do próprio céu */
  environment(renderer: THREE.WebGLRenderer) {
    SKY_U.uSunDisk.value = 0;
    const sc = new THREE.Scene(); const m = this.mesh.clone(); sc.add(m);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(sc, 0, 1, 9000);
    pm.dispose(); SKY_U.uSunDisk.value = 1;
    return rt.texture;
  }
  update(cam: THREE.Camera, target: THREE.Vector3, shadowRes: number) {
    this.mesh.position.copy(cam.position);
    // sombra segue o veículo com snap por texel
    const texel = 240 / shadowRes;
    const sx = Math.round(target.x / texel) * texel, sy = Math.round(target.y / texel) * texel, sz = Math.round(target.z / texel) * texel;
    this.sun.target.position.set(sx, sy, sz); this.sun.target.updateMatrixWorld();
    this.sun.position.set(sx + this.sunDir.x * 300, sy + this.sunDir.y * 300, sz + this.sunDir.z * 300);
  }
}
