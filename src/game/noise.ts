// Ruído determinístico (Perlin 2D com período opcional para texturas tileáveis)
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grad(h: number, dx: number, dy: number) {
  switch (h & 7) {
    case 0: return dx + dy;
    case 1: return -dx + dy;
    case 2: return dx - dy;
    case 3: return -dx - dy;
    case 4: return dx;
    case 5: return -dx;
    case 6: return dy;
    default: return -dy;
  }
}

export class Noise {
  p = new Uint8Array(512);
  constructor(seed = 1) {
    const r = mulberry32(seed);
    const a = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    for (let i = 0; i < 512; i++) this.p[i] = a[i & 255];
  }
  n2(x: number, y: number, px = 0, py = 0) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    let x0 = xi, x1 = xi + 1, y0 = yi, y1 = yi + 1;
    if (px) { x0 = ((x0 % px) + px) % px; x1 = ((x1 % px) + px) % px; }
    if (py) { y0 = ((y0 % py) + py) % py; y1 = ((y1 % py) + py) % py; }
    x0 &= 255; x1 &= 255; y0 &= 255; y1 &= 255;
    const p = this.p;
    const a = p[p[x0] + y0], b = p[p[x1] + y0], c = p[p[x0] + y1], d = p[p[x1] + y1];
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const g1 = grad(a, xf, yf), g2 = grad(b, xf - 1, yf);
    const g3 = grad(c, xf, yf - 1), g4 = grad(d, xf - 1, yf - 1);
    const l1 = g1 + (g2 - g1) * u;
    const l2 = g3 + (g4 - g3) * u;
    return (l1 + (l2 - l1) * v) * 1.1;
  }
  /** fbm em [-1,1] aprox. `per` ativa periodicidade (lattice cells) */
  fbm(x: number, y: number, oct = 5, lac = 2, gain = 0.5, perx = 0, pery = 0) {
    let s = 0, a = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.n2(x * f, y * f, perx ? perx * f : 0, pery ? pery * f : 0);
      n += a; a *= gain; f *= lac;
    }
    return s / n;
  }
  ridged(x: number, y: number, oct = 5, lac = 2, gain = 0.5) {
    let s = 0, a = 1, f = 1, n = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(this.n2(x * f, y * f));
      v *= v; v *= w; w = Math.min(1, Math.max(0, v * 1.6));
      s += a * v; n += a; a *= gain; f *= lac;
    }
    return s / n; // 0..1
  }
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
