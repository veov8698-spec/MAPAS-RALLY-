# MAPAS-RALLY — Refinamento visual e validação

Data da validação: 2026-12-08/09 (America/Sao_Paulo)
Branch local: `visual-environment-improvements`
Commit original: `7822ed3588ded7666b4a5bf17a92e9f6622ce94d`

## 1. Preservação e restauração

O repositório foi clonado da origem oficial e estava limpo, na branch `main`, antes das alterações.

- Tag do original: `backup/pre-visual-environment-improvements`.
- Cópia integral dos 234 arquivos originais:
  `C:\Users\lexke\Downloads\MAPAS-RALLY-original-backup-7822ed3`
- Bundle Git com histórico completo, verificado por `git bundle verify`:
  `C:\Users\lexke\Downloads\MAPAS-RALLY-backups\MAPAS-RALLY-original-7822ed3.bundle`
- SHA-256 do bundle:
  `717051FAF6F8EF8B69C3E15F7235B080A91D7C4109501A02ED5D7199A6B2EA47`
- Instruções de restauração:
  `C:\Users\lexke\Downloads\MAPAS-RALLY-backups\BACKUP-MANIFEST.txt`

Nenhum backup foi modificado ou apagado. As alterações estão somente na branch exclusiva local; nenhum push foi realizado.

## 2. Melhorias implementadas

### Terreno e materiais

- Terra úmida mantém rugosidade mais alta fora das poças.
- Piso de rugosidade específico por material, preservando gelo e água acumulada.
- Rugosidade mínima da estrada elevada para reduzir especular extremo.
- Intensidade do ambiente refletido no terreno reduzida para 62% da configuração anterior.
- Texturas fotográficas, normais, AO, altura, splat, deformação por pneus e transições existentes preservados.

### Florestas

- Tonalidade natural de casca por exemplar, separada da coloração das copas.
- Escala e deslocamento estáveis da textura/normal da casca por instância.
- Pequenas irregularidades determinísticas no raio dos troncos folhosos e coníferos.
- Moldes, galhos, copas, musgo, distribuição por ruído e clareiras existentes preservados.
- Nenhuma árvore ou textura adicionada; instancing, culling, LOD e limites de sombra mantidos.

### Montanhas distantes

- Relevo distante reformulado com três escalas geológicas: cristas distantes, cristas médias e fraturas.
- Distorção de domínio para evitar alinhamento e aparência de anel quadrado.
- Silhuetas e inclinações variadas, sem criar montanhas gigantes.
- O relevo próximo à área jogável foi preservado; a transição nova começa somente a 850 m do centro.
- Nenhuma malha pesada adicionada; os mesmos quadrantes, PBR, névoa e culling foram reutilizados.

### Cones, placas e bandeiras

- Cones de curvas, pontes e checkpoints deslocados para fora da largura útil da pista.
- Offset de 0,55 m na maioria dos casos e 0,75 m em saltos; traçado e largura da estrada inalterados.
- Plástico menos refletivo e placa de direção com rugosidade/metalicidade mais adequadas.
- Bandeiras receberam normal procedural de tecido, menor reflexo de ambiente e recebimento de sombras.
- Segmentação, dobras e movimento de vento existentes preservados.

## 3. Texturas e licenças

**Texturas adicionadas: nenhuma.** A biblioteca existente já contém os mapas necessários e evita aumentar os 387 MiB aproximados do repositório.

Foram reutilizados, entre outros:

- `Ground106` (terra), `Ground109` (lama), `Gravel043` (cascalho), `Rock051` (rocha).
- `Bark015`, `Bark001`, `Bark013`, `Bark009`, `Bark004`, `Bark014`, `Bark016` (cascas variadas).
- `Wood094`, `Snow014`, `Asphalt033` e `ScatteredLeaves009`.
- Materiais Poly Haven já presentes para outras superfícies.

Em qualidade Média, o carregador utiliza alvo de 1024 px e mipmaps; os arquivos maiores são reduzidos na conversão para os DataTextures. Albedo/base color, normal, roughness, AO e height continuam sendo processados pelo sistema existente.

Licença ambientCG confirmada na documentação oficial: **Creative Commons CC0 1.0 Universal**, permitindo uso, modificação e inclusão dos arquivos em jogos:
https://docs.ambientcg.com/license/

## 4. Validação executada

- `npx tsc --noEmit`: aprovado após as etapas e na revisão final.
- Projeto executado em Chrome headless com GPU AMD Radeon via ANGLE/D3D11.
- Qualidade: Média; viewport: 1280×720; device scale: 1; sem polling durante as medições finais.
- Os oito mapas carregaram, renderizaram e produziram capturas de perseguição e aéreas.
- Nenhum `pageerror`, falha de carregamento ou textura HTTP ausente no resultado final.
- O 404 antigo de `favicon.ico` foi eliminado.
- Não foram alterados `road.ts`, `tracks.ts`, `vehicle.ts`, física, controles ou câmeras.
- Não foi realizado um playthrough completo das corridas; a validação cobriu carregamento, renderização, console, métricas e capturas estáticas.

### Desempenho medido

| Pista | Original (FPS) | Refinada (FPS) | Variação medida |
|---|---:|---:|---:|
| Floresta Fechada | 34,1 | 44,4 | +30,1% |
| Selva Tropical | 43,4 | 47,2 | +8,6% |
| Serra dos Pinheiros | 54,9 | 55,5 | +1,1% |
| Outono Dourado | 32,3 | 41,6 | +28,6% |
| Deserto Al Khali | 59,9 | 59,9 | ~0% |
| Neve Eterna | 34,8 | 59,9 | +72,0% |
| Litoral Tropical | 41,9 | 46,8 | +11,6% |
| Distrito Industrial | 41,0 | 47,4 | +15,6% |

Essas medições são comparativas do ambiente de teste, não um benchmark definitivo nem evidência de que toda variação foi causada pelas alterações. O polling do Vite chegou a reduzir artificialmente as medições e foi desativado na comparação final.

## 5. Capturas antes/depois

Capturas individuais:

- Originais: `C:\Users\lexke\Downloads\MAPAS-RALLY-validation\before`
- Refinadas: `C:\Users\lexke\Downloads\MAPAS-RALLY-validation\after`
- Métricas: `results.json` nesses mesmos diretórios.

Folhas comparativas com os mesmos ângulos:

- `C:\Users\lexke\Downloads\MAPAS-RALLY-validation\comparisons\florestas-chase-antes-depois.jpg`
- `C:\Users\lexke\Downloads\MAPAS-RALLY-validation\comparisons\florestas-aerial-antes-depois.jpg`
- `C:\Users\lexke\Downloads\MAPAS-RALLY-validation\comparisons\demais-biomas-chase-antes-depois.jpg`
- `C:\Users\lexke\Downloads\MAPAS-RALLY-validation\comparisons\demais-biomas-aerial-antes-depois.jpg`

Limitação: o modelo deste turno não ofereceu leitura direta de imagens. A avaliação técnica foi baseada no código, na execução e nos dados; as capturas foram geradas para conferência visual, mas não se declara uma inspeção estética humana conclusiva.

## 6. Pendências conhecidas

1. O build original foi compilado com sucesso antes das alterações. Após as mudanças, três tentativas de build de produção foram interrompidas pelo Windows com `remove ... Acesso negado` no temporário do `esbuild`. Foram testadas pasta temporária isolada e runtime Node alternativo, sem sucesso. O TypeScript e a execução Vite funcionaram; o empacotamento final de produção permanece pendente por essa questão ambiental.
2. O driver continua emitindo o aviso já existente `X4000: use of potentially uninitialized variable (f_skyFull)`. Não houve erro de compilação WebGL, tela de falha ou recurso ausente associado a ele no teste final.
3. Recomenda-se conferência visual humana das folhas comparativas e uma corrida completa antes de publicar.

## 7. Arquivos modificados

- `index.html`
- `src/game/engine.ts`
- `src/game/materials.ts`
- `src/game/vegetation.ts`
- `src/game/relief.ts`
- `src/game/props.ts`
- `vite.config.ts`
- `VISUAL_ENVIRONMENT_REPORT.md`

## 8. Teste local

Servidor Vite utilizado na validação:

http://127.0.0.1:5173/
