import { mulberry32 } from './noise';

// ───────────────────────── Tipos ─────────────────────────
export type Cmd = { k: 'S'; len: number; g: number } | { k: 'T'; ang: number; r: number; g: number };
export type Biome = 'mudForest' | 'jungle' | 'pine' | 'autumn' | 'desert' | 'snow' | 'coast' | 'urban';
export interface Feature { type: 'bridge' | 'jump' | 'tunnel' | 'overpass' | 'canopy'; at: number; len: number; h?: number }
export interface Range { at: number; len: number; v: number }
export interface Lake { at: number; side: number; off: number; r: number }
export type WaterKind = 'murky' | 'clear' | 'frozen' | 'canal' | 'valley';

export const SURF = { MUD: 0, DIRT: 1, GRAVEL: 2, SAND: 3, SNOW: 4, ICE: 5, ASPHALT: 6, GRASS: 7, WOOD: 8, ROCK: 9, CONCRETE: 10 } as const;

export interface TrackDef {
  id: number; key: string; name: string; sub: string; desc: string; biome: Biome; diff: number;
  seed: number; heading: number; y0: number; cmds: Cmd[]; width: number; shoulder: number;
  narrow: Range[]; tilts: Range[]; features: Feature[]; lakes: Lake[]; follow: number; maxGrade: number;
  waterKind: WaterKind; pit: number;
  road: { layers: string[]; types: number[]; plan: number[][]; rut: number; wet: number; scale: number[]; };
  ground: { layers: string[]; types: number[]; scale: number[]; rockS: [number, number]; l3: { mode: 'alt' | 'noise' | 'low' | 'none'; a: number; b: number }; l1: { f: number; thr: number }; wet: number };
  relief: { kind: 'hills' | 'mountain' | 'dunes' | 'flat' | 'coast' | 'snowy'; amp: number; freq: number };
  env: {
    sunAz: number; sunEl: number; sunColor: number; sunI: number; zenith: number; horizon: number; fog: number;
    fogD: number; hfD: number; hfFall: number; hfBase: number; cover: number; cloudDark: number; exposure: number;
    bloom: number; shafts: number; weather: 'none' | 'rain' | 'snow' | 'dust' | 'leaves' | 'mist'; weatherI: number; wind: number; envI: number;
  };
}

// ───────────────────────── Gerador de percurso ─────────────────────────
const S = (len: number, g = 0): Cmd => ({ k: 'S', len, g });
const T = (ang: number, r: number, g = 0): Cmd => ({ k: 'T', ang, r, g });
const U = (side: number, r: number, gap: number, g = 0): Cmd[] => [T(side * 90, r, g), S(gap, g), T(side * 90, r, g)];

interface LaneStyle { rMin: number; rMax: number; aMin: number; aMax: number; sMin: number; sMax: number; mMax: number; g: number; gv: number }

function lane(rnd: () => number, target: number, st: LaneStyle): Cmd[] {
  const out: Cmd[] = [];
  let prog = 0, flip = rnd() < 0.5 ? 1 : -1, guard = 0;
  const G = () => st.g + (rnd() - 0.5) * 2 * st.gv;
  while (guard++ < 80) {
    const gap = st.sMin + rnd() * (st.sMax - st.sMin);
    const r = st.rMin + rnd() * (st.rMax - st.rMin);
    const a = st.aMin + rnd() * (st.aMax - st.aMin);
    const mid = rnd() < 0.45 ? 6 + rnd() * st.mMax : 0;
    const r2 = r * (0.8 + rnd() * 0.5);
    const rad = (a * Math.PI) / 180;
    const p = gap + r * Math.sin(rad) + mid * Math.cos(rad) + r2 * Math.sin(rad);
    if (prog + p + 30 > target) break;
    out.push(S(gap, G()), T(flip * a, r, G()));
    if (mid) out.push(S(mid, G()));
    out.push(T(-flip * a, r2, G()));
    prog += p; flip = -flip;
  }
  out.push(S(Math.max(12, target - prog), G()));
  return out;
}

function meander(seed: number, targets: number[], st: LaneStyle, uR: number, uGap: number, u0: number, lg: number[], lead = 36, tail = 60): Cmd[] {
  const rnd = mulberry32(seed);
  const out: Cmd[] = [S(lead, 0)];
  targets.forEach((t, i) => {
    out.push(...lane(rnd, t, { ...st, g: lg[i % lg.length] }));
    if (i < targets.length - 1) out.push(...U(u0 * (i % 2 ? -1 : 1), uR, uGap, lg[i % lg.length] * 0.5));
  });
  out.push(S(tail, 0));
  return out;
}

const common = { shoulder: 1.6, narrow: [] as Range[], tilts: [] as Range[], lakes: [] as Lake[], follow: 0, maxGrade: 0.13, waterKind: 'murky' as WaterKind, pit: 5 };

// ───────────────────────── As 8 pistas ─────────────────────────
export const TRACKS: TrackDef[] = [
  {
    ...common, id: 1, key: 'mud', name: 'Floresta Fechada', sub: 'Lama profunda · carvalhos gigantes', biome: 'mudForest', diff: 4,
    desc: 'Túnel estreito entre troncos enormes. Lama funda, raízes, poças barrentas, pontes de madeira e neblina leve nas baixadas.',
    seed: 101, heading: 90, y0: 6, width: 8.4, shoulder: 1.8,
    cmds: meander(11, [430, 470, 440, 480, 400], { rMin: 22, rMax: 40, aMin: 35, aMax: 60, sMin: 28, sMax: 70, mMax: 26, g: 0, gv: 2 }, 26, 96, -1, [1.5, 3, -2, 2.5, -3]),
    narrow: [{ at: 0.38, len: 90, v: 6.8 }, { at: 0.72, len: 70, v: 6.8 }],
    tilts: [{ at: 0.1, len: 0.1, v: 0.6 }, { at: 0.45, len: 0.12, v: -0.7 }, { at: 0.8, len: 0.1, v: 0.6 }],
    features: [{ type: 'bridge', at: 0.2, len: 13 }, { type: 'bridge', at: 0.55, len: 12 }, { type: 'bridge', at: 0.84, len: 15 }, { type: 'jump', at: 0.33, len: 16, h: 0.9 }, { type: 'jump', at: 0.68, len: 14, h: 1.0 }],
    waterKind: 'murky', pit: 5,
    road: { layers: ['mud', 'dirt', 'forestFloor', 'gravel'], types: [0, 1, 7, 2], plan: [[0, 0.55, 0.45, 0], [0.3, 0.95, 0.05, 0], [0.6, 0.55, 0.25, 0.2], [1, 0.85, 0.15, 0]], rut: 1, wet: 0.85, scale: [3.2, 3.5, 3, 2.2] },
    ground: { layers: ['forestFloor', 'mud', 'rock', 'grass'], types: [7, 0, 9, 7], scale: [3.5, 3.2, 4, 3], rockS: [0.55, 0.9], l3: { mode: 'noise', a: 0.58, b: 0.7 }, l1: { f: 0.02, thr: 0.5 }, wet: 0.4 },
    relief: { kind: 'hills', amp: 20, freq: 0.0042 },
    env: { sunAz: 215, sunEl: 24, sunColor: 0xffe0ad, sunI: 3.4, zenith: 0x4c6882, horizon: 0x9aa498, fog: 0x7a8890, fogD: 0.0011, hfD: 0.0022, hfFall: 0.06, hfBase: -5, cover: 0.55, cloudDark: 0.4, exposure: 1.06, bloom: 0.28, shafts: 0.55, weather: 'mist', weatherI: 0.35, wind: 0.4, envI: 1.0 },
  },
  {
    ...common, id: 2, key: 'jungle', name: 'Selva Tropical', sub: 'Terra vermelha · riachos e cachoeiras', biome: 'jungle', diff: 4,
    desc: 'Vegetação volumosa alternando clareiras e passagens fechadas. Terra vermelha úmida, cipós, riachos com pontes rústicas e cachoeiras nas encostas.',
    seed: 202, heading: 90, y0: 8, width: 9.2, shoulder: 1.9,
    cmds: meander(22, [520, 560, 500, 540], { rMin: 26, rMax: 70, aMin: 30, aMax: 85, sMin: 34, sMax: 90, mMax: 30, g: 0, gv: 2.5 }, 30, 70, -1, [2, -3, 3, -2]),
    narrow: [{ at: 0.3, len: 80, v: 7.2 }, { at: 0.62, len: 100, v: 7.2 }],
    tilts: [{ at: 0.15, len: 0.1, v: -0.8 }, { at: 0.5, len: 0.1, v: 0.8 }, { at: 0.78, len: 0.1, v: -0.6 }],
    features: [{ type: 'bridge', at: 0.16, len: 14 }, { type: 'bridge', at: 0.46, len: 16 }, { type: 'bridge', at: 0.78, len: 14 }, { type: 'jump', at: 0.3, len: 18, h: 1.1 }, { type: 'jump', at: 0.62, len: 16, h: 1.0 }],
    waterKind: 'murky', pit: 5.5,
    road: { layers: ['dirtRed', 'mudRed', 'grass', 'mud'], types: [1, 0, 7, 0], plan: [[0, 0.8, 0.2, 0], [0.25, 0.4, 0.6, 0], [0.55, 0.7, 0.1, 0.2], [1, 0.5, 0.5, 0]], rut: 0.75, wet: 0.42, scale: [3.2, 3.2, 2.6, 3.2] },
    ground: { layers: ['grass', 'mudRed', 'rock', 'forestFloor'], types: [7, 0, 9, 7], scale: [3, 3.2, 4, 3.5], rockS: [0.6, 0.95], l3: { mode: 'noise', a: 0.55, b: 0.68 }, l1: { f: 0.015, thr: 0.5 }, wet: 0.25 },
    relief: { kind: 'hills', amp: 14, freq: 0.0038 },
    env: { sunAz: 160, sunEl: 42, sunColor: 0xfff3d8, sunI: 3.0, zenith: 0x4b82b4, horizon: 0xbfd5cf, fog: 0x7a9488, fogD: 0.001, hfD: 0.0024, hfFall: 0.055, hfBase: -4, cover: 0.55, cloudDark: 0.35, exposure: 0.96, bloom: 0.3, shafts: 0.5, weather: 'rain', weatherI: 0.35, wind: 0.5, envI: 0.9 },
  },
  {
    ...common, id: 3, key: 'pine', name: 'Serra dos Pinheiros', sub: 'Cascalho · subidas íngremes e cotovelos', biome: 'pine', diff: 5,
    desc: 'Estrada de cascalho em zigue-zague pela montanha, com subidas brutais, cotovelos, penhascos protegidos e pontes sobre vales sob pinheiros colossais.',
    seed: 303, heading: 90, y0: 4, width: 10.2, shoulder: 2.2, maxGrade: 0.15,
    cmds: meander(33, [330, 350, 320, 340, 330, 320], { rMin: 30, rMax: 50, aMin: 28, aMax: 45, sMin: 24, sMax: 60, mMax: 22, g: 0, gv: 1.5 }, 14, 84, -1, [9, 10, 9, 8, -8, -9]),
    tilts: [{ at: 0.06, len: 0.1, v: 1 }, { at: 0.2, len: 0.12, v: -1 }, { at: 0.38, len: 0.1, v: 1 }, { at: 0.55, len: 0.12, v: -1 }, { at: 0.75, len: 0.12, v: 1 }],
    features: [{ type: 'bridge', at: 0.28, len: 30 }, { type: 'bridge', at: 0.7, len: 26 }, { type: 'jump', at: 0.46, len: 20, h: 1.2 }],
    waterKind: 'valley', pit: 13,
    road: { layers: ['gravel', 'dirtPacked', 'needles', 'rock'], types: [2, 1, 7, 9], plan: [[0, 0.8, 0.2, 0], [0.4, 0.6, 0.3, 0.1], [0.7, 0.85, 0.05, 0.1], [1, 0.7, 0.3, 0]], rut: 0.2, wet: 0.1, scale: [2.4, 3.2, 2.6, 3.5] },
    ground: { layers: ['needles', 'gravel', 'rock', 'grass'], types: [7, 2, 9, 7], scale: [3.5, 2.4, 4.5, 3], rockS: [0.45, 0.8], l3: { mode: 'noise', a: 0.6, b: 0.72 }, l1: { f: 0.012, thr: 0.55 }, wet: 0 },
    relief: { kind: 'mountain', amp: 34, freq: 0.0032 },
    env: { sunAz: 150, sunEl: 26, sunColor: 0xffdfb8, sunI: 3.6, zenith: 0x3f6fa6, horizon: 0xc2d0db, fog: 0x9bb0c0, fogD: 0.0012, hfD: 0.0035, hfFall: 0.04, hfBase: -14, cover: 0.5, cloudDark: 0.3, exposure: 1.04, bloom: 0.35, shafts: 0.7, weather: 'mist', weatherI: 0.25, wind: 0.5, envI: 1.05 },
  },
  {
    ...common, id: 4, key: 'autumn', name: 'Outono Dourado', sub: 'Entardecer · folhas ao vento · curvas rápidas', biome: 'autumn', diff: 3,
    desc: 'Floresta temperada ao entardecer em tons de amarelo, laranja e vermelho. Curvas rápidas, cascalho, lama e riachos, com folhas levantadas pelos carros.',
    seed: 404, heading: 90, y0: 6, width: 9.6, shoulder: 2.0,
    cmds: meander(44, [600, 640, 620, 560], { rMin: 45, rMax: 120, aMin: 25, aMax: 60, sMin: 50, sMax: 130, mMax: 40, g: 0, gv: 2 }, 34, 70, -1, [2, -2.5, 3, -2]),
    tilts: [{ at: 0.2, len: 0.1, v: 0.6 }, { at: 0.55, len: 0.1, v: -0.6 }],
    features: [{ type: 'bridge', at: 0.3, len: 14 }, { type: 'bridge', at: 0.66, len: 14 }, { type: 'jump', at: 0.15, len: 16, h: 0.9 }, { type: 'jump', at: 0.5, len: 16, h: 1.0 }, { type: 'jump', at: 0.82, len: 16, h: 1.0 }],
    waterKind: 'clear', pit: 4.5,
    road: { layers: ['gravel', 'mud', 'leavesAutumn', 'dirt'], types: [2, 0, 7, 1], plan: [[0, 0.8, 0.1, 0.1], [0.35, 0.4, 0.5, 0.1], [0.65, 0.7, 0.1, 0.2], [1, 0.8, 0.1, 0.1]], rut: 0.55, wet: 0.5, scale: [2.4, 3.2, 2.6, 3.2] },
    ground: { layers: ['leavesAutumn', 'forestFloor', 'rock', 'grass'], types: [7, 7, 9, 7], scale: [3, 3.5, 4, 3], rockS: [0.6, 0.95], l3: { mode: 'noise', a: 0.55, b: 0.68 }, l1: { f: 0.018, thr: 0.5 }, wet: 0.2 },
    relief: { kind: 'hills', amp: 24, freq: 0.0036 },
    env: { sunAz: 250, sunEl: 16, sunColor: 0xffae66, sunI: 3.8, zenith: 0x4b6a94, horizon: 0xf0be8a, fog: 0xd4a882, fogD: 0.0013, hfD: 0.0035, hfFall: 0.045, hfBase: -8, cover: 0.55, cloudDark: 0.4, exposure: 1.06, bloom: 0.45, shafts: 0.9, weather: 'leaves', weatherI: 0.7, wind: 0.8, envI: 1.05 },
  },
  {
    ...common, id: 5, key: 'desert', name: 'Deserto Al Khali', sub: 'Pôr do sol · dunas douradas · saltos', biome: 'desert', diff: 5,
    desc: 'Deserto dourado ao entardecer: dunas amplas, pequenas colinas rochosas que podem ser percorridas, wadis secos, areia laranja e horizonte aberto. Subidas de areia, saltos naturais e trechos de altíssima velocidade.',
    seed: 505, heading: 90, y0: 20, width: 13.2, shoulder: 2.5, follow: 0.9, maxGrade: 0.17,
    cmds: meander(55, [760, 780, 740, 700], { rMin: 80, rMax: 220, aMin: 14, aMax: 38, sMin: 70, sMax: 160, mMax: 50, g: 0, gv: 1.5 }, 62, 110, -1, [1, -1, 1, -1], 50, 90),
    narrow: [{ at: 0.42, len: 150, v: 8.6 }, { at: 0.8, len: 110, v: 8.6 }],
    tilts: [{ at: 0.12, len: 0.12, v: 0.8 }, { at: 0.33, len: 0.1, v: -0.8 }, { at: 0.6, len: 0.15, v: 0.9 }, { at: 0.86, len: 0.1, v: -0.8 }],
    features: [{ type: 'jump', at: 0.14, len: 26, h: 2.4 }, { type: 'jump', at: 0.36, len: 28, h: 2.8 }, { type: 'jump', at: 0.56, len: 24, h: 2.2 }, { type: 'jump', at: 0.78, len: 28, h: 3.0 }],
    road: { layers: ['sandPacked', 'sandFine', 'sandCoarse', 'rockStrata'], types: [3, 3, 3, 9], plan: [[0, 0.75, 0.25, 0], [0.4, 0.3, 0.7, 0], [0.5, 0.5, 0.2, 0.3], [0.75, 0.4, 0.6, 0], [1, 0.8, 0.2, 0]], rut: 0.7, wet: 0, scale: [4, 3.2, 2, 4] },
    ground: { layers: ['sandFine', 'sandPacked', 'rockStrata', 'sandCoarse'], types: [3, 3, 9, 3], scale: [3.2, 4, 6, 2.4], rockS: [0.55, 0.9], l3: { mode: 'noise', a: 0.55, b: 0.7 }, l1: { f: 0.012, thr: 0.5 }, wet: 0 },
    relief: { kind: 'dunes', amp: 34, freq: 0.0036 },
    env: { sunAz: 125, sunEl: 18, sunColor: 0xffa860, sunI: 4.2, zenith: 0x2c568f, horizon: 0xf2a672, fog: 0xdca074, fogD: 0.00072, hfD: 0.0032, hfFall: 0.022, hfBase: -2, cover: 0.3, cloudDark: 0.22, exposure: 1.06, bloom: 0.5, shafts: 0.2, weather: 'dust', weatherI: 0.5, wind: 0.6, envI: 1.05 },
  },
  {
    ...common, id: 6, key: 'snow', name: 'Neve Eterna', sub: 'Noite ártica · aurora boreal e gelo', biome: 'snow', diff: 5,
    desc: 'Montanhas nevadas sob noite ártica com aurora boreal: gelo exposto, neve profunda, lagos congelados e túneis de pinheiros iluminados pelos faróis.',
    seed: 606, heading: 90, y0: 12, width: 9.0, shoulder: 2.0, maxGrade: 0.14,
    cmds: meander(66, [480, 520, 470, 500, 420], { rMin: 30, rMax: 55, aMin: 28, aMax: 55, sMin: 30, sMax: 80, mMax: 30, g: 0, gv: 2 }, 24, 104, -1, [3, 5, -4, 4, -5]),
    narrow: [{ at: 0.2, len: 90, v: 7.2 }],
    tilts: [{ at: 0.12, len: 0.1, v: 0.9 }, { at: 0.4, len: 0.12, v: -0.9 }, { at: 0.7, len: 0.1, v: 0.8 }],
    features: [{ type: 'bridge', at: 0.34, len: 14 }, { type: 'bridge', at: 0.72, len: 14 }, { type: 'jump', at: 0.5, len: 18, h: 1.0 }, { type: 'canopy', at: 0.12, len: 160 }, { type: 'canopy', at: 0.55, len: 140 }],
    lakes: [{ at: 0.28, side: -1, off: 80, r: 55 }, { at: 0.62, side: 1, off: 85, r: 60 }, { at: 0.9, side: -1, off: 80, r: 50 }],
    waterKind: 'frozen', pit: 4.5,
    road: { layers: ['snowPacked', 'snowFluffy', 'snowOld', 'ice'], types: [4, 4, 4, 5], plan: [[0, 0.7, 0.3, 0], [0.22, 0.2, 0.2, 0.6], [0.4, 0.5, 0.5, 0], [0.62, 0.3, 0.1, 0.6], [0.8, 0.2, 0.8, 0], [1, 0.6, 0.2, 0.2]], rut: 0.9, wet: 0.25, scale: [3, 3, 3, 3] },
    ground: { layers: ['snowFluffy', 'snowPacked', 'rock', 'snowOld'], types: [4, 4, 9, 4], scale: [4, 3, 5, 3], rockS: [0.6, 0.92], l3: { mode: 'noise', a: 0.55, b: 0.7 }, l1: { f: 0.014, thr: 0.5 }, wet: 0.1 },
    relief: { kind: 'snowy', amp: 28, freq: 0.0034 },
    env: { sunAz: 205, sunEl: 24, sunColor: 0x9ad8ff, sunI: 1.55, zenith: 0x0b1628, horizon: 0x1a3044, fog: 0x162636, fogD: 0.0012, hfD: 0.0028, hfFall: 0.04, hfBase: -10, cover: 0.45, cloudDark: 0.35, exposure: 1.25, bloom: 0.6, shafts: 0.35, weather: 'snow', weatherI: 0.5, wind: 0.5, envI: 1.35 },
  },
  {
    ...common, id: 7, key: 'coast', name: 'Litoral Tropical', sub: 'Dia claro · falésias · oceano animado', biome: 'coast', diff: 3,
    desc: 'Estrada de terra vermelha e areia compacta sobre falésias, com praias, palmeiras, pontes sobre riachos e o oceano rebentando lá embaixo.',
    seed: 707, heading: 180, y0: 5, width: 10.2, shoulder: 2.2, maxGrade: 0.12,
    cmds: meander(77, [560, 600, 560, 520], { rMin: 40, rMax: 80, aMin: 25, aMax: 50, sMin: 40, sMax: 110, mMax: 34, g: 0, gv: 2 }, 40, 90, 1, [2.5, 3.5, -3.5, -2.5]),
    tilts: [{ at: 0.05, len: 0.25, v: 0.9 }, { at: 0.4, len: 0.1, v: -0.6 }],
    features: [{ type: 'bridge', at: 0.5, len: 18 }, { type: 'bridge', at: 0.8, len: 16 }, { type: 'jump', at: 0.35, len: 18, h: 1.0 }, { type: 'jump', at: 0.65, len: 18, h: 1.2 }],
    waterKind: 'clear', pit: 5,
    road: { layers: ['dirtRed', 'sandPacked', 'grassDry', 'gravel'], types: [1, 3, 7, 2], plan: [[0, 0.3, 0.7, 0], [0.2, 0.8, 0.2, 0], [0.5, 0.5, 0.2, 0.3], [0.75, 0.2, 0.8, 0], [1, 0.7, 0.2, 0.1]], rut: 0.3, wet: 0.1, scale: [3.2, 4, 2.6, 2.4] },
    ground: { layers: ['grassDry', 'dirtRed', 'rock', 'sandBeach'], types: [7, 1, 9, 3], scale: [3, 3.2, 5, 3], rockS: [0.5, 0.85], l3: { mode: 'low', a: 2.5, b: 6 }, l1: { f: 0.012, thr: 0.5 }, wet: 0 },
    relief: { kind: 'coast', amp: 22, freq: 0.0042 },
    env: { sunAz: 95, sunEl: 42, sunColor: 0xfff2d8, sunI: 4.3, zenith: 0x2d83d6, horizon: 0xbfe0f0, fog: 0xb8d4e4, fogD: 0.0009, hfD: 0.003, hfFall: 0.03, hfBase: -3, cover: 0.38, cloudDark: 0.15, exposure: 1.05, bloom: 0.5, shafts: 0.3, weather: 'none', weatherI: 0, wind: 1.0, envI: 1.1 },
  },
  {
    ...common, id: 8, key: 'urban', name: 'Distrito Industrial', sub: 'Dia nublado · asfalto molhado e viadutos', biome: 'urban', diff: 3,
    desc: 'Complexo industrial sob céu nublado e chuva fina: galpões, fábricas, túneis, viadutos, pátios, concreto e asfalto molhado refletindo o ambiente.',
    seed: 808, heading: 90, y0: 3, width: 12.0, shoulder: 2.0, maxGrade: 0.08,
    cmds: meander(88, [560, 600, 540, 580], { rMin: 11, rMax: 14, aMin: 90, aMax: 90, sMin: 70, sMax: 150, mMax: 24, g: 0, gv: 0.5 }, 13, 140, -1, [0.5, -0.5, 0.5, -0.5], 50, 80),
    features: [{ type: 'tunnel', at: 0.22, len: 90 }, { type: 'overpass', at: 0.42, len: 26 }, { type: 'bridge', at: 0.6, len: 22 }, { type: 'tunnel', at: 0.74, len: 70 }, { type: 'overpass', at: 0.9, len: 26 }, { type: 'jump', at: 0.33, len: 14, h: 0.5 }],
    waterKind: 'canal', pit: 6,
    road: { layers: ['asphalt', 'concrete', 'dirt', 'gravel'], types: [6, 10, 1, 2], plan: [[0, 1, 0, 0], [0.3, 0.5, 0.5, 0], [0.55, 0.2, 0.2, 0.6], [0.75, 0.8, 0.2, 0], [1, 0.6, 0.4, 0]], rut: 0, wet: 0.95, scale: [4, 4, 3, 2.4] },
    ground: { layers: ['dirt', 'grass', 'concrete', 'gravel'], types: [1, 7, 10, 2], scale: [3, 3, 4, 2.4], rockS: [0.7, 1.0], l3: { mode: 'noise', a: 0.58, b: 0.7 }, l1: { f: 0.02, thr: 0.5 }, wet: 0.6 },
    relief: { kind: 'flat', amp: 3.5, freq: 0.006 },
    env: { sunAz: 205, sunEl: 34, sunColor: 0xffe8d0, sunI: 2.9, zenith: 0x586f86, horizon: 0xa9b3b9, fog: 0x8d969b, fogD: 0.0014, hfD: 0.0038, hfFall: 0.045, hfBase: -5, cover: 0.78, cloudDark: 0.5, exposure: 1.06, bloom: 0.4, shafts: 0.3, weather: 'rain', weatherI: 0.45, wind: 0.4, envI: 1.15 },
  },
];
