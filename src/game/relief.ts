import { Noise, smooth } from './noise';
import type { TrackDef } from './tracks';

function duneWave(p: number) {
  const f = p - Math.floor(p), k = 0.72;
  return f < k ? Math.pow(f / k, 1.35) : 1 - Math.pow((f - k) / (1 - k), 0.85);
}

export interface Relief { relief: (x: number, z: number) => number; rim: (x: number, z: number) => number }

/** Relevo macro (metros, centrado ~0) + anel de montanhas distantes específico do bioma */
export function makeRelief(def: TrackDef): Relief {
  const N = new Noise(def.seed * 7 + 3);
  const f = def.relief.freq, A = def.relief.amp;
  let relief: (x: number, z: number) => number;
  switch (def.relief.kind) {
    case 'dunes':
      relief = (x, z) => {
        const warp = N.fbm(x * 0.0025, z * 0.0025, 3) * 150;
        const d1 = duneWave((x * 0.55 + z * 0.83 + warp) * f);
        const d2 = duneWave((x * 0.8 - z * 0.6 + warp * 0.7) * f * 2.3);
        const mask = smooth(-0.15, 0.35, N.fbm(x * 0.0013 + 7, z * 0.0013 - 3, 3));
        let h = A * mask * (d1 + 0.32 * d2) - A * 0.4 + N.fbm(x * 0.03, z * 0.03, 3) * 0.5;
        const m0 = N.fbm(x * 0.0012 - 40, z * 0.0012 + 12, 4);
        let mesa = 95 * smooth(0.3, 0.38, m0) * (0.65 + 0.35 * N.ridged(x * 0.004, z * 0.004, 4));
        const t = mesa / 16; mesa = (Math.floor(t) + smooth(0, 1, t - Math.floor(t))) * 16;
        h += mesa;
        return h;
      };
      break;
    case 'mountain':
      relief = (x, z) => A * (N.ridged(x * f, z * f, 6) * 1.5 - 0.7) + A * 0.25 * N.fbm(x * f * 4, z * f * 4, 3);
      break;
    case 'snowy':
      relief = (x, z) => A * (0.8 * N.ridged(x * f, z * f, 5) + 0.45 * N.fbm(x * f * 1.3 + 9, z * f * 1.3, 4) - 0.55);
      break;
    case 'flat':
      relief = (x, z) => A * N.fbm(x * f, z * f, 4);
      break;
    default:
      relief = (x, z) => A * (0.7 * N.fbm(x * f, z * f, 5) + 0.45 * N.ridged(x * f * 1.8 + 50, z * f * 1.8, 4) - 0.2);
  }
  const rimAmp = { hills: 320, mountain: 700, snowy: 650, dunes: 260, flat: 90, coast: 420 }[def.relief.kind];
  const rim = (x: number, z: number) => {
    const q = Math.max(Math.abs(x), Math.abs(z));
    const u = Math.max(0, (q - 500) / 1200);
    if (u <= 0) return 0;
    const m = 0.5 + 0.9 * N.ridged(x * 0.0011 + 5, z * 0.0011 - 8, 5);
    return rimAmp * Math.pow(u, 1.55) * m * smooth(0, 0.18, u);
  };
  return { relief, rim };
}
