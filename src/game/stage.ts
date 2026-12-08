import { mulberry32 } from './noise';
import type { Cmd } from './tracks';

/**
 * ═════════ Gerador de especiais de rally (substitui o antigo "meander") ═════════
 *
 * O antigo gerador produzia faixas paralelas ligadas por retornos em U e curvas em S alternadas (aspecto de
 * "minhoca"). Este gerador funciona como um desenhista de etapas:
 *   • sequência reta → curva, com retas curtas / médias / longas;
 *   • classes de curva: kink (5-11°), aberta (rápida), média, fechada, grampo (hairpin) e combinada (raio que fecha);
 *   • curva seguinte no MESMO sentido quando a reta é curta (sem "S" sem justificativa); inversão só após reta de verdade;
 *   • limite de esterçamento acumulado (sem trajetos circulares / espirais);
 *   • caixa de confinamento + folga mínima entre trechos distantes (sem cruzar nem encostar na própria pista);
 *   • grampos escolhidos estrategicamente: após reta longa ou quando a pista precisa "voltar" para o interior do mapa;
 *   • rampa por zona (subidas e descidas longas), reduzida nas curvas fechadas.
 * Tudo é determinístico por semente. Retorna Cmd[] (S / T) consumido por road.ts.
 */
export interface StageStyle { rMin: number; rMax: number; aMin: number; aMax: number; sMin: number; sMax: number; mMax: number; g: number; gv: number }
export interface StageOpts { grid?: boolean; box?: number }
export interface StageStats { attempt: number; pass: number; hairpins: number; straightFrac: number; length: number }

export let lastStageStats: StageStats | null = null;

const D2R = Math.PI / 180;
const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Pt { x: number; z: number; d: number }
type Move = Cmd;

export function rallyStage(seed: number, targets: number[], st: StageStyle, lg: number[], lead: number, tail: number, opt: StageOpts = {}): Cmd[] {
  const body = targets.reduce((a, b) => a + b, 0);
  const L = lead + body + tail;
  const bounds: number[] = []; { let c = lead; for (const t of targets) { c += t; bounds.push(c); } }
  const zoneG = (d: number) => { let i = 0; while (i < bounds.length - 1 && d > bounds[i]) i++; return lg[i % lg.length]; };
  const passes = [{ clear: 72, box: 1040 }, { clear: 58, box: 1050 }, { clear: 46, box: 1070 }, { clear: 36, box: 1100 }];
  const grid = !!opt.grid;

  for (let pass = 0; pass < passes.length; pass++) {
    for (let attempt = 0; attempt < 70; attempt++) {
      const r = attempt1(seed * 7919 + attempt * 104729 + pass * 13, passes[pass].clear * (grid ? 0.7 : 1), (opt.box ?? passes[pass].box));
      if (r) { lastStageStats = { attempt, pass, ...r.stats }; return r.cmds; }
    }
  }
  // último recurso: reta longa com poucas curvas suaves (nunca deveria ocorrer)
  lastStageStats = { attempt: -1, pass: -1, hairpins: 0, straightFrac: 1, length: L };
  return [{ k: 'S', len: lead, g: 0 }, { k: 'S', len: body * 0.5, g: 0 }, { k: 'T', ang: 90, r: 120, g: 0 }, { k: 'S', len: body * 0.5, g: 0 }, { k: 'S', len: tail, g: 0 }];

  function attempt1(s: number, clear: number, boxSize: number) {
    const rnd = mulberry32(s);
    const R = (a: number, b: number) => a + (b - a) * rnd();
    const W = boxSize, F0 = -70, F1 = F0 + W, L0 = -W / 2, L1 = W / 2;
    const sc = grid ? 1 : clampN((st.sMin + st.sMax) / 2 / 65, 0.7, 2);
    const hairQuota = grid ? 0 : L > 2200 ? 3 : 2;
    let hairUsed = 0, hairTotal = 0;
    const moves: Move[] = [];
    const pts: Pt[] = [];
    const cell = 80, hash = new Map<number, number[]>();
    const hk = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
    const addPt = (p: Pt) => { pts.push(p); const k = hk(Math.floor(p.x / cell), Math.floor(p.z / cell)); const l = hash.get(k); if (l) l.push(pts.length - 1); else hash.set(k, [pts.length - 1]); };
    const nearest = (x: number, z: number, d: number, excl: number, rad: number) => {
      let best = 1e9; const cx = Math.floor(x / cell), cz = Math.floor(z / cell), n = Math.ceil(rad / cell);
      for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
        const l = hash.get(hk(cx + a, cz + b)); if (!l) continue;
        for (const i of l) { const p = pts[i]; if (d - p.d < excl) continue; const dd = Math.hypot(p.x - x, p.z - z); if (dd < best) best = dd; }
      }
      return best;
    };
    // estado
    let lastCls = '';
    let x = 0, z = 0, t = 0, d = 0, lastDir = 0, sinceTurn = 999, lastStraight = 0;
    const turns: { d: number; a: number }[] = [];
    let straightLen = 0, totalLen = 0;
    const inside = (px: number, pz: number, m = 18) => -pz > F0 + m && -pz < F1 - m && px > L0 + m && px < L1 - m;
    const wallDist = (px: number, pz: number, th: number) => {
      const dx = Math.sin(th), dz = -Math.cos(th); let best = 1e9;
      // frame local: fwd = -z, lat = x
      const fwd = -pz, lat = px, df = -dz, dl = dx;
      if (df > 1e-4) best = Math.min(best, (F1 - fwd) / df); else if (df < -1e-4) best = Math.min(best, (F0 - fwd) / df);
      if (dl > 1e-4) best = Math.min(best, (L1 - lat) / dl); else if (dl < -1e-4) best = Math.min(best, (L0 - lat) / dl);
      return best;
    };
    const edgeDist = (px: number, pz: number) => Math.min(-pz - F0, F1 + pz, px - L0, L1 - px);

    const push = (m: Move) => { moves.push(m); };
    const advance = (m: Move, rec: Pt[] | null, sim: { x: number; z: number; t: number; d: number }) => {
      const len = m.k === 'S' ? m.len : Math.abs(m.ang) * D2R * m.r;
      const n = Math.max(1, Math.round(len / 3)), ds = len / n, k = m.k === 'S' ? 0 : Math.sign(m.ang) / m.r;
      for (let i = 0; i < n; i++) {
        sim.t += k * ds * 0.5; sim.x += Math.sin(sim.t) * ds; sim.z -= Math.cos(sim.t) * ds; sim.t += k * ds * 0.5; sim.d += ds;
        if (rec) rec.push({ x: sim.x, z: sim.z, d: sim.d });
      }
    };

    // ── primeiro trecho (largada em reta) ──
    {
      const sim = { x, z, t, d }; const rec: Pt[] = []; advance({ k: 'S', len: lead, g: 0 }, rec, sim); rec.forEach(addPt);
      x = sim.x; z = sim.z; t = sim.t; d = sim.d; push({ k: 'S', len: lead, g: 0 }); straightLen += lead; totalLen += lead;
    }
    const pickStraight = () => {
      if (grid) return Math.round((st.sMin + rnd() * (st.sMax - st.sMin)) * 1.15);
      const u = rnd();
      if (u < 0.26) return Math.min(340, R(120, 260) * sc);
      if (u < 0.74) return R(45, 130) * Math.min(sc, 1.35);
      return R(16, 46);
    };
    const mkCurve = (cls: string, dir: number): Move[] => {
      const g = () => 0;
      let r: number, a: number;
      switch (cls) {
        case 'open': r = R(st.rMax * 1.3, st.rMax * 3); a = Math.max(12, R(st.aMin * 0.45, st.aMin * 1.05)); break;
        case 'tight': r = R(st.rMin * 0.8, st.rMin * 1.15); a = R(Math.max(70, st.aMax * 0.95), Math.min(118, Math.max(80, st.aMax * 1.8))); break;
        case 'kink': r = R(st.rMax * 3, st.rMax * 6); a = R(5, 11); break;
        case 'hair': r = R(Math.max(12, st.rMin * 0.5), Math.max(17, st.rMin * 0.68)); a = R(150, 176); break;
        case 'grid': r = R(st.rMin, st.rMax); a = 90; break;
        case 'combo': {
          r = R((st.rMin + st.rMax) / 2, st.rMax * 1.3); a = R(st.aMin * 0.8, st.aMax * 0.95);
          return [{ k: 'T', ang: dir * a, r, g: g() }, { k: 'T', ang: dir * a * R(0.5, 0.85), r: Math.max(st.rMin * 0.7, r * R(0.55, 0.75)), g: g() }];
        }
        default: r = R((st.rMin + st.rMax) / 2, st.rMax * 1.25); a = R(st.aMin * 0.9, Math.max(st.aMin * 1.1, st.aMax * 1.15));
      }
      return [{ k: 'T', ang: dir * a, r, g: g() }];
    };

    let guard = 0;
    while (d < L - tail - 60 && guard++ < 120) {
      const remaining = L - tail - d;
      let best: { mv: Move[]; score: number; sim: { x: number; z: number; t: number; d: number }; rec: Pt[]; dir: number; cls: string; sLen: number } | null = null;
      const wd = wallDist(x, z, t), wallClose = wd < 250;
      for (let c = 0; c < 44; c++) {
        let sLen = Math.min(pickStraight(), remaining - 20);
        if (sLen < 10) sLen = 10;
        // classe da curva
        let cls: string; const u = rnd();
        if (grid) cls = u < 0.18 ? 'open' : 'grid';
        else if (wallClose && u < 0.55) cls = rnd() < 0.5 ? 'tight' : 'hair';
        else if (u < 0.28) cls = 'open'; else if (u < 0.56) cls = 'med'; else if (u < 0.68) cls = 'tight'; else if (u < 0.80) cls = 'kink'; else if (u < 0.90) cls = 'combo';
        else cls = hairUsed < hairQuota && sLen > 95 && lastStraight > 0 ? 'hair' : 'med';
        if (cls === 'hair' && (sinceTurn + sLen < 70 || hairTotal >= 5)) cls = 'tight';
        // sentido: retas curtas mantêm o sentido (sem "S" em sequência)
        let dir: number;
        if (lastDir === 0) dir = rnd() < 0.5 ? 1 : -1;
        else if (sinceTurn + sLen < 32) dir = rnd() < 0.9 ? lastDir : -lastDir;
        else if (sinceTurn + sLen < 70) dir = rnd() < 0.62 ? lastDir : -lastDir;
        else dir = rnd() < 0.42 ? lastDir : -lastDir;
        const cv = mkCurve(cls, dir);
        // rampa não considerada na geometria; simula
        const sim = { x, z, t, d }; const rec: Pt[] = [];
        advance({ k: 'S', len: sLen, g: 0 }, rec, sim);
        let angSum = 0;
        for (const m of cv) { advance(m, rec, sim); if (m.k === 'T') angSum += m.ang; }
        // checagem do esterçamento acumulado (sem círculos / espirais)
        let acc = angSum; for (const tn of turns) if (sim.d - tn.d < 520) acc += tn.a;
        if (Math.abs(acc) > 285) continue;
        // caixa
        let ok = true;
        for (let i = 0; i < rec.length; i += 2) if (!inside(rec[i].x, rec[i].z)) { ok = false; break; }
        if (!ok) continue;
        // lookahead reto de 130 m e depois 260 m
        const la = { x: sim.x, z: sim.z, t: sim.t, d: sim.d }; const lrec: Pt[] = []; advance({ k: 'S', len: 130, g: 0 }, lrec, la);
        if (!inside(la.x, la.z, 10)) continue;
        // folga em relação a trechos antigos
        let dmin = 1e9;
        for (let i = 0; i < rec.length; i += 2) { const q = nearest(rec[i].x, rec[i].z, rec[i].d, 200, clear + 90); if (q < dmin) dmin = q; if (q < clear) { ok = false; break; } }
        if (!ok) continue;
        for (let i = 0; i < lrec.length; i += 3) { const q = nearest(lrec[i].x, lrec[i].z, lrec[i].d, 200, clear + 40); if (q < clear * 0.8) { ok = false; break; } }
        if (!ok) continue;
        // pontuação
        const e = Math.min(edgeDist(sim.x, sim.z), edgeDist(la.x, la.z));
        let score = rnd() * 1.1 + Math.max(0, 170 - e) / 170 * 2.4;
        score += Math.max(0, 230 - wallDist(sim.x, sim.z, sim.t)) / 230 * 2.6;
        score += Math.hypot(sim.x - (L0 + L1) / 2, -sim.z - (F0 + F1) / 2) / 800 * 0.9;
        score += Math.max(0, clear * 2.2 - dmin) / (clear * 2.2) * 1.1;
        // variedade: evita repetir a mesma classe consecutiva
        if (cls === lastCls) score += 0.6;
        if (!best || score < best.score) best = { mv: [{ k: 'S', len: sLen, g: 0 }, ...cv], score, sim, rec, dir, cls, sLen };
      }
      if (!best) return null;
      // aplica
      best.rec.forEach(addPt);
      x = best.sim.x; z = best.sim.z; t = best.sim.t;
      for (const m of best.mv) {
        push(m);
        if (m.k === 'S') { straightLen += m.len; totalLen += m.len; } else { totalLen += Math.abs(m.ang) * D2R * m.r; }
      }
      const turnAng = best.mv.filter((m) => m.k === 'T').reduce((a, m) => a + (m as any).ang, 0);
      let curveLen = 0; for (const m of best.mv) if (m.k === 'T') curveLen += Math.abs(m.ang) * D2R * m.r;
      d = best.sim.d; turns.push({ d: d - curveLen * 0.5, a: turnAng });
      lastDir = Math.sign(turnAng); sinceTurn = 0; lastStraight = best.sLen; lastCls = best.cls;
      if (best.cls === 'hair') { hairUsed++; hairTotal++; }
    }
    // reta final (inclui o "tail")
    const finalLen = Math.max(tail, L - d);
    { const sim = { x, z, t, d }; const rec: Pt[] = []; advance({ k: 'S', len: finalLen, g: 0 }, rec, sim); for (let i = 0; i < rec.length; i += 3) if (!inside(rec[i].x, rec[i].z, 6) || nearest(rec[i].x, rec[i].z, rec[i].d, 200, clear * 0.7) < clear * 0.7) return null; }
    push({ k: 'S', len: finalLen, g: 0 }); straightLen += finalLen; totalLen += finalLen;
    if (Math.abs(totalLen - L) > 140) return null;
    // ── rampas por zona (subidas / descidas longas; mais suaves nas curvas fechadas) ──
    let cd = 0; let prevG = 0;
    const out: Cmd[] = moves.map((m, i) => {
      const len = m.k === 'S' ? m.len : Math.abs(m.ang) * D2R * m.r; const mid = cd + len / 2; cd += len;
      if (i === 0 || i === moves.length - 1) return { ...m, g: 0 } as Cmd;
      const base = zoneG(mid) + st.g;
      let g = base * R(0.8, 1.2) + (rnd() - 0.5) * 2 * st.gv;
      if (m.k === 'T' && m.r < 45) g *= 0.6;
      g = prevG * 0.35 + g * 0.65; prevG = g; // transições suaves entre trechos
      return { ...m, g } as Cmd;
    });
    return { cmds: out, stats: { hairpins: hairTotal, straightFrac: straightLen / totalLen, length: totalLen } };
  }
}
