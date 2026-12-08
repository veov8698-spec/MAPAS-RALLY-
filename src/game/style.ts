import type { Biome } from './tracks';

/**
 * Direção de arte por bioma — parâmetros que dão identidade própria a cada mapa.
 * Todos os módulos (estrada, terreno, vegetação, engine) leem daqui, evitando
 * "o mesmo cenário com texturas trocadas".
 */
export interface Style {
  // ── estrada ──
  widthVar: number;     // variação relativa da largura (0.14 = ±14%)
  undul: number;        // ondulação vertical do leito (m)
  undulLen: number;     // comprimento de onda da ondulação (amostras de 2 m)
  edgeNoise: number;    // irregularidade da borda da estrada
  invade: number;       // vegetação/terra invadindo a margem (0-1)
  // ── terreno ──
  bank: number;         // altura máxima do barranco (corte) ao lado da pista (m)
  ditch: number;        // profundidade da descida (aterro) do lado oposto (m)
  bankLen: number;      // comprimento (m) médio de cada trecho de barranco
  gully: number;        // profundidade de ravinas/erosão (m)
  macro: number;        // ondulações de média escala (m)
  micro: number;        // rugosidade fina do solo (m)
  ridge: number;        // peso do relevo "ridged" (vales marcados) nos mapas de colinas
  reliefMul: number;    // multiplicador da amplitude do relevo
  // ── vegetação ──
  density: number;      // multiplicador de densidade de árvores
  clearing: number;     // fração de clareiras (0 = floresta contínua)
  tallGrass: number;    // capim alto nas margens (multiplicador)
  shrub: number;        // arbustos / vegetação rasteira (multiplicador)
  // ── imagem ──
  groundTint: number;   // tinta multiplicativa do solo
  roadTint: number;
  sat: number;          // saturação final
  warm: [number, number, number];
}

const base: Style = {
  widthVar: 0.14, undul: 0.2, undulLen: 22, edgeNoise: 0.3, invade: 0.5,
  bank: 1.0, ditch: 1.0, bankLen: 60, gully: 1.0, macro: 1.4, micro: 0.22, ridge: 0.45, reliefMul: 1,
  density: 1, clearing: 0.25, tallGrass: 1, shrub: 1,
  groundTint: 0xffffff, roadTint: 0xffffff, sat: 1.03, warm: [1.02, 1.0, 0.96],
};

export const STYLES: Record<Biome, Style> = {
  // Floresta fechada: túnel úmido, escuro, barrancos de terra, muita vegetação rasteira
  mudForest: { ...base, widthVar: 0.16, undul: 0.28, edgeNoise: 0.38, invade: 0.75, bank: 1.2, ditch: 1.0, bankLen: 45, gully: 0.9, macro: 1.4, micro: 0.24, ridge: 0.15, reliefMul: 0.75, density: 1.15, clearing: 0.18, tallGrass: 1.1, shrub: 1.25, groundTint: 0x9aa88c, roadTint: 0xbba892, sat: 1.02, warm: [1.0, 1.0, 0.97] },
  // Selva: encostas suaves, terra vermelha rica, vegetação volumosa sem montanhas exageradas
  jungle: { ...base, widthVar: 0.18, undul: 0.28, edgeNoise: 0.42, invade: 0.9, bank: 1.25, ditch: 1.1, bankLen: 45, gully: 1.1, macro: 1.5, micro: 0.24, ridge: 0.32, reliefMul: 0.65, density: 1.0, clearing: 0.22, tallGrass: 1.3, shrub: 1.4, groundTint: 0x848f68, roadTint: 0x9e684b, sat: 1.06, warm: [1.02, 1.0, 0.95] },
  // Serra: cascalho, penhascos, pinheiros espaçados em encostas, ar frio
  pine: { ...base, widthVar: 0.1, undul: 0.22, undulLen: 30, edgeNoise: 0.28, invade: 0.3, bank: 1.8, ditch: 1.6, bankLen: 70, gully: 1.4, macro: 1.8, micro: 0.2, ridge: 0.9, density: 0.9, clearing: 0.32, tallGrass: 0.6, shrub: 0.8, groundTint: 0xe4e8f0, roadTint: 0xf0f0f4, sat: 0.97, warm: [0.99, 1.0, 1.02] },
  // Outono: colinas suaves, campos abertos, folhas
  autumn: { ...base, widthVar: 0.12, undul: 0.18, undulLen: 34, edgeNoise: 0.3, invade: 0.55, bank: 0.8, ditch: 0.8, bankLen: 80, gully: 0.6, macro: 1.2, micro: 0.16, ridge: 0.1, reliefMul: 0.9, density: 0.85, clearing: 0.4, tallGrass: 1.2, shrub: 1.0, groundTint: 0xfff0dc, roadTint: 0xffeedd, sat: 1.04, warm: [1.04, 1.0, 0.93] },
  // Deserto: dunas, pequenas colinas rochosas, wadis, laranja-dourado
  desert: { ...base, widthVar: 0.2, undul: 0.34, undulLen: 26, edgeNoise: 0.45, invade: 0.35, bank: 0.55, ditch: 0.5, bankLen: 90, gully: 1.9, macro: 0.9, micro: 0.12, ridge: 0.2, density: 0.3, clearing: 0.9, tallGrass: 0.35, shrub: 0.55, groundTint: 0xffb878, roadTint: 0xffc088, sat: 1.07, warm: [1.07, 0.99, 0.86] },
  // Neve: lombas arredondadas, ar limpo e azulado
  snow: { ...base, widthVar: 0.12, undul: 0.26, undulLen: 30, edgeNoise: 0.34, invade: 0.2, bank: 1.5, ditch: 1.2, bankLen: 60, gully: 0.8, macro: 2.0, micro: 0.14, ridge: 0.6, density: 0.95, clearing: 0.3, tallGrass: 0, shrub: 0.6, groundTint: 0xeef2fa, roadTint: 0xf2f4fa, sat: 0.96, warm: [0.98, 1.0, 1.04] },
  // Litoral: falésias, restinga, brisa, luz clara
  coast: { ...base, widthVar: 0.15, undul: 0.24, undulLen: 28, edgeNoise: 0.36, invade: 0.6, bank: 1.1, ditch: 1.4, bankLen: 55, gully: 1.0, macro: 1.5, micro: 0.18, ridge: 0.3, density: 0.8, clearing: 0.42, tallGrass: 1.0, shrub: 1.0, groundTint: 0xfff2d8, roadTint: 0xffeedd, sat: 1.05, warm: [1.03, 1.0, 0.95] },
  // Urbano: pistas planas e regulares, quase sem relevo
  urban: { ...base, widthVar: 0.04, undul: 0.05, undulLen: 40, edgeNoise: 0.12, invade: 0.15, bank: 0.2, ditch: 0.1, bankLen: 120, gully: 0.1, macro: 0.4, micro: 0.05, ridge: 0.1, density: 0.6, clearing: 0.5, tallGrass: 0.7, shrub: 0.7, groundTint: 0xe8e8e8, roadTint: 0xf0f0f0, sat: 0.94, warm: [1.0, 1.0, 1.0] },
};
