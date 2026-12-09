import { Noise, clamp, smooth } from './noise';
import type { TrackDef } from './tracks';
import { STYLES } from './style';

function duneWave(p: number) {
  const f = p - Math.floor(p), k = 0.72;
  return f < k ? Math.pow(f / k, 1.35) : 1 - Math.pow((f - k) / (1 - k), 0.85);
}

function hash3(ix: number, iy: number, s: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface Relief { relief: (x: number, z: number) => number; rim: (x: number, z: number) => number }

/**
 * Colinas rochosas pequenas (campo de "buttes" terraceados) — substituem as mesas gigantes do deserto.
 * Inclinação limitada (altura <= ~0.3 do raio) para que possam ser percorridas.
 */
function makeHills(N: Noise, seed: number, cell: number, prob: number, rMin: number, rMax: number, hMax: number) {
  return (x: number, z: number) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell); let best = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ix = cx + a, iz = cz + b;
      if (hash3(ix, iz, seed) > prob) continue;
      const px = (ix + 0.15 + 0.7 * hash3(ix, iz, seed + 1)) * cell, pz = (iz + 0.15 + 0.7 * hash3(ix, iz, seed + 2)) * cell;
      const R = rMin + (rMax - rMin) * hash3(ix, iz, seed + 3);
      const Hh = Math.min(hMax * (0.35 + 0.65 * hash3(ix, iz, seed + 4)), R * 0.27);
      const ang = hash3(ix, iz, seed + 5) * 6.283, asp = 1 + 1.3 * hash3(ix, iz, seed + 6);
      const dx = x - px, dz = z - pz, c = Math.cos(ang), s = Math.sin(ang);
      const u = (dx * c + dz * s) / (R * asp), v = (-dx * s + dz * c) / R;
      const t = 1 - Math.sqrt(u * u + v * v) * (1 + 0.22 * N.n2(x * 0.02, z * 0.02));
      if (t <= 0) continue;
      const sm = smooth(0, 1, t), terr = sm * 3, ter = (Math.floor(terr) + smooth(0, 1, terr - Math.floor(terr))) / 3;
      const det = 0.8 + 0.4 * N.ridged(x * 0.015, z * 0.015, 3);
      best = Math.max(best, Hh * (0.55 * sm + 0.45 * ter) * det);
    }
    return best;
  };
}

/** Relevo macro (metros, centrado ~0) + anel de montanhas distantes específico do bioma */
export function makeRelief(def: TrackDef): Relief {
  const N = new Noise(def.seed * 7 + 3);
  const st = STYLES[def.biome];
  const f = def.relief.freq, A = def.relief.amp * st.reliefMul;
  let relief: (x: number, z: number) => number;
  let rim: (x: number, z: number) => number;
  switch (def.relief.kind) {
    case 'dunes': {
      const hills = makeHills(N, def.seed, 210, 0.62, 34, 92, 24);
      relief = (x, z) => {
        const warp = N.fbm(x * 0.0025, z * 0.0025, 3) * 150;
        const d1 = duneWave((x * 0.55 + z * 0.83 + warp) * f);
        const d2 = duneWave((x * 0.8 - z * 0.6 + warp * 0.7) * f * 2.3);
        const d3 = duneWave((x * 0.2 + z * 0.97 + warp * 1.4) * f * 4.1);
        const mask = smooth(-0.15, 0.35, N.fbm(x * 0.0013 + 7, z * 0.0013 - 3, 3));
        let h = A * mask * (d1 + 0.32 * d2 + 0.1 * d3) - A * 0.4 + N.fbm(x * 0.03, z * 0.03, 3) * 0.5;
        // depressões (bacias de areia) e elevações suaves
        h -= 9 * smooth(0.25, 0.6, 0.5 + 0.5 * N.fbm(x * 0.0021 + 31, z * 0.0021 - 17, 3));
        h += 6 * N.fbm(x * 0.006 - 9, z * 0.006 + 4, 3);
        // colinas rochosas pequenas e terraceadas
        h += hills(x, z);
        // pequenos afloramentos alongados (cristas de arenito) em faixas
        const ridgeBand = smooth(0.35, 0.62, N.ridged(x * 0.0046 + 70, z * 0.0046 - 20, 3));
        h += 3.6 * ridgeBand * (0.5 + 0.5 * N.fbm(x * 0.03, z * 0.03, 2));
        return h;
      };
      // horizonte aberto: dunas baixas e montanhas pequenas bem distantes (nunca dominam a paisagem)
      rim = (x, z) => {
        const q = Math.max(Math.abs(x), Math.abs(z));
        const u = clamp((q - 700) / 3600);
        if (u <= 0) return 0;
        const m = 0.35 + 0.9 * N.ridged(x * 0.0016 + 5, z * 0.0016 - 8, 4);
        return 46 * Math.pow(u, 1.3) * m * smooth(0, 0.2, u);
      };
      break;
    }
    case 'mountain':
      relief = (x, z) => A * (N.ridged(x * f, z * f, 5) * 1.1 - 0.5) + A * 0.2 * N.fbm(x * f * 4, z * f * 4, 3);
      rim = defaultRim(N, 105);
      break;
    case 'snowy':
      relief = (x, z) => A * (0.65 * N.ridged(x * f, z * f, 4) + 0.4 * N.fbm(x * f * 1.3 + 9, z * f * 1.3, 4) - 0.45);
      rim = defaultRim(N, 95);
      break;
    case 'flat':
      relief = (x, z) => A * N.fbm(x * f, z * f, 4);
      rim = defaultRim(N, 16);
      break;
    case 'coast':
      relief = hillsFn(N, A, f, st.ridge);
      rim = defaultRim(N, 55);
      break;
    default:
      relief = hillsFn(N, A, f, st.ridge);
      rim = defaultRim(N, 32);
  }
  return { relief, rim };
}

function hillsFn(N: Noise, A: number, f: number, ridge: number) {
  const wf = 0.95 - ridge * 0.5;
  return (x: number, z: number) => A * (wf * 0.75 * N.fbm(x * f, z * f, 5) + ridge * N.ridged(x * f * 1.8 + 50, z * f * 1.8, 4) - ridge * 0.44);
}

function defaultRim(N: Noise, rimAmp: number) {
  return (x: number, z: number) => {
    // Preserva integralmente o relevo próximo à área jogável.
    const q = Math.max(Math.abs(x), Math.abs(z));
    const nearU = Math.max(0, (q - 500) / 1200);
    const near = nearU <= 0 ? 0 : rimAmp * Math.pow(nearU, 1.55) * (0.5 + 0.9 * N.ridged(x * 0.0011 + 5, z * 0.0011 - 8, 5)) * smooth(0, 0.18, nearU);
    const r = Math.hypot(x, z), blend = smooth(850, 1450, r);
    if (blend <= 0) return near;

    // Três escalas geológicas geram planos de fundo, picos médios e rupturas menores, sem um anel quadrado.
    const wx = x + N.fbm(x * 0.00028 + 31, z * 0.00028 - 17, 3) * 260;
    const wz = z + N.fbm(x * 0.00028 - 9, z * 0.00028 + 43, 3) * 260;
    const farRidge = N.ridged(wx * 0.00062 + 5, wz * 0.00062 - 8, 5);
    const midRidge = N.ridged(x * 0.00145 - 20, z * 0.00145 + 14, 4);
    const fractures = N.fbm(x * 0.0048 + 7, z * 0.0048 - 3, 3);
    const u = clamp((r - 850) / 4300);
    const envelope = Math.pow(u, 1.28) * smooth(0, 0.12, u);
    const silhouette = 0.42 + 1.05 * farRidge + 0.34 * midRidge + 0.08 * fractures;
    const distant = rimAmp * (0.32 + 2.65 * envelope) * silhouette * (0.92 + 0.08 * fractures);
    return near + (distant - near) * blend;
  };
}
