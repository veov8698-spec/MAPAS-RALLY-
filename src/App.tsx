import { useEffect, useMemo, useRef, useState } from 'react';
import { TRACKS } from './game/tracks';
import type { TrackDef } from './game/tracks';
import { buildRoad } from './game/road';
import type { QA } from './game/road';
import { makeRelief } from './game/relief';
import { Game } from './game/engine';
import type { Hud } from './game/engine';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const fmt = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const LAYER_PT: Record<string, string> = {
  mud: 'Lama profunda', mudRed: 'Lama tropical', dirt: 'Terra seca', dirtRed: 'Terra vermelha', dirtPacked: 'Terra compactada', gravel: 'Cascalho', sandPacked: 'Areia compactada', sandFine: 'Areia fina', sandCoarse: 'Areia grossa',
  snowPacked: 'Neve compactada', snowFluffy: 'Neve fofa', snowOld: 'Neve antiga', ice: 'Gelo', asphalt: 'Asfalto', concrete: 'Concreto', rock: 'Pedra', rockStrata: 'Rocha estratificada', forestFloor: 'Serapilheira',
  needles: 'Agulhas de pinheiro', leavesAutumn: 'Folhas secas', grass: 'Grama', grassDry: 'Capim seco', sandBeach: 'Areia de praia',
};
const VEG: Record<string, string> = {
  mudForest: 'Carvalhos colossais (galhos, raízes, folhas em cartões volumétricos), troncos caídos, samambaias, arbustos, pedras enterradas',
  jungle: 'Gigantes com sapopemas e cipós, palmeiras, bananeiras, samambaias, arbustos densos, cachoeiras',
  pine: 'Pinheiros de várias idades com ramos pendentes, taludes rochosos, matacões, troncos caídos',
  autumn: 'Quatro paletas de copas (amarelo, laranja, vermelho, marrom), folhas ao vento, troncos e arbustos',
  desert: 'Dunas douradas, pequenas colinas rochosas, wadis secos, acácias esparsas, arbustos secos e afloramentos de arenito',
  snow: 'Pinheiros carregados de neve, túneis naturais de árvores inclinadas, arbustos nevados, lagos congelados',
  coast: 'Palmeiras ao vento, árvores tropicais, vegetação costeira, falésias e rochas de praia',
  urban: 'Ervas daninhas, árvores esparsas, galpões, fábricas, chaminés, tanques, contêineres e cercas',
};
type Quality = 'low' | 'med' | 'high' | 'ultra';

function Stars({ n }: { n: number }) {
  return <span className="tracking-widest text-amber-400">{'★'.repeat(n)}<span className="text-white/20">{'★'.repeat(5 - n)}</span></span>;
}

function Thumb({ d }: { d: TrackDef }) {
  const e = d.env;
  const mount = d.biome === 'desert' ? 'M0 70 Q40 20 80 62 T170 50 T260 68 V90 H0Z' : d.biome === 'pine' || d.biome === 'snow' ? 'M0 80 L40 28 L70 60 L110 18 L160 66 L210 30 L260 72 V90 H0Z' : d.biome === 'urban' ? 'M0 90 V58 H30 V40 H55 V62 H80 V30 H92 V66 H130 V48 H170 V70 H210 V44 H236 V68 H260 V90Z' : d.biome === 'coast' ? 'M0 66 Q60 30 110 56 T200 70 Q240 80 260 78 V90 H0Z' : 'M0 72 Q50 40 100 64 T200 56 T260 70 V90 H0Z';
  return (
    <div className="relative h-32 overflow-hidden" style={{ background: `linear-gradient(${hex(e.zenith)}, ${hex(e.horizon)} 75%)` }}>
      <div className="absolute rounded-full blur-[2px]" style={{ width: 26, height: 26, left: `${20 + (e.sunAz % 70)}%`, top: `${Math.max(8, 52 - e.sunEl)}%`, background: hex(e.sunColor), boxShadow: `0 0 40px 12px ${hex(e.sunColor)}88` }} />
      <svg viewBox="0 0 260 90" className="absolute bottom-0 w-full" preserveAspectRatio="none" style={{ height: '70%' }}>
        <path d={mount} fill={hex(e.fog)} opacity="0.55" transform="translate(0,-6)" />
        <path d={mount} fill={hex(e.fog)} opacity="0.95" transform="scale(1.3,1) translate(-30,6)" style={{ filter: 'brightness(0.5)' }} />
      </svg>
      <div className="absolute inset-x-0 bottom-0 h-8" style={{ background: `linear-gradient(transparent, ${hex(e.fog)}cc)` }} />
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<'menu' | 'loading' | 'game'>('menu');
  const [sel, setSel] = useState(0);
  const [quality, setQuality] = useState<Quality>('med');
  const [prog, setProg] = useState({ p: 0, msg: '' });
  const [hud, setHud] = useState<Hud | null>(null);
  const [err, setErr] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [showFinish, setShowFinish] = useState(false);
  const [finishInfo, setFinishInfo] = useState<{ t: number; best: boolean } | null>(null);

  const qa = useMemo(() => TRACKS.map((t) => { const r = makeRelief(t); return buildRoad(t, r.relief).qa as QA; }), []);

  const start = (i: number) => { setSel(i); setScreen('loading'); setErr(''); setShowFinish(false); setProg({ p: 0, msg: 'Iniciando…' }); };

  useEffect(() => {
    if (screen !== 'loading') return;
    let cancelled = false;
    const g = new Game(canvasRef.current!, sel, quality, (p, msg) => { if (!cancelled) setProg({ p, msg }); });
    gameRef.current = g; (window as any).__game = g;
    g.onFinish = (t, best) => { setFinishInfo({ t, best }); setTimeout(() => setShowFinish(true), 1800); };
    g.init().then(() => { if (!cancelled) setScreen('game'); }).catch((e) => { console.error(e); setErr(String(e?.message ?? e)); });
    return () => { cancelled = true; };
  }, [screen === 'loading']); // eslint-disable-line

  useEffect(() => {
    if (screen !== 'game') return;
    const id = setInterval(() => {
      const g = gameRef.current; if (!g) return; setHud({ ...g.hud, splits: [...g.hud.splits] });
      const c = mapRef.current; if (!c) return; const x = c.getContext('2d')!; const W = c.width;
      x.clearRect(0, 0, W, W); x.lineJoin = 'round'; x.lineCap = 'round';
      const pad = 10, sc = W - pad * 2; const P = (a: number, b: number) => [pad + a * sc, pad + b * sc];
      x.strokeStyle = 'rgba(0,0,0,0.6)'; x.lineWidth = 7; x.beginPath(); g.mapPts.forEach((p, i) => { const [a, b] = P(p[0], p[1]); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 3.2; x.stroke();
      const prog = Math.floor(g.hud.progress * (g.mapPts.length - 1));
      x.strokeStyle = '#ff3b30'; x.lineWidth = 3.2; x.beginPath(); g.mapPts.slice(0, prog + 1).forEach((p, i) => { const [a, b] = P(p[0], p[1]); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke();
      const [sx, sy] = P(g.mapPts[0][0], g.mapPts[0][1]); x.fillStyle = '#3ddc84'; x.beginPath(); x.arc(sx, sy, 4, 0, 7); x.fill();
      const e = g.mapPts[g.mapPts.length - 1]; const [fx, fy] = P(e[0], e[1]); x.fillStyle = '#fff'; x.fillRect(fx - 4, fy - 4, 8, 8);
      const [cx, cy] = P(g.hud.mapX, g.hud.mapY); x.save(); x.translate(cx, cy); x.rotate(-g.hud.heading + Math.PI); x.fillStyle = '#ffd400'; x.strokeStyle = '#000'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, -8); x.lineTo(5, 6); x.lineTo(-5, 6); x.closePath(); x.fill(); x.stroke(); x.restore();
    }, 70);
    return () => clearInterval(id);
  }, [screen]);

  useEffect(() => () => { gameRef.current?.dispose(); gameRef.current = null; }, []);

  const backToMenu = () => { gameRef.current?.dispose(); gameRef.current = null; setScreen('menu'); setHud(null); setShowFinish(false); setFinishInfo(null); };
  const retry = () => { const i = sel; gameRef.current?.dispose(); gameRef.current = null; setScreen('menu'); setHud(null); setShowFinish(false); setFinishInfo(null); setTimeout(() => start(i), 30); };

  const d = TRACKS[sel], q = qa[sel];
  return (
    <div className="fixed inset-0 overflow-hidden bg-black text-white select-none" style={{ fontFamily: '"Segoe UI", system-ui, sans-serif' }}>
      {screen !== 'menu' && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />}

      {screen === 'menu' && (
        <div className="absolute inset-0 overflow-y-auto" style={{ background: 'radial-gradient(1200px 600px at 70% -10%, #3a1a10 0%, #0b0b0e 60%)' }}>
          <div className="mx-auto max-w-7xl px-5 py-8">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.5em] text-red-500">Projeto AAA · Rally Off-Road Procedural</div>
                <h1 className="mt-1 text-5xl font-black italic tracking-tight md:text-6xl" style={{ fontFamily: 'Impact, "Arial Black", sans-serif' }}>8 PISTAS · PONTO A PONTO</h1>
                <p className="mt-2 max-w-2xl text-sm text-white/60">Cada especial é gerada por splines calculadas (curvas, elevações, largura, cambagem), terreno esculpido em torno da rota, vegetação procedural instanciada com LOD, céu volumétrico, água animada e proteções posicionadas conforme o risco de cada curva.</p>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-1.5 text-sm">
                <span className="px-2 text-white/50">Qualidade</span>
                {(['low', 'med', 'high', 'ultra'] as Quality[]).map((k) => (
                  <button key={k} onClick={() => setQuality(k)} className={`rounded-lg px-3 py-1.5 font-semibold transition ${quality === k ? 'bg-red-600 text-white' : 'text-white/60 hover:bg-white/10'}`}>{{ low: 'Baixa', med: 'Média', high: 'Alta', ultra: 'Ultra' }[k]}</button>
                ))}
              </div>
            </header>

            <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {TRACKS.map((t, i) => (
                  <button key={t.id} onClick={() => setSel(i)} onDoubleClick={() => start(i)} className={`group overflow-hidden rounded-2xl border text-left transition ${sel === i ? 'border-red-500 bg-white/10 shadow-[0_0_40px_-8px_rgba(239,68,68,0.7)]' : 'border-white/10 bg-white/5 hover:border-white/30'}`}>
                    <Thumb d={t} />
                    <div className="p-3">
                      <div className="flex items-baseline justify-between"><span className="text-xs font-bold text-red-400">PISTA {String(t.id).padStart(2, '0')}</span><Stars n={t.diff} /></div>
                      <div className="mt-0.5 text-lg font-extrabold leading-tight">{t.name}</div>
                      <div className="text-xs text-white/50">{t.sub}</div>
                      <div className="mt-2 flex gap-3 text-[11px] text-white/70"><span>{(qa[i].length / 1000).toFixed(2)} km</span><span>↑ {Math.round(qa[i].gain)} m</span><span>R mín {Math.round(qa[i].minRadius)} m</span></div>
                    </div>
                  </button>
                ))}
              </div>

              <aside className="h-fit rounded-2xl border border-white/10 bg-black/40 p-5 backdrop-blur">
                <div className="text-xs font-bold tracking-widest text-red-400">PISTA {String(d.id).padStart(2, '0')} · {d.biome.toUpperCase()}</div>
                <h2 className="text-2xl font-black italic" style={{ fontFamily: 'Impact, sans-serif' }}>{d.name}</h2>
                <p className="mt-1 text-sm text-white/70">{d.desc}</p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <Stat k="Extensão" v={`${Math.round(q.length)} m`} /><Stat k="Ganho de altitude" v={`${Math.round(q.gain)} m`} />
                  <Stat k="Raio mínimo" v={`${q.minRadius.toFixed(0)} m`} /><Stat k="Rampa máx. (estrada)" v={`${(q.maxGrade * 100).toFixed(0)}%`} />
                  <Stat k="Largura" v={`${d.width.toFixed(1)} m`} /><Stat k="Curvas fechadas" v={`${q.hairpins}`} />
                </div>
                <div className="mt-3 text-xs text-white/50">Superfícies</div>
                <div className="mt-1 flex flex-wrap gap-1.5">{[...new Set([...d.road.layers.filter((_, i) => i !== 2), ...d.ground.layers.slice(0, 1)])].map((l) => <span key={l} className="rounded-full bg-white/10 px-2 py-0.5 text-[11px]">{LAYER_PT[l] ?? l}</span>)}</div>
                <button onClick={() => start(sel)} className="mt-4 w-full rounded-xl bg-red-600 py-3 text-lg font-black uppercase italic tracking-wider shadow-lg transition hover:bg-red-500 active:scale-[0.99]">▶ Largar</button>
                <div className="mt-2 text-center text-[11px] text-white/40">W/↑ acelera · S/↓ freio/ré · A D direção · Espaço freio de mão · R reposiciona · C câmera · P pausa · M som</div>
              </aside>
            </div>

            <section className="mt-6 grid gap-3 md:grid-cols-5">
              {[
                { n: '01', t: 'Engenheiro de Pistas', s: `Spline calculada · ${Math.round(q.length)} m · raio mín ${q.minRadius.toFixed(0)} m · folga entre trechos ${q.clearance.toFixed(0)} m · ${q.ok ? 'navegável ✓' : 'REVISAR'}` },
                { n: '02', t: 'Materiais e Texturas', s: `Biblioteca PBR sem emendas (albedo, normal, rugosidade, AO, altura) · splat de 4 camadas, anti-repetição em 2 escalas, sulcos e poças com reflexo` },
                { n: '03', t: 'Vegetação Procedural', s: VEG[d.biome] },
                { n: '04', t: 'Iluminação e Atmosfera', s: `Sol az ${d.env.sunAz}° / el ${d.env.sunEl}° · nuvens com sombra projetada · neblina com altura · clima: ${{ none: 'limpo', rain: 'chuva', snow: 'neve', dust: 'areia ao vento', leaves: 'folhas ao vento', mist: 'neblina' }[d.env.weather]}` },
                { n: '05', t: 'Qualidade e Otimização', s: q.fixes.length ? `${q.fixes.length} correções automáticas: ${q.fixes.slice(0, 2).join(' · ')}` : 'Geometria validada · LOD por célula · cull por distância · resolução dinâmica' },
              ].map((a) => (
                <div key={a.n} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="flex items-center gap-2"><span className="rounded bg-red-600 px-1.5 text-xs font-black">AGENTE {a.n}</span><span className="text-xs text-emerald-400">● ativo</span></div>
                  <div className="mt-1 text-sm font-bold">{a.t}</div><div className="mt-1 text-[11px] leading-snug text-white/55">{a.s}</div>
                </div>
              ))}
            </section>
            <p className="mt-4 text-[11px] text-white/35">Materiais PBR com mapas fotográficos reais (ambientCG + Poly Haven CC0), céus e iluminação IBL por HDRI (dia, manhã, entardecer e noite), vegetação 3D volumosa e solo moldado dinamicamente pelos pneus do carro.</p>
          </div>
        </div>
      )}

      {screen === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-5" style={{ background: `linear-gradient(${hex(d.env.zenith)}, #08080a 65%)` }}>
          <div className="text-xs font-bold uppercase tracking-[0.5em] text-red-400">Pista {String(d.id).padStart(2, '0')}</div>
          <div className="text-5xl font-black italic" style={{ fontFamily: 'Impact, sans-serif' }}>{d.name}</div>
          <div className="h-2 w-[min(560px,80vw)] overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-red-500 transition-all duration-300" style={{ width: `${prog.p}%` }} /></div>
          <div className="max-w-xl px-4 text-center text-sm text-white/70">{prog.msg}</div>
          {err && <div className="max-w-xl rounded bg-red-900/70 p-3 text-xs">Erro: {err}<br /><button className="mt-2 underline" onClick={backToMenu}>Voltar</button></div>}
        </div>
      )}

      {screen === 'game' && hud && <Hud hud={hud} def={d} mapRef={mapRef} onMenu={backToMenu} onRetry={retry} showFinish={showFinish} finish={finishInfo} />}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return <div className="rounded-lg bg-white/5 px-2 py-1.5"><div className="text-[10px] uppercase tracking-wide text-white/40">{k}</div><div className="text-sm font-bold">{v}</div></div>;
}

function Hud({ hud, def, mapRef, onMenu, onRetry, showFinish, finish }: { hud: Hud; def: TrackDef; mapRef: React.RefObject<HTMLCanvasElement | null>; onMenu: () => void; onRetry: () => void; showFinish: boolean; finish: { t: number; best: boolean } | null }) {
  const rpmSeg = 20, lit = Math.round(hud.rpm * rpmSeg);
  const sevTxt = ['', 'Cotovelo', 'Fechada', 'Média', 'Aberta', 'Rápida', 'Leve'];
  return (
    <>
      {/* velocímetro */}
      <div className="pointer-events-none absolute bottom-5 right-6 text-right drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
        <div className="flex items-end justify-end gap-3">
          <div className="text-6xl font-black italic leading-none" style={{ fontFamily: 'Impact, sans-serif' }}>{Math.round(hud.speed)}</div>
          <div className="pb-1 text-sm font-bold text-white/70">km/h</div>
        </div>
        <div className="mt-1 flex justify-end gap-[3px]">{Array.from({ length: rpmSeg }).map((_, i) => <div key={i} className="h-3 w-2 skew-x-[-18deg] rounded-[1px]" style={{ background: i < lit ? (i > rpmSeg * 0.82 ? '#ff3b30' : i > rpmSeg * 0.62 ? '#ffb400' : '#ffffff') : 'rgba(255,255,255,0.18)' }} />)}</div>
        <div className="mt-1 text-sm font-bold"><span className="rounded bg-white px-2 py-0.5 text-black">{hud.gear}</span> <span className="ml-2 text-white/70">{hud.surface}</span></div>
      </div>
      {/* tempo */}
      <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 text-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
        <div className="rounded-lg bg-black/55 px-5 py-1.5 backdrop-blur"><div className="text-3xl font-black tabular-nums" style={{ fontFamily: 'Impact, sans-serif' }}>{fmt(hud.time)}</div></div>
        <div className="mt-1 flex justify-center gap-1.5">{Array.from({ length: hud.cpTotal }).map((_, i) => <div key={i} className={`h-1.5 w-8 rounded ${i < hud.cp ? 'bg-emerald-400' : 'bg-white/30'}`} />)}</div>
        <div className="mt-1 h-1 w-64 overflow-hidden rounded bg-white/20"><div className="h-full bg-red-500" style={{ width: `${hud.progress * 100}%` }} /></div>
        {hud.best !== null && <div className="mt-1 text-[11px] text-white/70">Recorde: {fmt(hud.best)}</div>}
      </div>
      {/* parciais */}
      <div className="pointer-events-none absolute left-5 top-4 space-y-1 text-sm">
        <div className="rounded bg-black/55 px-3 py-1 font-bold backdrop-blur"><span className="text-red-400">P{String(def.id).padStart(2, '0')}</span> {def.name}</div>
        {hud.splits.map((s, i) => <div key={i} className="w-fit rounded bg-black/45 px-2 py-0.5 text-xs tabular-nums">CP{i + 1} <b>{fmt(s)}</b></div>)}
      </div>
      {/* minimapa */}
      <div className="pointer-events-none absolute left-5 bottom-5"><canvas ref={mapRef} width={190} height={190} className="rounded-xl bg-black/45 backdrop-blur" /></div>
      {/* pace notes */}
      {hud.corner && (
        <div className="pointer-events-none absolute left-1/2 top-28 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-black/60 px-4 py-2 backdrop-blur">
          <svg width="44" height="44" viewBox="0 0 44 44" style={{ transform: `scaleX(${hud.corner.dir})` }}><path d="M12 38 V22 Q12 12 24 12 H30" stroke={hud.corner.sev <= 2 ? '#ff3b30' : hud.corner.sev <= 4 ? '#ffb400' : '#3ddc84'} strokeWidth="7" fill="none" /><path d="M26 3 L40 12 L26 21Z" fill={hud.corner.sev <= 2 ? '#ff3b30' : hud.corner.sev <= 4 ? '#ffb400' : '#3ddc84'} /></svg>
          <div><div className="text-2xl font-black leading-none" style={{ fontFamily: 'Impact, sans-serif' }}>{hud.corner.dir > 0 ? 'DIREITA' : 'ESQUERDA'} {hud.corner.sev}</div><div className="text-[11px] text-white/70">{sevTxt[hud.corner.sev]} · {Math.round(hud.corner.dist / 10) * 10} m</div></div>
        </div>
      )}
      {hud.msg && <div className="pointer-events-none absolute left-1/2 top-[38%] -translate-x-1/2 rounded-lg bg-black/60 px-5 py-2 text-xl font-bold backdrop-blur">{hud.msg}</div>}
      {hud.wrongWay && <div className="pointer-events-none absolute left-1/2 top-[30%] -translate-x-1/2 animate-pulse rounded-lg bg-red-700/90 px-6 py-2 text-2xl font-black">SENTIDO ERRADO</div>}
      {hud.state === 'countdown' && <div className="pointer-events-none absolute inset-x-0 top-[28%] text-center text-9xl font-black italic drop-shadow-[0_4px_20px_rgba(0,0,0,0.9)]" style={{ fontFamily: 'Impact, sans-serif' }}>{hud.countdown > 0 ? hud.countdown : ''}</div>}
      <div className="pointer-events-none absolute right-4 top-4 text-right text-[11px] text-white/60">
        <div>{Math.round(hud.fps)} FPS · res {(hud.res * 100).toFixed(0)}% · oclusão {hud.occ}</div>
        <div>Câmera: {['Perseguição', 'Cinematográfica', 'Bodycam', 'Aérea'][hud.cam]} (C)</div>
        <div>R reposiciona · P pausa · M som</div>
      </div>
      {hud.paused && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 backdrop-blur-sm">
          <div className="text-6xl font-black italic" style={{ fontFamily: 'Impact, sans-serif' }}>PAUSA</div>
          <div className="flex gap-3"><button className="rounded-lg bg-white/15 px-5 py-2 font-bold hover:bg-white/25" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }))}>Continuar</button><button className="rounded-lg bg-white/15 px-5 py-2 font-bold hover:bg-white/25" onClick={onRetry}>Reiniciar</button><button className="rounded-lg bg-red-600 px-5 py-2 font-bold hover:bg-red-500" onClick={onMenu}>Menu</button></div>
        </div>
      )}
      {showFinish && finish && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/65 backdrop-blur-sm">
          <div className="text-sm font-bold uppercase tracking-[0.5em] text-red-400">Especial concluída</div>
          <div className="text-7xl font-black italic tabular-nums" style={{ fontFamily: 'Impact, sans-serif' }}>{fmt(finish.t)}</div>
          {finish.best && <div className="rounded bg-amber-400 px-3 py-1 font-black text-black">NOVO RECORDE!</div>}
          <div className="flex flex-wrap justify-center gap-2 text-xs text-white/70">{hud.splits.map((s, i) => <span key={i} className="rounded bg-white/10 px-2 py-1">CP{i + 1} {fmt(s)}</span>)}</div>
          <div className="mt-3 flex gap-3"><button className="rounded-lg bg-red-600 px-6 py-2.5 text-lg font-black uppercase italic hover:bg-red-500" onClick={onRetry}>Correr de novo</button><button className="rounded-lg bg-white/15 px-6 py-2.5 text-lg font-bold hover:bg-white/25" onClick={onMenu}>Escolher pista</button></div>
        </div>
      )}
    </>
  );
}
