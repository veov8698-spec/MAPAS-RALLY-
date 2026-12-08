import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { TRACKS, SURF } from './tracks';
import type { TrackDef } from './tracks';
import { makeRelief } from './relief';
import { buildRoad, buildRoadGeometry } from './road';
import type { Road } from './road';
import { Terrain } from './terrain';
import { G, GroundDeformer, installFog, makeSplatMaterial } from './materials';
import { Sky } from './sky';
import { buildVegetation } from './vegetation';
import { buildProps } from './props';
import { WaterSystem, makeWaterfalls } from './water';
import { buildCar, CarPhysics, Trails, SURF_INFO, WR, REST } from './vehicle';
import type { CarModel } from './vehicle';
import { FX, Ambient } from './particles';
import { mulberry32, clamp, lerp } from './noise';
import { disposePBR, preloadPBR } from './textures';
import { STYLES } from './style';

export interface Hud {
  speed: number; gear: number; rpm: number; time: number; state: 'loading' | 'countdown' | 'racing' | 'finished'; countdown: number;
  cp: number; cpTotal: number; splits: number[]; progress: number; corner: { dir: number; sev: number; dist: number } | null; surface: string;
  mapX: number; mapY: number; heading: number; msg: string; msgT: number; best: number | null; cam: number; fps: number; newBest: boolean; wrongWay: boolean; paused: boolean; slip: number; res: number; occ: string;
}
export interface QualityCfg { pr: number; shadow: number; veg: number; msaa: number }
export const QUALITY: Record<string, QualityCfg> = {
  low: { pr: 0.85, shadow: 1024, veg: 0.45, msaa: 0 },
  med: { pr: 1, shadow: 2048, veg: 0.62, msaa: 2 },
  high: { pr: 1.25, shadow: 2048, veg: 0.85, msaa: 4 },
  ultra: { pr: 1.5, shadow: 3072, veg: 1.0, msaa: 4 },
};

const GRADE = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uExposure: { value: 1 }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uShafts: { value: 0 }, uSpeed: { value: 0 }, uTime: { value: 0 }, uSat: { value: 1.0 }, uWarm: { value: new THREE.Vector3(1.03, 1.0, 0.95) }, uAspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uExposure; uniform vec2 uSun; uniform float uShafts; uniform float uSpeed; uniform float uTime; uniform float uSat; uniform vec3 uWarm; uniform float uAspect; varying vec2 vUv;
float lum(vec3 c){ return dot(c,vec3(0.2126,0.7152,0.0722)); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 uv=vUv; vec2 c=uv-0.5;
  vec3 col;
  float rs=uSpeed*0.032; // desfoque radial de velocidade
  float rr=dot(c,c);
  if(rs*rr>0.0005){
    col=vec3(0.0);
    for(int i=0;i<4;i++){ float k=float(i)/3.0; col+=texture2D(tDiffuse, uv-c*rs*k*rr*4.0).rgb; }
    col*=0.25;
  } else {
    col=texture2D(tDiffuse, uv).rgb;
  }
  if(uShafts>0.01){
    vec2 d=(uSun-uv); float len=length(d); vec2 stp=d/10.0*0.9; vec2 p=uv+stp*hash(uv*1713.0+uTime); float acc=0.0; float w=1.0;
    for(int i=0;i<10;i++){ p+=stp; vec3 s=texture2D(tDiffuse,p).rgb; float l=smoothstep(2.0,12.0,min(lum(s),14.0)); acc+=l*w; w*=0.87; }
    float vis=smoothstep(1.3,0.0,len);
    col+=vec3(1.0,0.86,0.62)*acc*0.028*uShafts*(0.35+vis);
    // Iluminação solar atmosférica + halo / círculos coloridos suaves de lente óptica no canto oposto ao sol
    float sunLum=lum(texture2D(tDiffuse,clamp(uSun,0.02,0.98)).rgb);
    float occ=mix(0.22,1.0,smoothstep(0.32,1.2,sunLum));
    float onScr=smoothstep(1.38,0.18,len);
    float dSun=length(d*vec2(uAspect,1.0));
    float sunWash=(exp(-dSun*2.0)*0.24+exp(-dSun*5.8)*0.34)*occ*onScr;
    col+=vec3(1.0,0.92,0.74)*sunWash*uShafts;
    vec2 ax=vec2(0.5)-uSun;
    vec2 gPos1=uSun+ax*1.46; vec2 gPos2=uSun+ax*1.86; vec2 gPos3=uSun+ax*2.18;
    float b1=smoothstep(0.095,0.02,length((uv-gPos1)*vec2(uAspect,1.0)));
    float b2=smoothstep(0.058,0.015,length((uv-gPos2)*vec2(uAspect,1.0)));
    float b3=smoothstep(0.075,0.015,length((uv-gPos3)*vec2(uAspect,1.0)));
    float rD=length((uv-gPos2)*vec2(uAspect,1.0));
    vec3 irid=vec3(smoothstep(0.02,0.0,abs(rD-0.17)),smoothstep(0.02,0.0,abs(rD-0.185)),smoothstep(0.02,0.0,abs(rD-0.20)));
    vec3 flare=b1*vec3(0.95,0.66,0.34)*0.052+b2*vec3(0.34,0.8,0.94)*0.048+b3*vec3(0.76,0.44,0.86)*0.042+irid*0.036;
    col+=flare*uShafts*onScr*occ;
  }
  col*=uExposure*uWarm;
  col=aces(col);
  float l=lum(col);
  // gradação de cinema: sombras frias/esverdeadas, altas luzes quentes, curva S moderada, dessaturação nas sombras
  col*=mix(vec3(0.93,1.0,0.985),vec3(1.035,1.0,0.935),smoothstep(0.08,0.65,l));
  col=mix(col,col*col*(3.0-2.0*col),0.32);
  col=mix(vec3(lum(col)),col,uSat*(0.84+0.26*smoothstep(0.0,0.45,l)));
  float v=1.0-smoothstep(0.3,0.95,length(c*vec2(uAspect,1.0))*1.15); col*=mix(0.66,1.0,v);
  col+= (hash(uv*vec2(1920.0,1080.0)+uTime)-0.5)*0.014;
  col=pow(max(col,0.0),vec3(1.0/2.2));
  gl_FragColor=vec4(col,1.0);
}`,
};

class AudioSys {
  ctx: AudioContext | null = null; o1!: OscillatorNode; o2!: OscillatorNode; g!: GainNode; f!: BiquadFilterNode; ng!: GainNode; nf!: BiquadFilterNode; muted = false; master!: GainNode;
  start() {
    try {
      const ctx = (this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)());
      this.master = ctx.createGain(); this.master.gain.value = 0.6; this.master.connect(ctx.destination);
      this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = ctx.createOscillator(); this.o2.type = 'square';
      this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass'; this.f.frequency.value = 700; this.g = ctx.createGain(); this.g.gain.value = 0;
      this.o1.connect(this.f); this.o2.connect(this.f); this.f.connect(this.g); this.g.connect(this.master); this.o1.start(); this.o2.start();
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; this.nf = ctx.createBiquadFilter(); this.nf.type = 'bandpass'; this.nf.frequency.value = 600; this.nf.Q.value = 0.6;
      this.ng = ctx.createGain(); this.ng.gain.value = 0; src.connect(this.nf); this.nf.connect(this.ng); this.ng.connect(this.master); src.start();
    } catch { this.ctx = null; }
  }
  update(rpm: number, thr: number, speed: number, slip: number, paused: boolean) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const f = 34 + rpm * 120;
    this.o1.frequency.setTargetAtTime(f, t, 0.05); this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.f.frequency.setTargetAtTime(380 + rpm * 1500 + thr * 700, t, 0.08);
    this.g.gain.setTargetAtTime(paused || this.muted ? 0 : 0.05 + 0.08 * thr + rpm * 0.03, t, 0.08);
    this.nf.frequency.setTargetAtTime(300 + speed * 18 + slip * 400, t, 0.1);
    this.ng.gain.setTargetAtTime(paused || this.muted ? 0 : Math.min(0.28, speed * 0.0026 + slip * 0.1), t, 0.1);
  }
  thump(i: number) {
    if (!this.ctx || this.muted) return; const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    g.gain.setValueAtTime(Math.min(0.5, i * 0.12), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.35);
  }
  dispose() { this.ctx?.close(); }
}

const DUST_COL: Record<string, [number, number, number]> = {
  mud: [0.2, 0.14, 0.09], mudRed: [0.5, 0.25, 0.14], dirt: [0.58, 0.47, 0.34], dirtRed: [0.64, 0.34, 0.22], gravel: [0.62, 0.59, 0.54], dirtPacked: [0.62, 0.52, 0.38],
  sandPacked: [0.9, 0.62, 0.38], sandFine: [0.94, 0.68, 0.42], sandCoarse: [0.88, 0.6, 0.36], snowPacked: [0.94, 0.96, 1], snowFluffy: [1, 1, 1], asphalt: [0.72, 0.74, 0.78], concrete: [0.7, 0.7, 0.68],
};

export class Game {
  def: TrackDef; q: QualityCfg; renderer!: THREE.WebGLRenderer; composer!: EffectComposer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  road!: Road; terrain!: Terrain; sky!: Sky; car!: CarPhysics; model!: CarModel; fx!: FX; ambient!: Ambient; water!: WaterSystem; veg!: ReturnType<typeof buildVegetation>; props!: ReturnType<typeof buildProps>;
  trails: Trails[] = []; deformer!: GroundDeformer; audio = new AudioSys(); grade!: ShaderPass; bloom!: UnrealBloomPass;
  hud: Hud; keys: Record<string, boolean> = {}; raf = 0; last = 0; acc = 0; disposed = false; waterBases: THREE.Vector3[] = [];
  state: Hud['state'] = 'loading'; raceT = 0; cdT = 0; cpIdx = 0; splits: number[] = []; lastCpI = 12; progI = 0; mapPts: number[][] = []; mapMin = [0, 0]; mapScale = 1;
  cam = { t: 0, kick: 0, kickV: 0, roll: 0, lead: 0, pitch: 0, was: true }; camMode = 0; camPos = new THREE.Vector3(); camYaw = 0; camInit = false; shake = 0; paused = false; resetT = 0; offRoadT = 0; msgTimer = 0; fpsAcc = 0; fpsN = 0; dynT = 0; pr = 1;
  inp = { throttle: 0, brake: 0, steer: 0, hand: 0 }; steerIn = 0; prevF = 0; accelF = 0; dirt = 0; finishT = 0; onFinish?: (t: number, best: boolean) => void;
  private tmp = { y: 0, surf: 1, onRoad: true, bridge: false, ni: 0 }; private _dm = new THREE.Matrix4(); private _q = new THREE.Quaternion(); private _frustum = new THREE.Frustum(); private _proj = new THREE.Matrix4();
  private keyDown = (e: KeyboardEvent) => {
    this.keys[e.code] = true;
    if (e.code === 'KeyR') this.reset(); if (e.code === 'KeyC') { this.camMode = (this.camMode + 1) % 4; } if (e.code === 'KeyM') this.audio.muted = !this.audio.muted;
    if (e.code === 'KeyP' || e.code === 'Escape') this.paused = !this.paused;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  };
  private keyUp = (e: KeyboardEvent) => { this.keys[e.code] = false; };
  private resize = () => {
    const c = this.canvas, w = c.clientWidth || window.innerWidth, h = c.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(this.pr); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(this.pr); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.grade.uniforms.uAspect.value = w / h;
  };

  constructor(public canvas: HTMLCanvasElement, public trackIndex: number, public quality: string, public progress: (p: number, msg: string) => void) {
    this.def = TRACKS[trackIndex]; this.q = QUALITY[quality] ?? QUALITY.med;
    this.camera = new THREE.PerspectiveCamera(62, 1.6, 0.35, 12000);
    this.hud = { speed: 0, gear: 1, rpm: 0.2, time: 0, state: 'loading', countdown: 3, cp: 0, cpTotal: 4, splits: [], progress: 0, corner: null, surface: '', mapX: 0, mapY: 0, heading: 0, msg: '', msgT: 0, best: null, cam: 0, fps: 60, newBest: false, wrongWay: false, paused: false, slip: 0, res: 1, occ: '0/0' };
  }

  private async yieldUI(p: number, msg: string) { this.progress(p, msg); await new Promise((r) => setTimeout(r, 30)); }

  async init() {
    const def = this.def, e = def.env, rnd = mulberry32(def.seed * 31 + 7);
    this.pr = Math.min(window.devicePixelRatio || 1, this.q.pr);
    await this.yieldUI(3, 'Agente 01 · Engenheiro de Pistas — calculando splines, curvas e elevações');
    const rel = makeRelief(def); this.road = buildRoad(def, rel.relief);
    await this.yieldUI(14, 'Agente 01 · Esculpindo terreno, valetas, encostas e pontes');
    this.terrain = new Terrain(def, this.road, rel);
    const fogFar = 2.2 / e.fogD;
    installFog(e.hfD, e.hfFall, this.terrain.meanY + e.hfBase);
    // renderer
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', alpha: false }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping; r.setClearColor(0x000000);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.q.msaa });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(128, 128), e.bloom * 0.42, 0.5, 1.45);
    this.bloom.enabled = (this.quality === 'high' || this.quality === 'ultra') && e.bloom > 0.05;
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE); const sty = STYLES[def.biome]; this.grade.uniforms.uSat.value = sty.sat; this.grade.uniforms.uWarm.value.set(sty.warm[0], sty.warm[1], sty.warm[2]); this.grade.uniforms.uExposure.value = e.exposure; this.grade.uniforms.uShafts.value = e.shafts; this.composer.addPass(this.grade);
    this.resize();
    await this.yieldUI(22, 'Agente 02 · Carregando texturas PBR fotográficas (albedo, normal, rugosidade, AO e altura)');
    const bioMats: Record<string, string[]> = {
      mudForest: ['barkOak', 'barkAsh', 'barkMoss'],
      jungle: ['barkTrop', 'barkMoss', 'barkRed', 'barkPalm'],
      pine: ['barkPine', 'barkBirch', 'barkRed'],
      autumn: ['barkOak', 'barkAsh', 'barkBirch', 'barkRed', 'barkMoss'],
      desert: ['rockStrata', 'barkOak'],
      snow: ['barkPine', 'barkRed', 'ice'],
      coast: ['barkPalm', 'barkTrop', 'barkAsh'],
      urban: ['barkAsh', 'asphalt', 'brick', 'corrugated', 'metalRust'],
    };
    const neededTextures = [
      ...def.ground.layers,
      ...def.road.layers,
      'concrete', 'metal', 'rubber', 'straw', 'wood', 'woodOld', 'rock',
      ...(bioMats[def.biome] ?? []),
    ];
    const texSize = this.q.pr >= 0.9 ? 1024 : 512;
    await preloadPBR(neededTextures, texSize, (done, total, name) => {
      if (!this.disposed) this.progress(22 + Math.round((done / Math.max(total, 1)) * 16), `Agente 02 · Textura PBR ${done}/${total} (${name})`);
    });
    if (this.disposed) return;
    const wetCol = { mudForest: 0x2a1d12, jungle: 0x4a2216, pine: 0x30343a, autumn: 0x2e2012, desert: 0x6a4a28, snow: 0x7a8a98, coast: 0x3a2a1c, urban: 0x0d0f12 }[def.biome];
    const gMat = makeSplatMaterial(def.ground.layers, { tile: def.ground.scale, wet: def.ground.wet, puddle: def.ground.wet > 0.3 ? 0.5 : 0, wetColor: wetCol, envI: e.envI * 0.62, tint: sty.groundTint });
    await this.yieldUI(39, 'Agente 02 · Aplicando materiais da estrada e superfícies');
    const rMat = makeSplatMaterial(def.road.layers, { road: true, tile: def.road.scale, rut: def.road.rut, wet: def.road.wet, puddle: def.road.wet, wetColor: wetCol, envI: e.envI, tint: sty.roadTint });
    rMat.polygonOffset = true; rMat.polygonOffsetFactor = -2; rMat.polygonOffsetUnits = -2;
    await this.yieldUI(44, 'Agente 04 · Céu HDRI (ambientCG), iluminação solar e atmosfera');
    this.sky = new Sky(def); this.scene.add(this.sky.mesh, this.sky.sun, this.sky.sun.target, this.sky.hemi);
    this.sky.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow);
    await this.sky.loadHDRI(r);
    if (this.disposed) return;
    this.scene.environment = this.sky.environment(r); this.scene.environmentIntensity = e.envI;
    this.scene.fog = new THREE.FogExp2(e.fog, e.fogD);
    G.uWindDir.value.set(Math.cos(0.4), Math.sin(0.4));
    this.deformer = new GroundDeformer();
    const tg = this.terrain.buildMeshes(gMat); this.scene.add(tg);
    const rm = new THREE.Mesh(buildRoadGeometry(this.road), rMat); rm.receiveShadow = true; rm.renderOrder = 1; this.scene.add(rm);
    await this.yieldUI(54, 'Agente 03 · Vegetação procedural — árvores, galhos, raízes e rochas');
    this.veg = buildVegetation(def, this.terrain, this.road, rnd, this.q.veg, fogFar); this.scene.add(this.veg.root);
    await this.yieldUI(72, 'Agente 01 + 05 · Proteções, sinalização, pontes, túneis e checkpoints');
    this.props = buildProps(def, this.terrain, this.road, rnd, this.q.veg, this.veg.colliders); this.scene.add(this.props.root);
    await this.yieldUI(84, 'Agente 04 · Oceano, riachos, gelo e cachoeiras');
    this.water = new WaterSystem(this.terrain, def); this.scene.add(this.water.group);
    const wf = def.biome === 'jungle' ? 5 : def.biome === 'pine' ? 3 : 0;
    if (wf) { const w = makeWaterfalls(this.terrain, wf, def.seed); this.scene.add(w.group); this.waterBases = w.bases; }
    await this.yieldUI(92, 'Agente 05 · Engenheiro de Qualidade — validando física, colisões e desempenho');
    this.model = buildCar(); this.scene.add(this.model.group);
    this.model.headlight.intensity = def.biome === 'snow' ? 540 : def.biome === 'mudForest' ? 280 : def.biome === 'urban' ? 220 : 140;
    this.model.headlight.distance = def.biome === 'snow' ? 145 : 100;
    this.car = new CarPhysics((x, z, o) => this.terrain.ground(x, z, o), this.veg.colliders);
    this.car.wet = def.road.wet; this.car.soft = def.biome === 'snow' ? 1.0 : 1;
    const light = new THREE.Color(e.sunColor).multiplyScalar(0.5).add(new THREE.Color(e.horizon).multiplyScalar(0.45));
    light.r = Math.min(1, light.r); light.g = Math.min(1, light.g); light.b = Math.min(1, light.b);
    this.fx = new FX(new THREE.Color(e.fog), e.fogD, light); this.fx.ground = (x, z) => this.terrain.ground(x, z, this.tmp).y; this.scene.add(this.fx.points);
    this.ambient = new Ambient(e.weather, e.weatherI, new THREE.Color(e.fog), light); this.scene.add(this.ambient.group);
    for (let i = 0; i < 4; i++) { const t = new Trails(i); this.trails.push(t); this.scene.add(t.mesh); }
    // minimapa
    const S = this.road.samples; let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    S.forEach((p) => { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mnz = Math.min(mnz, p.z); mxz = Math.max(mxz, p.z); });
    this.mapScale = 1 / Math.max(mxx - mnx, mxz - mnz); this.mapMin = [mnx, mnz];
    for (let i = 0; i < S.length; i += 4) this.mapPts.push([(S[i].x - mnx) * this.mapScale, (S[i].z - mnz) * this.mapScale]);
    const bk = localStorage.getItem('rally_best_' + def.id); this.hud.best = bk ? parseFloat(bk) : null;
    this.reset(true);
    this.state = 'countdown'; this.cdT = 0; this.hud.state = 'countdown';
    window.addEventListener('keydown', this.keyDown); window.addEventListener('keyup', this.keyUp); window.addEventListener('resize', this.resize);
    this.audio.start();
    await this.yieldUI(100, 'Pronto para largar');
    this.last = performance.now(); this.loop(this.last);
  }

  reset(toStart = false) {
    const S = this.road.samples; const i = toStart ? 0 : Math.max(0, this.lastCpI);
    const si = toStart ? this.props.startI - 7 : i; const p = S[clamp(si, 0, S.length - 1)];
    this.terrain.ground(p.x, p.z, this.tmp);
    this.car.place(p.x, this.tmp.y, p.z, Math.atan2(p.tx, p.tz)); this.progI = clamp(si, 0, S.length - 1);
    this.camInit = false; this.resetT = 0; this.offRoadT = 0; this.trails.forEach((t) => t.breakStrip());
    if (toStart) this.deformer?.clear();
    this.deformer?.updateCenter(p.x, p.z);
    if (!toStart) this.flash('Reposicionado no último checkpoint');
  }
  flash(msg: string) { this.hud.msg = msg; this.msgTimer = 3; }

  halted = false;
  halt() { this.halted = true; cancelAnimationFrame(this.raf); }
  loop = (now: number) => {
    if (this.disposed || this.halted) return;
    this.raf = requestAnimationFrame(this.loop);
    let dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 1) {
      const fps = this.fpsN / this.fpsAcc; this.hud.fps = fps; this.fpsAcc = 0; this.fpsN = 0;
      if (!this.paused && this.cdT > 2.2) {
        if (fps < 22 && this.pr > 0.78) { this.pr = Math.max(0.78, this.pr - 0.06); this.resize(); }
        else if (fps > 38 && this.pr < Math.min(window.devicePixelRatio || 1, this.q.pr) - 0.01) { this.pr = Math.min(this.pr + 0.06, this.q.pr); this.resize(); }
        this.hud.res = this.pr;
      }
    }
    this.hud.paused = this.paused;
    if (!this.paused) this.update(dt);
    this.render(dt);
  };

  private readInput(dt: number) {
    const k = this.keys; const up = k.ArrowUp || k.KeyW, dn = k.ArrowDown || k.KeyS, l = k.ArrowLeft || k.KeyA, r = k.ArrowRight || k.KeyD;
    let gp: Gamepad | null = null; try { gp = navigator.getGamepads?.()[0] ?? null; } catch { /* */ }
    let thr = up ? 1 : 0, brk = dn ? 1 : 0, st = (r ? 1 : 0) - (l ? 1 : 0), hand = k.Space ? 1 : 0;
    if (gp) { thr = Math.max(thr, gp.buttons[7]?.value ?? 0); brk = Math.max(brk, gp.buttons[6]?.value ?? 0); const ax = gp.axes[0] ?? 0; if (Math.abs(ax) > 0.08) st = ax; hand = Math.max(hand, gp.buttons[0]?.pressed ? 1 : 0); }
    const rate = st === 0 ? 7 : 4.2 - Math.min(2.2, this.car.speed * 0.045);
    this.steerIn += (st - this.steerIn) * (1 - Math.exp(-rate * dt));
    this.inp.throttle += (thr - this.inp.throttle) * (1 - Math.exp(-10 * dt)); this.inp.brake = brk; this.inp.steer = this.steerIn; this.inp.hand = hand;
    if (this.state !== 'racing') { this.inp.throttle = 0; this.inp.brake = this.state === 'finished' ? 0.6 : 1; this.inp.hand = 0; }
    if (this.state === 'countdown' ) this.inp.hand = 1;
  }

  update(dt: number) {
    G.uTime.value += dt; this.grade.uniforms.uTime.value = G.uTime.value % 100;
    const car = this.car, S = this.road.samples;
    this.readInput(dt);
    // estado de corrida
    if (this.state === 'countdown') {
      this.cdT += dt; const n = Math.floor(this.cdT / 0.9);
      this.props.setStartLights(Math.min(5, n + 1) , false); this.hud.countdown = Math.max(0, 3 - Math.floor(this.cdT / 0.9));
      if (this.cdT > 3.4) { this.state = 'racing'; this.raceT = 0; this.props.setStartLights(5, true); this.flash('VAI!'); this.hud.state = 'racing'; }
      car.vel.set(0, 0, 0);
    } else if (this.state === 'racing') this.raceT += dt;
    else if (this.state === 'finished') this.finishT += dt;
    // física em passos fixos
    this.acc += dt; const h = 1 / 120; let n = 0;
    const pf = car.fSpeed;
    while (this.acc >= h && n < 6) { car.step(h, this.inp); this.acc -= h; n++; }
    if (n === 6) this.acc = 0;
    this.accelF += ((car.fSpeed - pf) / Math.max(dt, 1e-3) - this.accelF) * 0.1;
    if (car.impact > 1.2 && this.shake < car.impact) { this.shake = car.impact; this.audio.thump(car.impact); }
    // progresso
    let best = this.progI, bd = 1e12;
    for (let i = Math.max(0, this.progI - 30); i < Math.min(S.length, this.progI + 60); i++) { const d = (S[i].x - car.pos.x) ** 2 + (S[i].z - car.pos.z) ** 2; if (d < bd) { bd = d; best = i; } }
    this.progI = best; const roadDist = Math.sqrt(bd);
    if (this.state === 'racing') {
      const cps = this.props.checkpoints;
      if (this.cpIdx < cps.length) { const cp = cps[this.cpIdx]; if (this.progI >= cp.i - 1 && roadDist < 25) { this.splits.push(this.raceT); this.cpIdx++; this.lastCpI = cp.i; this.flash(`Checkpoint ${this.cpIdx}/${cps.length} · ${this.fmt(this.raceT)}`); } }
      if (this.progI >= this.props.finishI - 1 && this.cpIdx >= cps.length) {
        this.state = 'finished'; this.hud.state = 'finished'; const t = this.raceT; const prev = this.hud.best;
        const nb = prev === null || t < prev; if (nb) { localStorage.setItem('rally_best_' + this.def.id, String(t)); this.hud.best = t; } this.hud.newBest = nb; this.finishT = 0; this.onFinish?.(t, nb);
      }
    }
    // reposicionamento automático
    const gy = this.terrain.ground(car.pos.x, car.pos.z, this.tmp).y;
    this.offRoadT = roadDist > 70 ? this.offRoadT + dt : 0;
    if (this.state !== 'countdown' && (car.pos.y < gy - 6 || this.offRoadT > 7 || car.flipTimer > 2.6 || Math.abs(car.pos.x) > 636 || Math.abs(car.pos.z) > 636 || (this.terrain.seaLevel !== null && gy < this.terrain.seaLevel - 0.5 && car.pos.y < this.terrain.seaLevel + 0.4))) this.reset();
    // HUD
    const hd = this.hud; hd.speed = car.speed * 3.6; hd.gear = car.gear; hd.rpm = car.rpm; hd.time = this.state === 'countdown' ? 0 : this.raceT; hd.cp = this.cpIdx; hd.cpTotal = this.props.checkpoints.length; hd.splits = this.splits;
    hd.progress = this.progI / (S.length - 1); hd.surface = SURF_INFO[car.surface]?.name ?? ''; hd.mapX = (car.pos.x - this.mapMin[0]) * this.mapScale; hd.mapY = (car.pos.z - this.mapMin[1]) * this.mapScale;
    hd.heading = car.yaw; hd.slip = Math.abs(car.slipAngle);
    const sp = S[this.progI]; hd.wrongWay = this.state === 'racing' && car.speed > 4 && (car.vel.x * sp.tx + car.vel.z * sp.tz) < -car.speed * 0.6;
    hd.corner = null; for (const c of this.props.corners) { if (c.i1 > this.progI && c.i0 - this.progI < 75) { hd.corner = { dir: c.dir, sev: c.sev, dist: Math.max(0, (c.i0 - this.progI) * 2) }; break; } }
    if (this.msgTimer > 0) { this.msgTimer -= dt; hd.msg = this.msgTimer > 0 ? hd.msg : ''; }
    hd.cam = this.camMode; hd.state = this.state;
    this.effects(dt);
    this.props.update(dt, car.pos.x, car.pos.z, car.vel.x, car.vel.z, car.speed);
    this.audio.update(car.rpm, this.inp.throttle, car.speed, Math.abs(car.lSpeed) * 0.2 + car.wheelSpin * 0.6, this.paused);
    this.shake *= Math.exp(-5 * dt);
  }

  private effects(dt: number) {
    const car = this.car, def = this.def;
    this.updateCarVisual(dt);
    this.deformer?.updateCenter(car.pos.x, car.pos.z);
    const bio = def.biome;
    const SOFT_DEFORM: Record<number, number> = {
      [SURF.MUD]: 1.0, [SURF.SNOW]: 0.96, [SURF.SAND]: 0.9, [SURF.DIRT]: 0.72, [SURF.GRASS]: 0.58, [SURF.GRAVEL]: 0.35,
      [SURF.ASPHALT]: 0, [SURF.CONCRETE]: 0, [SURF.WOOD]: 0, [SURF.ROCK]: 0, [SURF.ICE]: 0.08,
    };
    const colFor = (_kind: string, layerGuess: string): [number, number, number] => DUST_COL[layerGuess] ?? [0.6, 0.5, 0.4];
    car.wheels.forEach((w, i) => {
      const trail = this.trails[i]; const info = SURF_INFO[w.surf] ?? SURF_INFO[1];
      const rear = i >= 2; const slip = Math.abs(car.lSpeed) * (rear ? 0.9 : 0.5) + car.wheelSpin * (rear ? 9 : 2) * (car.speed < 20 ? 1 : 0.5) + (this.inp.brake > 0.5 && car.fSpeed > 8 ? 4 : 0);
      if (!w.grounded || this.state === 'countdown') { trail.breakStrip(); return; }
      const softK = SOFT_DEFORM[w.surf] ?? 0.5;
      if (softK > 0 && this.deformer) {
        const slipBoost = Math.min(0.45, slip * 0.04 + car.wheelSpin * 0.25);
        const depth = Math.min(1, softK * (0.58 + slipBoost + Math.min(0.25, w.compress * 0.2)));
        const berm = Math.min(1, softK * (0.52 + slipBoost * 1.1));
        const wet = Math.min(1, softK * (0.45 + 0.55 * Math.max(def.road.wet, def.ground.wet) + slipBoost));
        this.deformer.stampWheel(w.pos.x, w.pos.z, depth, berm, wet);
      }
      // marcas
      const kind = info.fx;
      let rgba: number[] | null = null, wd = 0.34;
      if (kind === 'mud') rgba = [0.05, 0.035, 0.02, 0.85]; else if (kind === 'dust') rgba = [0.2, 0.15, 0.1, 0.32]; else if (kind === 'gravel') rgba = [0.22, 0.2, 0.18, 0.28];
      else if (kind === 'sand') rgba = [0.5, 0.3, 0.14, 0.5]; else if (kind === 'snow') rgba = [0.5, 0.58, 0.7, 0.62]; else if (kind === 'ice') rgba = [0.4, 0.5, 0.6, 0.15];
      else if (kind === 'leaf') rgba = [0.07, 0.07, 0.04, 0.45]; else if (kind === 'spray') rgba = slip > 6 ? [0.02, 0.02, 0.02, Math.min(0.55, slip * 0.04)] : null;
      if (kind === 'mud' && w.surf === SURF.MUD && def.road.wet > 0.6) wd = 0.42;
      if (rgba && (car.speed > 0.8)) trail.add(w.pos, w.y, rgba, wd); else trail.breakStrip();
      // partículas
      let rate = car.speed * 0.5 + slip * 4 + car.wheelSpin * 22; if (!rear) rate *= 0.35;
      rate *= Math.min(1, car.speed / 4 + car.wheelSpin);
      const n = rate * dt * 1.0; let cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      const lay = def.road.layers[0]; const dust = colFor(kind, w.surf === SURF.MUD || bio === 'mudForest' ? 'mud' : lay);
      const vx = -car.vel.x * 0.18, vz = -car.vel.z * 0.18;
      if (kind === 'none') cnt = 0;
      for (let k = 0; k < cnt; k++) {
        const sl = w.pos; const y = w.y + 0.1;
        switch (kind) {
          case 'mud': this.fx.emit('mud', sl.x, y, sl.z, vx * 1.4 + (Math.random() - 0.5) * 3, 2, vz * 1.4 + (Math.random() - 0.5) * 3, [0.16, 0.1, 0.06]); if (Math.random() < 0.18) this.fx.emit('dust', sl.x, y, sl.z, vx, 0.5, vz, [0.28, 0.2, 0.13], 0.5); if (def.road.wet > 0.5 && Math.random() < 0.15) this.fx.emit('water', sl.x, y, sl.z, vx * 2, 3, vz * 2, [0.45, 0.38, 0.28]); break;
          case 'dust': this.fx.emit('dust', sl.x, y, sl.z, vx, 0.6, vz, dust); if (Math.random() < 0.2) this.fx.emit('gravel', sl.x, y, sl.z, vx * 2, 1.5, vz * 2, [0.5, 0.45, 0.4]); break;
          case 'gravel': this.fx.emit('dust', sl.x, y, sl.z, vx, 0.4, vz, [0.62, 0.58, 0.52], 0.8); if (Math.random() < 0.7) this.fx.emit('gravel', sl.x, y, sl.z, vx * 2.4 + (Math.random() - 0.5) * 3, 1.8, vz * 2.4 + (Math.random() - 0.5) * 3, [0.5, 0.47, 0.42]); break;
          case 'sand': this.fx.emit('sand', sl.x, y, sl.z, vx * 1.2, 0.8, vz * 1.2, dust, 1); if (Math.random() < 0.5) this.fx.emit('sand', sl.x, y + 0.1, sl.z, vx * 2.2, 2.6, vz * 2.2, [0.95, 0.68, 0.42], 0.7); break;
          case 'snow': this.fx.emit('snow', sl.x, y, sl.z, vx * 1.3, 0.8, vz * 1.3, [1, 1, 1], 1); if (Math.random() < 0.4) this.fx.emit('snow', sl.x, y + 0.2, sl.z, vx * 2.4, 2.6, vz * 2.4, [0.96, 0.98, 1], 0.8); break;
          case 'ice': if (Math.random() < 0.4) this.fx.emit('snow', sl.x, y, sl.z, vx, 0.5, vz, [0.9, 0.96, 1], 0.4); break;
          case 'spray': if (def.road.wet > 0.5) { this.fx.emit('spray', sl.x, y, sl.z, vx * 1.2, 0.8, vz * 1.2, [0.78, 0.82, 0.86], Math.min(1.4, car.speed * 0.04)); if (Math.random() < 0.3) this.fx.emit('water', sl.x, y, sl.z, vx * 2, 2.5, vz * 2, [0.85, 0.9, 0.95]); } else this.fx.emit('dust', sl.x, y, sl.z, vx, 0.5, vz, [0.7, 0.7, 0.68], 0.35); break;
          case 'leaf': if (bio === 'autumn' || bio === 'mudForest') { const c = [[0.8, 0.5, 0.1], [0.75, 0.22, 0.08], [0.85, 0.7, 0.15], [0.5, 0.3, 0.1]][Math.floor(Math.random() * 4)] as [number, number, number]; this.fx.emit('leaf', sl.x, y, sl.z, vx * 1.5, 2, vz * 1.5, c); } this.fx.emit('dust', sl.x, y, sl.z, vx, 0.5, vz, [0.4, 0.34, 0.24], 0.4); break;
        }
      }
      // folhas na estrada de outono
      if (bio === 'autumn' && car.speed > 5 && Math.random() < dt * 3 * (rear ? 1 : 0.3) && w.surf !== SURF.WOOD) { const c = [[0.8, 0.5, 0.1], [0.75, 0.22, 0.08], [0.85, 0.7, 0.15], [0.5, 0.3, 0.1]][Math.floor(Math.random() * 4)] as [number, number, number]; this.fx.emit('leaf', w.pos.x, w.y + 0.1, w.pos.z, vx * 1.4, 3, vz * 1.4, c); }
    });
    // poeira de pouso
    if (car.grounded && car.impact > 1.5) { for (let k = 0; k < 14; k++) { const w = car.wheels[k % 4]; this.fx.emit(this.def.biome === 'desert' ? 'sand' : this.def.biome === 'snow' ? 'snow' : 'dust', w.pos.x, w.y + 0.1, w.pos.z, (Math.random() - 0.5) * 6, 1.5, (Math.random() - 0.5) * 6, DUST_COL[def.road.layers[0]] ?? [0.6, 0.5, 0.4], 1.2); } }
    // névoa de cachoeiras
    for (const b of this.waterBases) { if (b.distanceToSquared(car.pos) < 160 * 160 && Math.random() < dt * 14) this.fx.emit('spray', b.x + (Math.random() - 0.5) * 3, b.y + 0.3, b.z + (Math.random() - 0.5) * 3, 0, 1.2, 0, [0.9, 0.95, 1], 1.4); }
    this.fx.update(dt, G.uWindDir.value, this.def.env.wind * 2, this.canvas.height, this.camera.fov);
    this.ambient.update(this.camera.position, this.canvas.height, this.camera.fov);
  }

  private updateCarVisual(dt: number) {
    const car = this.car, m = this.model;
    const up = car.up; const fwd = V3(Math.sin(car.yaw), 0, Math.cos(car.yaw)); fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const lft = V3().crossVectors(up, fwd).normalize();
    this._dm.makeBasis(lft, up, fwd); this._q.setFromRotationMatrix(this._dm);
    m.group.quaternion.copy(this._q); m.group.position.copy(car.pos).addScaledVector(up, -(REST - WR)); m.group.updateMatrixWorld(true);
    car.wheels.forEach((w, i) => {
      const t = V3(w.pos.x, w.y + WR, w.pos.z); const l = m.group.worldToLocal(t); const wh = m.wheels[i];
      const target = w.grounded ? clamp(l.y, -0.3, 0.3) : 0.28;
      wh.pivot.position.y += (target - wh.pivot.position.y) * (1 - Math.exp(-(w.grounded ? 30 : 6) * dt));
      if (i < 2) wh.steer.rotation.y = car.steer * 1.0;
      const spin = car.fSpeed / WR + (i >= 2 ? car.wheelSpin * 25 * Math.sign(this.inp.throttle) : 0);
      wh.spin.rotation.x += (this.state === 'countdown' ? 0 : spin) * dt;
    });
    m.links.forEach((l) => { const b = l.b(); const d = V3().subVectors(b, l.a); const len = Math.max(d.length(), 0.001); l.m.position.copy(l.a).addScaledVector(d, 0.5); l.m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.divideScalar(len)); l.m.scale.set(1, len, 1); });
    m.body.rotation.x = clamp(-this.accelF * 0.004, -0.05, 0.05) * 1; m.body.rotation.z = clamp(car.yawRate * car.speed * 0.0016, -0.07, 0.07);
    m.brake.emissiveIntensity = 0.6 + this.inp.brake * 4;
    this.dirt = clamp(this.dirt + (car.speed > 3 ? dt * 0.004 * (car.surface === SURF.MUD ? 6 : car.surface === SURF.SAND || car.surface === SURF.SNOW ? 1 : car.surface === SURF.DIRT || car.surface === SURF.GRAVEL ? 2.5 : 0.2) : 0), 0, 1);
    const dc = { mudForest: 0x3a2a1a, jungle: 0x5a3020, pine: 0x4a4038, autumn: 0x4a3a28, desert: 0x9a6a3a, snow: 0xb0b8c0, coast: 0x6a4a30, urban: 0x303436 }[this.def.biome];
    m.bodyMat.color.setHex(0x0c0c0f).lerp(new THREE.Color(dc), this.dirt * 0.65);
  }

  private fmt(t: number) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }

  private render(dt: number) {
    const car = this.car, cam = this.camera, up = car.up;
    const fwd = V3(Math.sin(car.yaw), 0, Math.cos(car.yaw));
    const spd = car.speed;
    const vdir = spd > 4 ? V3(car.vel.x, 0, car.vel.z).normalize() : fwd;
    const targetYaw = Math.atan2(lerp(fwd.x, vdir.x, 0.35), lerp(fwd.z, vdir.z, 0.35));
    if (!this.camInit) { this.camYaw = targetYaw; this.camInit = true; }
    let dy = targetYaw - this.camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * (1 - Math.exp(-5 * dt));
    const cf = V3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    let desired = V3(), look = V3(), fov = 60 + Math.min(1, spd / 60) * 20;
    const mode = this.camMode, c = this.cam;
    const t = this.cdT;
    const intro = this.state === 'countdown' ? clamp(1 - t / 3.3, 0, 1) : 0;
    // ── câmera dinâmica: pouso/impacto (mola amortecida), rolagem em curvas, olhar antecipado, pitch por aceleração ──
    const gain = [0.55, 0.45, 1, 0.12][mode] ?? 0.5;
    c.t += dt;
    if (!c.was && car.grounded) c.kickV -= Math.min(5, 1.2 + car.impact * 1.1);   // aterrissagem: afunda e volta
    if (c.was && !car.grounded) c.kickV += 0.8;                                    // decolagem: leve elevação
    c.was = car.grounded;
    c.kickV += (-95 * c.kick - 11 * c.kickV) * dt; c.kick = clamp(c.kick + c.kickV * dt, -0.32, 0.18);
    const lat = car.yawRate * spd, ek = (r: number) => 1 - Math.exp(-r * dt);
    c.roll += (clamp(-lat * 0.0021, -0.05, 0.05) - c.roll) * ek(5);
    c.lead += (clamp(car.yawRate * 1.6, -2.6, 2.6) - c.lead) * ek(3);
    c.pitch += (clamp(this.accelF * 0.0012, -0.025, 0.025) - c.pitch) * ek(4);
    const lftV = V3().crossVectors(up, fwd).normalize();
    if (mode === 0 || mode === 1) {
      const dist = (mode === 0 ? 7.4 : 11.2) + spd * 0.03, hgt = (mode === 0 ? 2.85 : 4.2) + spd * 0.005;
      const a = intro * intro * 2.4; const cx = Math.cos(a), sx = Math.sin(a);
      const bx = -cf.x * dist, bz = -cf.z * dist;
      desired.set(car.pos.x + bx * cx - bz * sx, car.pos.y + hgt + intro * 3, car.pos.z + bx * sx + bz * cx);
      look.copy(car.pos).addScaledVector(cf, 9 + spd * 0.12).addScaledVector(lftV, c.lead * (1 - intro)); look.y += 1.55;
    } else if (mode === 2) {
      // bodycam: preso ao chassi, segue a atitude do carro (pitch/roll parciais) com horizonte levemente estabilizado
      const fb = V3().copy(fwd).addScaledVector(up, -fwd.dot(up)).normalize().lerp(fwd, 0.35).normalize();
      desired.copy(car.pos).addScaledVector(up, 0.8).addScaledVector(fwd, 0.5);
      look.copy(desired).addScaledVector(fb, 30).addScaledVector(lftV, c.lead * 1.6); fov += 8;
    } else {
      desired.set(car.pos.x - cf.x * 14, car.pos.y + 15, car.pos.z - cf.z * 14); look.copy(car.pos).addScaledVector(cf, 4); fov = 52 + Math.min(1, spd / 60) * 12;
    }
    const k = this.camInit && mode !== 2 ? 1 - Math.exp(-(mode === 3 ? 4 : 10) * dt) : 1;
    if (this.camPos.lengthSq() === 0 || !isFinite(this.camPos.x)) this.camPos.copy(desired);
    this.camPos.lerp(desired, mode === 2 ? 1 : k);
    // evita atravessar o terreno
    const gy = this.terrain.ground(this.camPos.x, this.camPos.z, this.tmp).y; if (this.camPos.y < gy + 0.8) this.camPos.y = gy + 0.8;
    cam.position.copy(this.camPos);
    // vibração suave (ruído de baixa/média frequência, nunca ruído branco) proporcional à velocidade e à superfície
    const sn = (x: number, s: number) => Math.sin(x + s) * 0.5 + Math.sin(x * 2.17 + s * 1.7) * 0.3 + Math.sin(x * 4.03 + s * 2.3) * 0.2;
    const ROUGH = [0.9, 0.9, 1.25, 0.6, 0.5, 0.2, 0.3, 1.0, 0.8, 1.3, 0.3];
    const rough = (ROUGH[car.surface] ?? 1) * (car.onRoad ? 1 : 1.7) * (car.grounded ? 1 : 0.15);
    const va = (0.004 + spd * 0.00035) * rough * gain, vt = c.t, ik = this.shake * 0.05 * gain;
    cam.position.y += c.kick * gain * (mode === 2 ? 1 : 0.7) + va * sn(vt * 41, 1.3) + ik * sn(vt * 63, 2.1);
    cam.position.x += va * 0.6 * sn(vt * 33, 7.1) + ik * sn(vt * 57, 5.2); cam.position.z += va * 0.4 * sn(vt * 27, 3.3);
    cam.up.set(0, 1, 0); if (mode === 2) cam.up.copy(up).lerp(V3(0, 1, 0), 0.7).normalize();
    cam.lookAt(look);
    cam.rotateZ(c.roll * [0.7, 0.55, 1, 0][mode] + va * 0.12 * sn(vt * 37, 5));
    cam.rotateX((c.pitch + c.kick * 0.1) * gain + va * 0.05 * sn(vt * 45, 9));
    cam.fov += (fov - cam.fov) * (1 - Math.exp(-4 * dt)); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    this._proj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._proj);
    this.model.group.visible = mode !== 2;
    // céu, sombras, folhagem e água
    this.sky.update(cam, car.pos, this.q.shadow);
    this.veg.update(cam.position, this._frustum); this.water.update(cam.position);
    if ((this.cam.t * 4 | 0) !== ((this.cam.t - dt) * 4 | 0)) { const o = this.veg.stats(); this.hud.occ = `${o.hidden}/${o.shown + o.hidden}`; }
    // uniformes pós-processamento
    const sd = this.sky.sunDir; const sp = V3().copy(cam.position).addScaledVector(sd, 1000).project(cam);
    const camF = V3(); cam.getWorldDirection(camF); const vis = sp.z < 1 ? clamp(camF.dot(sd) * 2.2, 0, 1) : 0;
    this.grade.uniforms.uSun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5); this.grade.uniforms.uShafts.value = this.def.env.shafts * vis;
    this.grade.uniforms.uSpeed.value = clamp(spd / 55, 0, 1) * (mode === 2 ? 1.4 : 1);
    this.composer.render(dt);
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.keyDown); window.removeEventListener('keyup', this.keyUp); window.removeEventListener('resize', this.resize);
    this.audio.dispose();
    this.scene.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m: THREE.Material) => m.dispose()); } });
    this.sky?.dispose(); this.deformer?.dispose();
    disposePBR(); this.composer?.dispose(); this.renderer?.dispose(); this.renderer?.forceContextLoss();
  }
}
function V3(x = 0, y = 0, z = 0) { return new THREE.Vector3(x, y, z); }
