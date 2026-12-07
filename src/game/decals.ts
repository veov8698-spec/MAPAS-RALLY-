import * as THREE from 'three';
import { mulberry32 } from './noise';

const cache = new Map<string, THREE.CanvasTexture>();
function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; }
function finish(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function weather(g: CanvasRenderingContext2D, w: number, h: number, seed: number, amt = 1) {
  const r = mulberry32(seed);
  for (let i = 0; i < 70 * amt; i++) {
    const x = r() * w; g.fillStyle = `rgba(30,22,14,${0.03 + r() * 0.08})`;
    g.fillRect(x, r() * h * 0.3, 1 + r() * 4, h * (0.2 + r() * 0.8));
  }
  for (let i = 0; i < 400 * amt; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '20,16,10' : '255,255,255'},${r() * 0.12})`; g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3); }
  const gr = g.createLinearGradient(0, h, 0, h * 0.5); gr.addColorStop(0, 'rgba(60,40,20,0.35)'); gr.addColorStop(1, 'rgba(60,40,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}

export const SPONSORS = [
  { t: 'VOLTRA', bg: '#c4161c', fg: '#ffffff', ac: '#111111' },
  { t: 'KAIRO TYRES', bg: '#111418', fg: '#ffd400', ac: '#ffd400' },
  { t: 'NORDIC OIL', bg: '#0b4f9c', fg: '#ffffff', ac: '#8fd0ff' },
  { t: 'APEX MOTORSPORT', bg: '#f2f2f2', fg: '#d41920', ac: '#111111' },
  { t: 'ZENITH', bg: '#ff6a00', fg: '#101010', ac: '#ffffff' },
  { t: 'TERRA RALLY', bg: '#1f6b3a', fg: '#ffffff', ac: '#f2c200' },
  { t: 'ARGON FUEL', bg: '#5a1d8c', fg: '#ffffff', ac: '#ff4fa3' },
  { t: 'HELIX POWER', bg: '#0e0e10', fg: '#ff3030', ac: '#ffffff' },
];

export function bannerTex(i: number): THREE.CanvasTexture {
  const sp = SPONSORS[i % SPONSORS.length]; const key = 'ban' + i; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(1024, 256);
  g.fillStyle = sp.bg; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = sp.ac; g.globalAlpha = 0.9;
  for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(40 + k * 36, 256); g.lineTo(100 + k * 36, 0); g.lineTo(118 + k * 36, 0); g.lineTo(58 + k * 36, 256); g.fill(); }
  g.globalAlpha = 1;
  g.fillRect(0, 0, 1024, 14); g.fillRect(0, 242, 1024, 14);
  g.fillStyle = sp.fg; g.font = 'italic 900 128px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 8; g.shadowOffsetY = 4;
  g.fillText(sp.t, 560, 132, 860); g.shadowBlur = 0;
  g.beginPath(); g.arc(1000, 128, 0, 0, 7); g.fill();
  weather(g, 1024, 256, 40 + i);
  const t = finish(c); cache.set(key, t); return t;
}

export function signTex(dir: number, sev: number): THREE.CanvasTexture {
  const key = `sign${dir}_${sev}`; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#f0f0ea'; g.fillRect(0, 0, 256, 256);
  const col = sev <= 2 ? '#d71920' : sev <= 4 ? '#f2a900' : '#1b9a46';
  g.fillStyle = col; g.fillRect(8, 8, 240, 240);
  g.fillStyle = '#101010'; g.fillRect(8, 8, 240, 34);
  g.fillStyle = '#fff'; g.font = '900 26px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(sev <= 2 ? 'CUIDADO' : sev <= 4 ? 'ATENÇÃO' : 'RÁPIDA', 128, 26);
  // seta de curva
  g.save(); g.translate(128, 150); g.scale(dir || 1, 1);
  g.strokeStyle = '#101010'; g.lineWidth = 26; g.lineCap = 'butt'; g.lineJoin = 'miter';
  const bend = [95, 70, 50, 35, 20, 8][Math.min(5, Math.max(0, sev - 1))];
  g.beginPath(); g.moveTo(-10, 90); g.lineTo(-10, 20);
  if (dir === 0) g.lineTo(-10, -30); else g.quadraticCurveTo(-10, -10, 20 + bend * 0.2, -22 + (6 - sev) * 4);
  g.stroke();
  g.fillStyle = '#101010'; g.beginPath();
  if (dir === 0) { g.moveTo(-10, -70); g.lineTo(-45, -25); g.lineTo(25, -25); } else { const ex = 20 + bend * 0.2, ey = -22 + (6 - sev) * 4; g.moveTo(ex + 40, ey - 10 + (sev > 3 ? 8 : -4)); g.lineTo(ex - 10, ey - 34); g.lineTo(ex - 8, ey + 22); }
  g.fill(); g.restore();
  g.fillStyle = '#fff'; g.font = '900 78px Impact, Arial Black, sans-serif'; g.fillText(String(sev), dir >= 0 ? 60 : 196, 98);
  g.strokeStyle = '#101010'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 246);
  weather(g, 256, 256, 70 + sev * 3 + dir, 0.6);
  const t = finish(c); cache.set(key, t); return t;
}

export function cpTex(label: string, sub: string): THREE.CanvasTexture {
  const key = 'cp' + label + sub; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(512, 256);
  g.fillStyle = '#0d0d10'; g.fillRect(0, 0, 512, 256);
  for (let k = 0; k < 16; k++) { g.fillStyle = k % 2 ? '#ffd400' : '#0d0d10'; g.fillRect(k * 32, 0, 32, 26); g.fillRect(k * 32, 230, 32, 26); }
  g.fillStyle = '#ffd400'; g.font = '900 96px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 256, 112);
  g.fillStyle = '#fff'; g.font = '700 34px Arial, sans-serif'; g.fillText(sub, 256, 190);
  weather(g, 512, 256, 9, 0.5);
  const t = finish(c); cache.set(key, t); return t;
}

export function gantryTex(kind: 'start' | 'finish'): THREE.CanvasTexture {
  const key = 'gan' + kind; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(2048, 256);
  g.fillStyle = kind === 'start' ? '#c4161c' : '#0e0e10'; g.fillRect(0, 0, 2048, 256);
  if (kind === 'finish') {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 64; x++) { g.fillStyle = (x + y) % 2 ? '#f4f4f4' : '#111'; g.fillRect(x * 32, y * 16, 32, 16); g.fillRect(x * 32, 192 + y * 16, 32, 16); }
  } else {
    g.fillStyle = '#fff'; for (let k = 0; k < 14; k++) g.fillRect(40 + k * 150, 0, 40, 256), (g.globalAlpha = 0.06);
    g.globalAlpha = 1;
  }
  g.fillStyle = '#fff'; g.font = 'italic 900 150px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#000'; g.shadowBlur = 10; g.fillText(kind === 'start' ? 'LARGADA · START' : 'CHEGADA · FINISH', 1024, 130);
  const t = finish(c); cache.set(key, t); return t;
}

export function lineTex(kind: 'start' | 'finish'): THREE.CanvasTexture {
  const key = 'line' + kind; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(256, 64);
  g.clearRect(0, 0, 256, 64);
  if (kind === 'finish') { for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#f6f6f6' : '#101010'; g.fillRect(x * 16, y * 16, 16, 16); } }
  else { g.fillStyle = '#f2f2f2'; g.fillRect(0, 8, 256, 48); g.fillStyle = '#c4161c'; g.fillRect(0, 28, 256, 8); }
  weather(g, 256, 64, 5, 0.3);
  const t = finish(c); cache.set(key, t); return t;
}

export function decalTex(text: string, color: string, bg = 'rgba(0,0,0,0)', size = 256, font = '900 190px Impact, Arial Black, sans-serif'): THREE.CanvasTexture {
  const key = 'dec' + text + color + bg; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(size * 2, size);
  g.fillStyle = bg; g.fillRect(0, 0, size * 2, size);
  g.fillStyle = color; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = g.measureText(text).width; const sc = Math.min(1, (size * 1.9) / w);
  g.save(); g.translate(size, size / 2 + 8); g.scale(sc, 1); g.fillText(text, 0, 0); g.restore();
  const t = finish(c); cache.set(key, t); return t;
}

export function flagTex(a: string, b: string): THREE.CanvasTexture {
  const key = 'flag' + a + b; const hit = cache.get(key); if (hit) return hit;
  const [c, g] = canvas(256, 160);
  g.fillStyle = a; g.fillRect(0, 0, 256, 160);
  g.fillStyle = b; g.beginPath(); g.moveTo(0, 0); g.lineTo(256, 0); g.lineTo(0, 160); g.fill();
  g.fillStyle = '#fff'; g.font = '900 54px Impact, sans-serif'; g.textAlign = 'center'; g.fillText('RALLY', 150, 120);
  weather(g, 256, 160, 15, 0.5);
  const t = finish(c); cache.set(key, t); return t;
}

export function particleAtlas(): THREE.CanvasTexture {
  const hit = cache.get('atlas'); if (hit) return hit;
  const [c, g] = canvas(512, 128); const r = mulberry32(5);
  // 0: nuvem/poeira
  for (let i = 0; i < 26; i++) {
    const x = 64 + (r() - 0.5) * 50, y = 64 + (r() - 0.5) * 50, rad = 20 + r() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  // 1: folha
  g.save(); g.translate(192, 64); g.rotate(0.5); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -46); g.quadraticCurveTo(34, -6, 0, 46); g.quadraticCurveTo(-34, -6, 0, -46); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 44); g.lineTo(0, -40); g.stroke(); g.restore();
  // 2: torrão/pedra
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(290, 40); g.lineTo(330, 34); g.lineTo(346, 70); g.lineTo(318, 96); g.lineTo(284, 84); g.closePath(); g.fill();
  // 3: gota / floco
  const gr = g.createRadialGradient(448, 64, 0, 448, 64, 40); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(384, 0, 128, 128);
  const t = finish(c, false); t.colorSpace = THREE.NoColorSpace; cache.set('atlas', t); return t;
}
