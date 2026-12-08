import * as THREE from 'three';
import { Noise, mulberry32, clamp, lerp } from './noise';

// ════════════════ Biblioteca PBR procedural (albedo+rugosidade / normal+altura) ════════════════
// Substitui bancos escaneados (Poly Haven / Megascans) por materiais gerados sem emendas, com
// mapas de albedo, normal, rugosidade, AO e altura derivados do mesmo campo de altura.
type Op = { t: 'fbm' | 'ridged' | 'worley' | 'ripple' | 'brick' | 'grid'; fx: number; fy?: number; a: number; o?: number; p?: number; m?: 'f1' | 'edge'; ax?: 'u' | 'v'; w?: number };
interface Recipe {
  size: number; ops: Op[]; ramp: number[][]; pal?: number[][]; tint?: number; tintF?: number; cellTint?: number;
  rough: [number, number]; ns: number; ao?: number; rm: number;
}
export interface PBR { albedo: THREE.DataTexture; normal: THREE.DataTexture; rough: number }

const R: Record<string, Recipe> = {
  mud: { size: 512, ops: [{ t: 'fbm', fx: 4, a: 1, o: 5 }, { t: 'worley', fx: 14, a: 0.35, m: 'f1', p: 1.4 }, { t: 'fbm', fx: 48, a: 0.25, o: 3 }], ramp: [[0, 30, 21, 15], [0.5, 60, 43, 30], [1, 104, 77, 55]], tint: 0.25, rough: [0.2, 0.5], ns: 2.2, ao: 0.6, rm: 0.35 },
  mudRed: { size: 512, ops: [{ t: 'fbm', fx: 4, a: 1, o: 5 }, { t: 'worley', fx: 12, a: 0.3, m: 'f1', p: 1.4 }, { t: 'fbm', fx: 48, a: 0.2, o: 3 }], ramp: [[0, 70, 30, 20], [0.5, 122, 56, 36], [1, 172, 92, 60]], tint: 0.2, rough: [0.25, 0.55], ns: 2.2, ao: 0.6, rm: 0.4 },
  dirt: { size: 512, ops: [{ t: 'fbm', fx: 6, a: 1, o: 5 }, { t: 'worley', fx: 20, a: 0.3, m: 'f1', p: 1.3 }, { t: 'fbm', fx: 64, a: 0.2, o: 3 }], ramp: [[0, 96, 74, 52], [0.5, 142, 112, 80], [1, 188, 156, 118]], tint: 0.2, rough: [0.8, 0.95], ns: 2.5, ao: 0.6, rm: 0.9 },
  dirtRed: { size: 512, ops: [{ t: 'fbm', fx: 6, a: 1, o: 5 }, { t: 'worley', fx: 18, a: 0.3, m: 'f1', p: 1.3 }, { t: 'fbm', fx: 64, a: 0.2, o: 3 }], ramp: [[0, 100, 50, 32], [0.5, 152, 82, 52], [1, 198, 118, 80]], tint: 0.2, rough: [0.8, 0.95], ns: 2.5, ao: 0.6, rm: 0.9 },
  dirtPacked: { size: 512, ops: [{ t: 'fbm', fx: 3, a: 1, o: 5 }, { t: 'fbm', fx: 40, a: 0.3, o: 3 }, { t: 'worley', fx: 30, a: 0.15, m: 'f1', p: 1.6 }], ramp: [[0, 128, 104, 76], [0.5, 160, 132, 98], [1, 192, 162, 124]], tint: 0.14, rough: [0.72, 0.9], ns: 1.6, rm: 0.85 },
  sandFine: { size: 512, ops: [{ t: 'ripple', fx: 2, fy: 14, a: 0.6, w: 0.07, p: 1.6, ax: 'v' }, { t: 'fbm', fx: 6, a: 0.3, o: 4 }, { t: 'fbm', fx: 120, a: 0.12, o: 2 }], ramp: [[0, 196, 126, 62], [0.5, 224, 152, 84], [1, 242, 182, 114]], tint: 0.06, rough: [0.85, 0.95], ns: 1.8, rm: 0.9 },
  sandPacked: { size: 512, ops: [{ t: 'ripple', fx: 2, fy: 8, a: 0.25, w: 0.12, p: 1.2, ax: 'v' }, { t: 'fbm', fx: 5, a: 0.6, o: 4 }, { t: 'fbm', fx: 80, a: 0.15, o: 2 }], ramp: [[0, 176, 112, 60], [0.5, 206, 138, 78], [1, 228, 166, 104]], tint: 0.08, rough: [0.78, 0.92], ns: 1.1, rm: 0.85 },
  sandCoarse: { size: 512, ops: [{ t: 'fbm', fx: 90, a: 0.5, o: 2 }, { t: 'worley', fx: 60, a: 0.3, m: 'f1', p: 1.6 }, { t: 'ripple', fx: 2, fy: 20, a: 0.3, w: 0.1, p: 1.3, ax: 'v' }, { t: 'fbm', fx: 6, a: 0.3, o: 3 }], ramp: [[0, 158, 96, 50], [0.5, 198, 128, 72], [1, 230, 162, 100]], tint: 0.1, rough: [0.88, 0.97], ns: 3, rm: 0.92 },
  sandBeach: { size: 512, ops: [{ t: 'ripple', fx: 2, fy: 10, a: 0.3, w: 0.12, p: 1.3, ax: 'v' }, { t: 'fbm', fx: 5, a: 0.6, o: 4 }, { t: 'fbm', fx: 100, a: 0.15, o: 2 }], ramp: [[0, 196, 176, 138], [0.5, 224, 208, 172], [1, 242, 230, 200]], tint: 0.05, rough: [0.8, 0.92], ns: 1.2, rm: 0.85 },
  gravel: { size: 512, ops: [{ t: 'worley', fx: 12, a: 1, m: 'f1', p: 1.8 }, { t: 'worley', fx: 30, a: 0.4, m: 'f1', p: 2.2 }, { t: 'fbm', fx: 40, a: 0.2, o: 2 }], ramp: [[0, 64, 58, 52], [0.5, 128, 118, 104], [1, 192, 180, 160]], cellTint: 0.5, rough: [0.7, 0.92], ns: 4, ao: 0.8, rm: 0.85 },
  rock: { size: 512, ops: [{ t: 'ridged', fx: 4, a: 1, o: 5 }, { t: 'fbm', fx: 14, a: 0.3, o: 4 }, { t: 'worley', fx: 6, a: 0.3, m: 'edge', p: 3 }], ramp: [[0, 58, 54, 50], [0.5, 110, 104, 96], [1, 166, 158, 146]], tint: 0.2, rough: [0.8, 0.95], ns: 3.5, ao: 0.8, rm: 0.9 },
  rockStrata: { size: 512, ops: [{ t: 'ripple', fx: 1, fy: 18, a: 0.8, w: 0.06, p: 1.4, ax: 'v' }, { t: 'fbm', fx: 14, fy: 6, a: 0.35, o: 4 }, { t: 'ridged', fx: 6, a: 0.3, o: 4 }], ramp: [[0, 98, 56, 38], [0.4, 152, 92, 62], [0.7, 192, 130, 90], [1, 216, 162, 118]], tint: 0.12, rough: [0.85, 0.95], ns: 3, ao: 0.7, rm: 0.9 },
  forestFloor: { size: 512, ops: [{ t: 'fbm', fx: 8, a: 1, o: 5 }, { t: 'worley', fx: 22, a: 0.4, m: 'f1', p: 1.6 }, { t: 'fbm', fx: 60, a: 0.2, o: 2 }], ramp: [[0, 28, 24, 14], [0.4, 56, 46, 26], [0.7, 82, 68, 36], [1, 110, 94, 52]], tint: 0.3, rough: [0.8, 0.95], ns: 2.5, ao: 0.7, rm: 0.9 },
  needles: { size: 512, ops: [{ t: 'fbm', fx: 60, fy: 20, a: 1, o: 3 }, { t: 'fbm', fx: 8, a: 0.4, o: 4 }], ramp: [[0, 70, 44, 28], [0.5, 120, 78, 46], [1, 166, 112, 68]], tint: 0.15, rough: [0.8, 0.95], ns: 2, ao: 0.5, rm: 0.9 },
  leavesAutumn: { size: 512, ops: [{ t: 'worley', fx: 26, a: 1, m: 'f1', p: 1.2 }, { t: 'fbm', fx: 10, a: 0.3, o: 3 }], ramp: [[0, 60, 40, 24], [1, 200, 140, 60]], pal: [[196, 148, 38], [206, 98, 28], [170, 48, 28], [120, 72, 36], [222, 176, 60], [96, 60, 34]], rough: [0.75, 0.9], ns: 3, ao: 0.7, rm: 0.85 },
  grass: { size: 512, ops: [{ t: 'fbm', fx: 10, a: 1, o: 5 }, { t: 'fbm', fx: 60, fy: 30, a: 0.4, o: 3 }], ramp: [[0, 32, 54, 18], [0.5, 62, 94, 30], [1, 112, 140, 54]], tint: 0.25, rough: [0.8, 0.95], ns: 1.5, ao: 0.5, rm: 0.88 },
  grassDry: { size: 512, ops: [{ t: 'fbm', fx: 10, a: 1, o: 5 }, { t: 'fbm', fx: 60, fy: 30, a: 0.4, o: 3 }], ramp: [[0, 100, 90, 48], [0.5, 150, 136, 80], [1, 198, 182, 114]], tint: 0.25, rough: [0.8, 0.95], ns: 1.5, ao: 0.5, rm: 0.88 },
  snowFluffy: { size: 512, ops: [{ t: 'fbm', fx: 7, a: 1, o: 5 }, { t: 'fbm', fx: 40, a: 0.15, o: 3 }], ramp: [[0, 208, 220, 240], [0.5, 236, 243, 252], [1, 255, 255, 255]], tint: 0.03, rough: [0.85, 0.95], ns: 0.9, ao: 0.3, rm: 0.9 },
  snowPacked: { size: 512, ops: [{ t: 'fbm', fx: 10, a: 1, o: 5 }, { t: 'fbm', fx: 40, fy: 6, a: 0.3, o: 3 }], ramp: [[0, 170, 188, 212], [0.5, 206, 219, 236], [1, 238, 244, 252]], tint: 0.04, rough: [0.45, 0.75], ns: 1.2, ao: 0.3, rm: 0.65 },
  ice: { size: 1024, ops: [{ t: 'fbm', fx: 4, a: 0.7, o: 5 }, { t: 'worley', fx: 6, a: 0.7, m: 'edge', p: 5 }, { t: 'worley', fx: 18, a: 0.35, m: 'edge', p: 4 }, { t: 'fbm', fx: 48, a: 0.18, o: 3 }], ramp: [[0, 92, 148, 188], [0.35, 138, 188, 220], [0.75, 194, 224, 244], [1, 232, 245, 255]], tint: 0.12, rough: [0.04, 0.24], ns: 1.4, ao: 0.35, rm: 0.1 },
  snowWet: { size: 512, ops: [{ t: 'fbm', fx: 8, a: 1, o: 5 }, { t: 'fbm', fx: 50, a: 0.3, o: 3 }], ramp: [[0, 146, 158, 172], [0.5, 184, 195, 208], [1, 216, 224, 234]], tint: 0.08, rough: [0.28, 0.5], ns: 1.3, rm: 0.4 },
  snowOld: { size: 512, ops: [{ t: 'fbm', fx: 6, a: 1, o: 5 }, { t: 'worley', fx: 50, a: 0.2, m: 'f1', p: 2 }, { t: 'fbm', fx: 30, a: 0.3, o: 3 }], ramp: [[0, 104, 102, 100], [0.5, 166, 166, 168], [1, 214, 214, 218]], tint: 0.12, rough: [0.6, 0.85], ns: 1.6, ao: 0.4, rm: 0.75 },
  asphalt: { size: 512, ops: [{ t: 'fbm', fx: 40, a: 0.5, o: 3 }, { t: 'worley', fx: 70, a: 0.35, m: 'f1', p: 2 }, { t: 'worley', fx: 4, a: 0.25, m: 'edge', p: 6 }, { t: 'fbm', fx: 6, a: 0.3, o: 4 }], ramp: [[0, 26, 26, 28], [0.5, 52, 52, 54], [1, 90, 90, 92]], tint: 0.16, rough: [0.5, 0.88], ns: 2.5, ao: 0.5, rm: 0.7 },
  concrete: { size: 512, ops: [{ t: 'fbm', fx: 6, a: 0.5, o: 5 }, { t: 'fbm', fx: 60, a: 0.2, o: 2 }, { t: 'grid', fx: 2, fy: 2, a: 0.3 }, { t: 'fbm', fx: 20, a: 0.2, o: 3 }], ramp: [[0, 100, 100, 96], [0.5, 142, 141, 135], [1, 182, 180, 172]], tint: 0.22, rough: [0.72, 0.92], ns: 1.6, ao: 0.5, rm: 0.8 },
  barkOak: { size: 256, ops: [{ t: 'ridged', fx: 10, fy: 2, a: 1, o: 4 }, { t: 'fbm', fx: 20, fy: 4, a: 0.3, o: 3 }], ramp: [[0, 22, 18, 14], [0.5, 58, 48, 38], [1, 106, 92, 76]], tint: 0.15, rough: [0.85, 0.97], ns: 5, ao: 0.9, rm: 0.92 },
  barkPine: { size: 256, ops: [{ t: 'ridged', fx: 6, fy: 3, a: 1, o: 4 }, { t: 'fbm', fx: 12, fy: 4, a: 0.3, o: 3 }, { t: 'worley', fx: 6, fy: 12, a: 0.3, m: 'edge', p: 3 }], ramp: [[0, 50, 28, 20], [0.5, 100, 60, 40], [1, 152, 98, 66]], tint: 0.15, rough: [0.85, 0.97], ns: 4.5, ao: 0.9, rm: 0.92 },
  barkPalm: { size: 256, ops: [{ t: 'ripple', fx: 1, fy: 14, a: 1, w: 0.03, p: 2, ax: 'v' }, { t: 'fbm', fx: 20, fy: 3, a: 0.35, o: 3 }], ramp: [[0, 68, 58, 44], [0.5, 118, 102, 80], [1, 164, 146, 116]], tint: 0.12, rough: [0.8, 0.95], ns: 3.5, ao: 0.8, rm: 0.9 },
  barkTrop: { size: 256, ops: [{ t: 'ridged', fx: 5, fy: 2, a: 0.5, o: 3 }, { t: 'fbm', fx: 10, a: 0.5, o: 4 }], ramp: [[0, 56, 54, 44], [0.5, 100, 94, 82], [1, 142, 136, 120]], tint: 0.15, rough: [0.8, 0.95], ns: 3, ao: 0.8, rm: 0.9 },
  barkAsh: { size: 256, ops: [{ t: 'ridged', fx: 8, fy: 2, a: 1, o: 4 }, { t: 'fbm', fx: 18, fy: 5, a: 0.35, o: 3 }], ramp: [[0, 32, 30, 28], [0.5, 86, 80, 74], [1, 140, 134, 124]], tint: 0.14, rough: [0.85, 0.96], ns: 4.5, ao: 0.9, rm: 0.92 },
  barkMoss: { size: 256, ops: [{ t: 'ridged', fx: 9, fy: 2, a: 1, o: 4 }, { t: 'fbm', fx: 14, a: 0.45, o: 4 }], ramp: [[0, 28, 32, 18], [0.5, 68, 76, 44], [1, 118, 124, 80]], tint: 0.18, rough: [0.85, 0.96], ns: 4.5, ao: 0.88, rm: 0.92 },
  barkBirch: { size: 256, ops: [{ t: 'fbm', fx: 3, fy: 16, a: 1, o: 4 }, { t: 'ridged', fx: 10, fy: 4, a: 0.3, o: 3 }], ramp: [[0, 72, 68, 60], [0.4, 168, 164, 152], [1, 224, 220, 208]], tint: 0.08, rough: [0.75, 0.9], ns: 2.5, ao: 0.7, rm: 0.85 },
  barkRed: { size: 256, ops: [{ t: 'ridged', fx: 7, fy: 3, a: 1, o: 4 }, { t: 'fbm', fx: 14, fy: 4, a: 0.35, o: 3 }], ramp: [[0, 48, 30, 22], [0.5, 108, 72, 54], [1, 162, 118, 92]], tint: 0.14, rough: [0.85, 0.96], ns: 4.0, ao: 0.85, rm: 0.9 },
  wood: { size: 256, ops: [{ t: 'fbm', fx: 2, fy: 40, a: 1, o: 4 }, { t: 'grid', fx: 1, fy: 4, a: 0.5 }], ramp: [[0, 84, 58, 36], [0.5, 128, 94, 62], [1, 174, 136, 96]], tint: 0.12, rough: [0.75, 0.9], ns: 2.5, ao: 0.6, rm: 0.85 },
  woodOld: { size: 256, ops: [{ t: 'fbm', fx: 2, fy: 40, a: 1, o: 4 }, { t: 'grid', fx: 1, fy: 4, a: 0.5 }], ramp: [[0, 66, 60, 50], [0.5, 108, 98, 84], [1, 152, 142, 126]], tint: 0.16, rough: [0.8, 0.95], ns: 3, ao: 0.7, rm: 0.9 },
  metal: { size: 256, ops: [{ t: 'fbm', fx: 8, a: 0.6, o: 4 }, { t: 'fbm', fx: 60, fy: 2, a: 0.3, o: 2 }, { t: 'worley', fx: 10, a: 0.3, m: 'f1', p: 1.5 }], ramp: [[0, 70, 66, 64], [0.5, 128, 126, 124], [1, 180, 180, 180]], tint: 0.3, rough: [0.35, 0.7], ns: 1.2, rm: 0.5 },
  metalRust: { size: 256, ops: [{ t: 'fbm', fx: 8, a: 0.7, o: 4 }, { t: 'worley', fx: 14, a: 0.4, m: 'f1', p: 1.5 }], ramp: [[0, 76, 42, 26], [0.5, 128, 72, 44], [1, 168, 108, 72]], tint: 0.25, rough: [0.6, 0.9], ns: 2.0, rm: 0.78 },
  corrugated: { size: 256, ops: [{ t: 'ripple', fx: 26, a: 1, p: 1, ax: 'u' }, { t: 'fbm', fx: 6, a: 0.3, o: 3 }, { t: 'fbm', fx: 50, a: 0.1, o: 2 }], ramp: [[0, 112, 114, 116], [1, 180, 182, 184]], tint: 0.25, rough: [0.4, 0.7], ns: 2, rm: 0.55 },
  brick: { size: 256, ops: [{ t: 'brick', fx: 6, fy: 16, a: 1 }, { t: 'fbm', fx: 8, a: 0.2, o: 3 }], ramp: [[0, 150, 146, 138], [0.2, 122, 58, 42], [1, 178, 94, 66]], cellTint: 0.3, tint: 0.15, rough: [0.8, 0.95], ns: 3, rm: 0.88 },
  fabric: { size: 256, ops: [{ t: 'ripple', fx: 48, a: 0.5, p: 1, ax: 'u' }, { t: 'ripple', fx: 1, fy: 48, a: 0.5, p: 1, ax: 'v' }], ramp: [[0, 200, 200, 200], [1, 255, 255, 255]], rough: [0.8, 0.9], ns: 1.5, rm: 0.85 },
  straw: { size: 256, ops: [{ t: 'fbm', fx: 90, fy: 5, a: 1, o: 3 }, { t: 'fbm', fx: 14, a: 0.3, o: 3 }], ramp: [[0, 150, 118, 52], [0.5, 205, 170, 88], [1, 238, 208, 128]], tint: 0.15, rough: [0.85, 0.95], ns: 2.5, rm: 0.9 },
  rubber: { size: 512, ops: [{ t: 'fbm', fx: 60, a: 0.4, o: 3 }, { t: 'fbm', fx: 8, a: 0.3, o: 3 }], ramp: [[0, 14, 14, 14], [1, 44, 44, 44]], rough: [0.75, 0.95], ns: 1.4, rm: 0.85 },
};

export interface PhotoManifestEntry {
  diff?: string;
  nor?: string;
  rough?: string;
  disp?: string;
  ao?: string;
  flipNormalY?: boolean;
  roughScale?: number;
  roughBias?: number;
  tint?: [number, number, number];
  source?: string;
}

type PhotoManifest = Record<string, PhotoManifestEntry>;
let manifestPromise: Promise<PhotoManifest> | null = null;

function loadManifest(): Promise<PhotoManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch('./textures/manifest.json')
      .then((res) => (res.ok ? (res.json() as Promise<PhotoManifest>) : {}))
      .catch(() => ({}));
  }
  return manifestPromise;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function samplePixels(img: HTMLImageElement, size: number): Uint8ClampedArray {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (scratchCanvas.width !== size || scratchCanvas.height !== size) {
    scratchCanvas.width = size;
    scratchCanvas.height = size;
  }
  const ctx = scratchCtx!;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

function makeTex(data: Uint8Array, size: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

async function buildPhotoPBR(name: string, entry: PhotoManifestEntry, targetSize: number): Promise<PBR | null> {
  const base = `./textures/${name}/`;
  const [diffImg, norImg, roughImg, dispImg, aoImg] = await Promise.all([
    entry.diff ? loadImage(base + entry.diff) : Promise.resolve(null),
    entry.nor ? loadImage(base + entry.nor) : Promise.resolve(null),
    entry.rough ? loadImage(base + entry.rough) : Promise.resolve(null),
    entry.disp ? loadImage(base + entry.disp) : Promise.resolve(null),
    entry.ao ? loadImage(base + entry.ao) : Promise.resolve(null),
  ]);
  if (!diffImg) return null;

  const S = Math.min(targetSize, diffImg.naturalWidth || targetSize, diffImg.naturalHeight || targetSize);
  const diff = samplePixels(diffImg, S);
  const nor = norImg ? samplePixels(norImg, S) : null;
  const rough = roughImg ? samplePixels(roughImg, S) : null;
  const disp = dispImg ? samplePixels(dispImg, S) : null;
  const ao = aoImg ? samplePixels(aoImg, S) : null;

  const fallback = R[name] ?? R.dirt;
  const fallbackRough = Math.round(clamp(fallback.rm, 0.05, 0.98) * 255);
  const rScale = entry.roughScale ?? 1;
  const rBias = (entry.roughBias ?? 0) * 255;
  const tint = entry.tint ?? [1, 1, 1];
  const flipY = Boolean(entry.flipNormalY);

  const count = S * S;
  const alb = new Uint8Array(count * 4);
  const nrm = new Uint8Array(count * 4);
  let roughSum = 0;

  const isBark = name.startsWith('bark');
  const aoStr = isBark ? 0.88 : 0.52;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const aoMul = ao ? lerp(1, ao[o] / 255, aoStr) : 1;
    const d0 = diff[o], d1 = diff[o + 1], d2 = diff[o + 2];
    const cMul = isBark ? clamp(0.75 + 0.5 * ((0.299 * d0 + 0.587 * d1 + 0.114 * d2) / 255), 0.72, 1.18) : 1;
    alb[o] = clamp(d0 * tint[0] * aoMul * cMul, 0, 255);
    alb[o + 1] = clamp(d1 * tint[1] * aoMul * cMul, 0, 255);
    alb[o + 2] = clamp(d2 * tint[2] * aoMul * cMul, 0, 255);

    const rv = rough ? clamp(rough[o] * rScale + rBias, 10, 255) : fallbackRough;
    alb[o + 3] = rv;
    roughSum += rv;

    const hVal = disp
      ? disp[o]
      : clamp(0.299 * diff[o] + 0.587 * diff[o + 1] + 0.114 * diff[o + 2], 0, 255);

    if (nor) {
      nrm[o] = nor[o];
      nrm[o + 1] = flipY ? 255 - nor[o + 1] : nor[o + 1];
      nrm[o + 2] = nor[o + 2];
    } else {
      nrm[o] = 128;
      nrm[o + 1] = 128;
      nrm[o + 2] = 255;
    }
    nrm[o + 3] = hVal;
  }

  // Se não houver normal map dedicado, deriva normal a partir da altura
  if (!nor) {
    const k = (fallback.ns ?? 2) * 3.5;
    for (let y = 0; y < S; y++) {
      const ym = ((y - 1 + S) % S) * S;
      const yp = ((y + 1) % S) * S;
      const y0 = y * S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const dx = (nrm[(y0 + xp) * 4 + 3] - nrm[(y0 + xm) * 4 + 3]) / 510;
        const dy = (nrm[(yp + x) * 4 + 3] - nrm[(ym + x) * 4 + 3]) / 510;
        let nx = -dx * k;
        let ny = -dy * k;
        let nz = 1;
        const l = Math.hypot(nx, ny, nz);
        nx /= l; ny /= l; nz /= l;
        const o = (y0 + x) * 4;
        nrm[o] = (nx * 0.5 + 0.5) * 255;
        nrm[o + 1] = (ny * 0.5 + 0.5) * 255;
        nrm[o + 2] = (nz * 0.5 + 0.5) * 255;
      }
    }
  }

  return {
    albedo: makeTex(alb, S, true),
    normal: makeTex(nrm, S, false),
    rough: clamp(roughSum / (count * 255), 0.05, 0.98),
  };
}

export async function preloadPBR(
  names: string[],
  targetSize = 512,
  onProgress?: (done: number, total: number, name: string) => void,
): Promise<void> {
  const manifest = await loadManifest();
  const unique = [...new Set(names)].filter((n) => !cache.has(n));
  const total = unique.length;
  let done = 0;
  for (const name of unique) {
    const entry = manifest[name];
    if (entry) {
      try {
        const built = await buildPhotoPBR(name, entry, targetSize);
        if (built) cache.set(name, built);
      } catch {
        // fallback silencioso para textura procedural
      }
    }
    done++;
    onProgress?.(done, total, name);
  }
}

function strHash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function ridgedT(N: Noise, u: number, v: number, fx: number, fy: number, oct: number) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { let r = 1 - Math.abs(N.n2(u * fx * f, v * fy * f, fx * f, fy * f)); r *= r; s += a * r; n += a; a *= 0.5; f *= 2; }
  return s / n;
}

const cache = new Map<string, PBR>();
export function getPBR(name: string): PBR {
  const hit = cache.get(name); if (hit) return hit;
  const r = R[name] ?? R.dirt;
  const S = r.size;
  const N = new Noise(strHash(name));
  const H = new Float32Array(S * S), C = new Float32Array(S * S), T = new Float32Array(S * S);
  let wsum = 0;
  r.ops.forEach((op, oi) => {
    const fx = op.fx, fy = op.fy ?? op.fx;
    wsum += op.a;
    let px: Float32Array | null = null, py: Float32Array | null = null;
    if (op.t === 'worley') {
      const rnd = mulberry32(strHash(name) + oi * 31);
      px = new Float32Array(fx * fy); py = new Float32Array(fx * fy);
      for (let i = 0; i < fx * fy; i++) { px[i] = rnd(); py[i] = rnd(); }
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, i = y * S + x;
      let val = 0;
      switch (op.t) {
        case 'fbm': val = 0.5 + 0.5 * N.fbm(u * fx + oi * 3.7, v * fy, op.o ?? 4, 2, 0.5, fx, fy) * 1.2; break;
        case 'ridged': val = ridgedT(N, u + oi, v, fx, fy, op.o ?? 4); break;
        case 'worley': {
          const cx = Math.floor(u * fx), cy = Math.floor(v * fy);
          let d1 = 9, d2 = 9, id = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const gx = cx + dx, gy = cy + dy;
            const k = (((gy % fy) + fy) % fy) * fx + (((gx % fx) + fx) % fx);
            const ex = gx + px![k] - u * fx, ey = gy + py![k] - v * fy;
            const d = Math.sqrt(ex * ex + ey * ey);
            if (d < d1) { d2 = d1; d1 = d; id = k; } else if (d < d2) d2 = d;
          }
          val = op.m === 'edge' ? Math.min(1, (d2 - d1) * (op.p ?? 3)) : 1 - Math.min(1, d1 * (op.p ?? 1.5) * 0.8);
          if (op.m !== 'edge') C[i] = ((id * 2654435761) >>> 0) / 4294967296;
          break;
        }
        case 'ripple': {
          const warp = (op.w ?? 0.05) * N.fbm(u * 3, v * 3, 3, 2, 0.5, 3, 3) * 2;
          const ph = op.ax === 'u' ? (u + warp * 0.2) * fx : (v + warp) * fy;
          val = Math.pow(0.5 + 0.5 * Math.sin(ph * Math.PI * 2), op.p ?? 1);
          break;
        }
        case 'brick': {
          const rows = fy, cols = fx; const rr = Math.floor(v * rows);
          const bx = u * cols + (rr % 2) * 0.5; const bi = Math.floor(bx);
          const fxr = bx - bi, fyr = v * rows - rr;
          const e = Math.min(fxr, 1 - fxr, fyr * 0.6, (1 - fyr) * 0.6);
          val = Math.min(1, e * 18);
          C[i] = (((bi * 31 + rr * 17 + 7) * 2654435761) >>> 0) / 4294967296;
          break;
        }
        case 'grid': {
          const gx = Math.abs(((u * fx) % 1) - 0.5) * 2, gy = Math.abs(((v * fy) % 1) - 0.5) * 2;
          val = 1 - Math.max(Math.pow(gx, 40), Math.pow(gy, 40)) * 0.8;
          break;
        }
      }
      H[i] += op.a * clamp(val);
    }
  });
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < H.length; i++) { H[i] /= wsum; mn = Math.min(mn, H[i]); mx = Math.max(mx, H[i]); }
  const rg = mx - mn || 1;
  for (let i = 0; i < H.length; i++) H[i] = (H[i] - mn) / rg;
  const tf = r.tintF ?? 3;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) T[y * S + x] = N.fbm((x / S) * tf + 41, (y / S) * tf, 4, 2, 0.5, tf, tf);
  const alb = new Uint8Array(S * S * 4), nrm = new Uint8Array(S * S * 4);
  const ramp = r.ramp;
  const rnd = mulberry32(strHash(name) + 7);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, h = H[i];
    let cr: number, cg: number, cb: number;
    if (r.pal) {
      const c = r.pal[Math.floor(C[i] * r.pal.length) % r.pal.length]; const k = 0.5 + 0.7 * h;
      cr = c[0] * k; cg = c[1] * k; cb = c[2] * k;
    } else {
      let a = ramp[0], b = ramp[ramp.length - 1];
      for (let q = 0; q < ramp.length - 1; q++) if (h >= ramp[q][0] && h <= ramp[q + 1][0]) { a = ramp[q]; b = ramp[q + 1]; break; }
      const t = b[0] === a[0] ? 0 : clamp((h - a[0]) / (b[0] - a[0]));
      cr = lerp(a[1], b[1], t); cg = lerp(a[2], b[2], t); cb = lerp(a[3], b[3], t);
    }
    let m = 1 + (r.tint ?? 0) * T[i] * 2.2;
    if (r.cellTint) m *= 1 + r.cellTint * (C[i] - 0.5);
    const ao = r.ao ? lerp(1, 0.5 + 0.5 * Math.pow(h, 0.7), r.ao) : 1;
    m *= ao * (0.97 + 0.06 * rnd());
    const rough = lerp(r.rough[1], r.rough[0], Math.pow(h, 1.2)) + (T[i]) * 0.05;
    alb[i * 4] = clamp(cr * m, 0, 255); alb[i * 4 + 1] = clamp(cg * m, 0, 255); alb[i * 4 + 2] = clamp(cb * m, 0, 255);
    alb[i * 4 + 3] = clamp(rough, 0, 1) * 255;
    const xm = (x - 1 + S) % S, xp = (x + 1) % S, ym = (y - 1 + S) % S, yp = (y + 1) % S;
    const dx = (H[y * S + xp] - H[y * S + xm]) * 0.5, dy = (H[yp * S + x] - H[ym * S + x]) * 0.5;
    const k = r.ns * 6;
    let nx = -dx * k, ny = -dy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    nrm[i * 4] = (nx * 0.5 + 0.5) * 255; nrm[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; nrm[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; nrm[i * 4 + 3] = h * 255;
  }
  const mk = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
    return t;
  };
  const out = { albedo: mk(alb, true), normal: mk(nrm, false), rough: r.rm };
  cache.set(name, out);
  return out;
}

export function disposePBR() { cache.forEach((p) => { p.albedo.dispose(); p.normal.dispose(); }); cache.clear(); }

// ════════════════ Texturas de folhagem (canvas, RGBA com alfa + normal map) ════════════════
export type LeafKind = 'broad' | 'needle' | 'frond' | 'fern' | 'banana' | 'grass' | 'bush';
const leafCache = new Map<string, { map: THREE.CanvasTexture; normalMap: THREE.DataTexture }>();

export function getLeafMaps(kind: LeafKind, palette: string[], opts: { snow?: boolean; seed?: number } = {}): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const key = kind + palette.join() + (opts.snow ? 's' : '') + (opts.seed ?? 0);
  const hit = leafCache.get(key); if (hit) return hit;
  const S = 512;
  const PX = 1024;
  const cv = document.createElement('canvas'); cv.width = cv.height = PX;
  const g = cv.getContext('2d')!;
  g.scale(PX / S, PX / S);
  const rnd = mulberry32(strHash(key));
  const pick = () => palette[Math.floor(rnd() * palette.length)];
  const shade = (c: string, k: number) => {
    const m = /#(..)(..)(..)/.exec(c)!; const f = (s: string) => clamp(parseInt(s, 16) * k, 0, 255) | 0;
    const h = (n: number) => n.toString(16).padStart(2, '0');
    return `#${h(f(m[1]))}${h(f(m[2]))}${h(f(m[3]))}`;
  };
  const leaf = (x: number, y: number, s: number, rot: number, col: string, w = 0.55) => {
    g.save(); g.translate(x, y); g.rotate(rot);
    const gr = g.createLinearGradient(0, s, 0, -s);
    gr.addColorStop(0, shade(col, 0.45)); gr.addColorStop(0.5, shade(col, 0.96)); gr.addColorStop(1, shade(col, 1.28));
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, -s);
    g.quadraticCurveTo(s * w, -s * 0.18, 0, s); g.quadraticCurveTo(-s * w, -s * 0.18, 0, -s); g.fill();
    g.strokeStyle = shade(col, 0.32); g.globalAlpha = 0.45; g.lineWidth = Math.max(0.6, s * 0.035); g.stroke();
    g.strokeStyle = shade(col, 1.42); g.globalAlpha = 0.65; g.lineWidth = Math.max(0.7, s * 0.042);
    g.beginPath(); g.moveTo(0, s * 0.95); g.lineTo(0, -s * 0.85); g.stroke();
    g.lineWidth = Math.max(0.45, s * 0.018);
    for (let i = 0; i < 5; i++) { const yy = s * (0.65 - i * 0.3); g.beginPath(); g.moveTo(0, yy); g.lineTo(s * w * 0.72, yy - s * 0.28); g.moveTo(0, yy); g.lineTo(-s * w * 0.72, yy - s * 0.28); g.stroke(); }
    g.restore();
  };
  g.clearRect(0, 0, S, S);
  if (kind === 'broad' || kind === 'bush') {
    // Cachos botânicos densos e cheios (elimina chuvisco/ruído alpha-test e cria copas volumosas com aberturas naturais)
    const branches = kind === 'bush' ? 7 : 8;
    const anchors: { x: number; y: number }[] = [];
    g.strokeStyle = '#382718';
    for (let b = 0; b < branches; b++) {
      const az = (b / branches) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
      const len = S * (0.28 + rnd() * 0.12);
      const tx = S / 2 + Math.cos(az) * len, ty = S / 2 + Math.sin(az) * len;
      const mx = S / 2 + Math.cos(az + 0.18) * len * 0.52, my = S / 2 + Math.sin(az + 0.18) * len * 0.52;
      g.lineWidth = 4.2; g.beginPath(); g.moveTo(S / 2, S / 2); g.quadraticCurveTo(mx, my, tx, ty); g.stroke();
      anchors.push({ x: mx, y: my }, { x: tx, y: ty });
      const sa = az + (rnd() < 0.5 ? 0.52 : -0.52), sl = len * 0.34;
      const sx = mx + Math.cos(sa) * sl, sy = my + Math.sin(sa) * sl;
      g.lineWidth = 2.4; g.beginPath(); g.moveTo(mx, my); g.lineTo(sx, sy); g.stroke();
      anchors.push({ x: sx, y: sy });
    }
    const n = kind === 'bush' ? 110 : 125;
    for (let pass = 0; pass < 3; pass++) {
      const cnt = pass === 2 ? Math.floor(n * 0.55) : n;
      for (let i = 0; i < cnt; i++) {
        const anc = anchors[Math.floor(rnd() * anchors.length)];
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (pass === 0 ? S * 0.085 : S * 0.075);
        const x = anc.x + Math.cos(a) * r, y = anc.y + Math.sin(a) * r;
        const s = (kind === 'bush' ? 15 : 17) + rnd() * 11;
        g.globalAlpha = pass === 0 ? 0.98 : 1;
        const c = pass === 0 ? shade(pick(), 0.58) : pass === 1 ? pick() : shade(pick(), 1.22);
        leaf(x, y, pass === 0 ? s * 1.18 : pass === 2 ? s * 0.85 : s, rnd() * Math.PI * 2, c, 0.58);
      }
    }
    g.globalAlpha = 1;
  } else if (kind === 'needle' || kind === 'frond' || kind === 'fern') {
    const x0 = S / 2;
    const stemCol = kind === 'needle' ? '#483220' : shade(palette[0], 0.65);
    g.strokeStyle = stemCol; g.lineWidth = kind === 'needle' ? 4.5 : 5.5;
    g.beginPath(); g.moveTo(x0, S - 4); g.quadraticCurveTo(x0 + 6, S / 2, x0, 8); g.stroke();
    const count = kind === 'needle' ? 76 : kind === 'fern' ? 40 : 52;
    for (let side = -1; side <= 1; side += 2) for (let i = 0; i < count; i++) {
      const t = i / count; const y = S - 14 - t * (S - 30);
      const env = Math.sin(Math.PI * Math.pow(t, 0.7)) * 0.78 + 0.22;
      const len = (kind === 'needle' ? 128 : kind === 'fern' ? 152 : 172) * env * (0.78 + rnd() * 0.34);
      const ang = side * ((kind === 'needle' ? 1.08 : 1.0) - t * 0.35 + (rnd() - 0.5) * 0.22);
      const c = pick();
      if (kind === 'needle') {
        for (let k = 0; k < 6; k++) {
          const a2 = ang + (rnd() - 0.5) * 0.4, l2 = len * (0.52 + rnd() * 0.48);
          const xs = x0 + (rnd() - 0.5) * 3, dx = Math.sin(a2) * l2, dy = -Math.cos(a2) * l2 * 0.55 + l2 * 0.25;
          g.strokeStyle = shade(c, 0.48 + rnd() * 0.72); g.lineWidth = 2.1;
          g.beginPath(); g.moveTo(xs, y); g.quadraticCurveTo(xs + dx * 0.5, y + dy * 0.2 - 4, xs + dx, y - Math.abs(dy) * 0.5 + 8); g.stroke();
        }
      } else {
        const w = kind === 'fern' ? 0.3 : 0.16;
        leaf(x0 + Math.sin(ang) * len * 0.5, y - Math.cos(ang) * len * 0.5, len * 0.5, ang, c, w);
      }
    }
    if (opts.snow) {
      g.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 280; i++) {
        const x = S / 2 + (rnd() - 0.5) * S * 0.9, y = rnd() * S; g.fillStyle = `rgba(245,248,255,${0.45 + rnd() * 0.5})`;
        g.beginPath(); g.ellipse(x, y, 6 + rnd() * 14, 3 + rnd() * 5, (rnd() - 0.5) * 1.2, 0, 7); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
  } else if (kind === 'banana') {
    g.save(); g.translate(S / 2, S / 2);
    const gr = g.createLinearGradient(-S * 0.3, 0, S * 0.3, 0);
    gr.addColorStop(0, shade(palette[0], 0.8)); gr.addColorStop(0.5, shade(palette[0], 1.15)); gr.addColorStop(1, shade(palette[0], 0.85));
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, S * 0.48);
    g.bezierCurveTo(S * 0.42, S * 0.25, S * 0.4, -S * 0.3, 0, -S * 0.48);
    g.bezierCurveTo(-S * 0.4, -S * 0.3, -S * 0.42, S * 0.25, 0, S * 0.48); g.fill();
    g.strokeStyle = shade(palette[0], 1.5); g.globalAlpha = 0.7; g.lineWidth = 5; g.beginPath(); g.moveTo(0, S * 0.48); g.lineTo(0, -S * 0.46); g.stroke();
    g.lineWidth = 1.4; g.globalAlpha = 0.4;
    for (let i = -22; i <= 22; i++) { const y = i * 10; g.beginPath(); g.moveTo(0, y); g.lineTo(S * 0.38, y - 36); g.moveTo(0, y); g.lineTo(-S * 0.38, y - 36); g.stroke(); }
    g.restore(); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9; i++) {
      const side = i % 2 ? 1 : -1, y = S * (0.15 + rnd() * 0.7);
      g.beginPath(); g.moveTo(S / 2 + side * S * 0.1, y); g.lineTo(S / 2 + side * S * 0.5, y - 40 + rnd() * 30); g.lineTo(S / 2 + side * S * 0.5, y + 10); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  } else if (kind === 'grass') {
    for (let i = 0; i < 58; i++) {
      const x = S / 2 + (rnd() - 0.5) * S * 0.72, h = S * (0.45 + rnd() * 0.5), bend = (rnd() - 0.5) * 165;
      const c = pick();
      const gr = g.createLinearGradient(x, S, x + bend, S - h);
      gr.addColorStop(0, shade(c, 0.45)); gr.addColorStop(0.6, shade(c, 0.95)); gr.addColorStop(1, shade(c, 1.25));
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x - 4.5, S); g.quadraticCurveTo(x + bend * 0.2, S - h * 0.6, x + bend, S - h); g.quadraticCurveTo(x + bend * 0.3 + 3, S - h * 0.55, x + 4.5, S); g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;

  // Normal map derivado da silhueta e luminosidade das folhas (512x512) para relevo individual por folha
  const NS = 512;
  const ncv = document.createElement('canvas'); ncv.width = ncv.height = NS;
  const ng = ncv.getContext('2d')!;
  ng.drawImage(cv, 0, 0, NS, NS);
  const src = ng.getImageData(0, 0, NS, NS).data;
  const hgt = new Float32Array(NS * NS);
  for (let i = 0; i < NS * NS; i++) {
    const o = i * 4;
    const lum = (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]) / 255;
    const al = src[o + 3] / 255;
    hgt[i] = al * (0.35 + 0.65 * lum);
  }
  const nData = new Uint8Array(NS * NS * 4);
  for (let y = 0; y < NS; y++) {
    const ym = Math.max(0, y - 1) * NS, yp = Math.min(NS - 1, y + 1) * NS, y0 = y * NS;
    for (let x = 0; x < NS; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(NS - 1, x + 1);
      const dx = (hgt[y0 + xp] - hgt[y0 + xm]) * 3.8;
      const dy = (hgt[yp + x] - hgt[ym + x]) * 3.8;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const o = (y0 + x) * 4;
      nData[o] = (nx * 0.5 + 0.5) * 255;
      nData[o + 1] = (ny * 0.5 + 0.5) * 255;
      nData[o + 2] = (nz * 0.5 + 0.5) * 255;
      nData[o + 3] = 255;
    }
  }
  const normalMap = new THREE.DataTexture(nData, NS, NS, THREE.RGBAFormat);
  normalMap.wrapS = normalMap.wrapT = THREE.ClampToEdgeWrapping;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.needsUpdate = true;

  const out = { map: tex, normalMap };
  leafCache.set(key, out);
  return out;
}

export function getLeafTex(kind: LeafKind, palette: string[], opts: { snow?: boolean; seed?: number } = {}): THREE.CanvasTexture {
  return getLeafMaps(kind, palette, opts).map;
}
