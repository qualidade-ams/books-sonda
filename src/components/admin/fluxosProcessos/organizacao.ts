// Alinhar automaticamente: reorganiza o desenho numa grade, sem perder a ordem em que foi feito.
// Cada raia vira um conjunto de linhas; as colunas atravessam todas as raias (etapas de raias
// diferentes ficam umas sob as outras). Elementos quase na mesma linha ou coluna se alinham,
// sobrepostos se separam (na mesma linha, na ordem das setas), o espaço entre eles fica
// uniforme e as raias passam a ter a altura do conteúdo, coladas umas nas outras. Setas não
// mudam. Função pura: o editor chama e o histórico permite desfazer.
//
// Por que não um layout do zero (por camadas a partir das setas): nos fluxos importados ele
// virava uma faixa comprida e ilegível. Partir da posição atual preserva a leitura do desenho.
import type { FluxoProcesso, NoFluxo } from '@/types/fluxosProcessos';
import { caixaDoNo, type Caixa } from './alinhamento';
import { MARGEM_RAIA } from './raias';

/** Distância entre centros que ainda conta como "mesma linha/coluna" */
const LIMIAR = 36;
/** Espaço entre colunas (cabe o rótulo de uma seta) e entre linhas */
const ESPACO_COLUNAS = 60;
const ESPACO_LINHAS = 60;
/** Maior distância entre colunas seguidas quando nada as empurra (aproxima o que está espalhado) */
const PASSO_MAXIMO = 240;
/** Faixa do nome da raia, à esquerda, e altura mínima da raia (a do redimensionador) */
const CABECALHO_RAIA = 40;
const ALTURA_MINIMA_RAIA = 140;
/** Altura aproximada de cada letra do nome da raia, escrito na vertical (text-sm, negrito), e folga */
const ALTURA_LETRA = 8;
const FOLGA_NOME = 24;
const LARGURA_MINIMA_RAIA = 400;

const SEM_RAIA = '';

/** Raia que contém o centro vertical do elemento (ou a mais próxima) — mesma regra de ajustarRaias */
function raiaDoElemento(c: Caixa, raias: Caixa[]): string {
  if (!raias.length) return SEM_RAIA;
  const cy = c.y + c.h / 2;
  const dentro = raias.find((r) => cy >= r.y && cy < r.y + r.h);
  if (dentro) return dentro.id;
  const distancia = (r: Caixa) => (cy < r.y ? r.y - cy : cy - (r.y + r.h));
  return raias.reduce((melhor, r) => (distancia(r) < distancia(melhor) ? r : melhor)).id;
}

const media = (valores: number[]) => valores.reduce((s, v) => s + v, 0) / valores.length;

/**
 * Agrupa pelo valor: cada item entra no grupo atual se estiver a até LIMIAR da média dele (sem
 * cadeia, senão vizinhos próximos juntariam uma raia inteira numa linha só), mantendo a ordem de
 * entrada nos empates. `separados` impede que dois itens que não podem ficar juntos (ex.: da mesma
 * linha) caiam no mesmo grupo.
 */
function agrupar<T>(
  itens: T[],
  valor: (item: T) => number,
  separados: (a: T, b: T) => boolean = () => false
): T[][] {
  const grupos: T[][] = [];
  [...itens]
    .sort((a, b) => valor(a) - valor(b))
    .forEach((item) => {
      const atual = grupos[grupos.length - 1];
      if (
        atual &&
        Math.abs(valor(item) - media(atual.map(valor))) <= LIMIAR &&
        !atual.some((outro) => separados(outro, item))
      ) {
        atual.push(item);
      } else {
        grupos.push([item]);
      }
    });
  return grupos;
}

/** Ordem das setas (topológica; o que está em ciclo vai no fim): desempata elementos empilhados */
function ordemDasSetas(ids: string[], fluxo: FluxoProcesso): Map<string, number> {
  const existe = new Set(ids);
  const entradas = new Map(ids.map((id) => [id, 0]));
  const saidas = new Map<string, string[]>();
  fluxo.edges.forEach((e) => {
    if (!existe.has(e.source) || !existe.has(e.target) || e.source === e.target) return;
    entradas.set(e.target, entradas.get(e.target)! + 1);
    saidas.set(e.source, [...(saidas.get(e.source) ?? []), e.target]);
  });
  const ordem = new Map<string, number>();
  const fila = ids.filter((id) => !entradas.get(id));
  while (fila.length) {
    const id = fila.shift()!;
    ordem.set(id, ordem.size);
    (saidas.get(id) ?? []).forEach((alvo) => {
      entradas.set(alvo, entradas.get(alvo)! - 1);
      if (!entradas.get(alvo)) fila.push(alvo);
    });
  }
  ids.forEach((id) => !ordem.has(id) && ordem.set(id, ordem.size));
  return ordem;
}

export function alinharAutomaticamente(fluxo: FluxoProcesso): FluxoProcesso {
  const elementos = fluxo.nodes.filter((n) => n.type !== 'raia');
  if (!elementos.length) return fluxo;

  const raias = fluxo.nodes
    .filter((n) => n.type === 'raia')
    .map(caixaDoNo)
    .sort((a, b) => a.y - b.y);
  const ordem = ordemDasSetas(
    elementos.map((n) => n.id),
    fluxo
  );
  const caixas = elementos.map(caixaDoNo).sort((a, b) => ordem.get(a.id)! - ordem.get(b.id)!);
  const raiaDe = new Map(caixas.map((c) => [c.id, raiaDoElemento(c, raias)]));
  const cx = (c: Caixa) => c.x + c.w / 2;
  const cy = (c: Caixa) => c.y + c.h / 2;

  // 1. Linhas, dentro de cada raia
  const nomeDaRaia = new Map(
    fluxo.nodes.filter((n) => n.type === 'raia').map((n) => [n.id, String(n.data?.rotulo ?? '')])
  );
  const idsRaias = raias.length ? raias.map((r) => r.id) : [SEM_RAIA];
  const linhasDaRaia = new Map<string, Caixa[][]>();
  const linhaDe = new Map<string, string>();
  idsRaias.forEach((idRaia) => {
    const linhas = agrupar(
      caixas.filter((c) => raiaDe.get(c.id) === idRaia),
      cy
    );
    linhasDaRaia.set(idRaia, linhas);
    linhas.forEach((linha, i) => linha.forEach((c) => linhaDe.set(c.id, `${idRaia}:${i}`)));
  });

  // 2. Colunas, em todas as raias, sem juntar dois elementos da mesma linha
  const colunas = agrupar(caixas, cx, (a, b) => linhaDe.get(a.id) === linhaDe.get(b.id))
    .map((coluna, i) => ({ coluna, i, centro: media(coluna.map(cx)) }))
    .sort((a, b) => a.centro - b.centro || a.i - b.i);

  const inicioX = raias.length
    ? raias[0].x + CABECALHO_RAIA + MARGEM_RAIA
    : Math.min(...caixas.map((c) => c.x));
  // Cada coluna vai o mais à esquerda possível: depois do vizinho na mesma linha (com espaço
  // uniforme) e na ordem das colunas, a no máximo PASSO_MAXIMO da anterior quando nada a empurra.
  // Raias diferentes não se empurram, para o desenho não esticar.
  const centroX = new Map<string, number>();
  const fimDaLinha = new Map<string, number>();
  colunas.forEach(({ coluna, centro: original }, i) => {
    let centro = i
      ? centroX.get(colunas[i - 1].coluna[0].id)! +
        Math.min(original - colunas[i - 1].centro, PASSO_MAXIMO)
      : inicioX + Math.max(...coluna.map((c) => c.w)) / 2;
    coluna.forEach((c) => {
      const fim = fimDaLinha.get(linhaDe.get(c.id)!);
      if (fim !== undefined) centro = Math.max(centro, fim + ESPACO_COLUNAS + c.w / 2);
    });
    centro = Math.round(centro);
    coluna.forEach((c) => {
      centroX.set(c.id, centro);
      fimDaLinha.set(linhaDe.get(c.id)!, centro + c.w / 2);
    });
  });

  // 3. Linhas empilhadas em cada raia; raias coladas umas nas outras, da altura do conteúdo
  const centroY = new Map<string, number>();
  const novaRaia = new Map<string, { y: number; h: number }>();
  let topo = raias.length ? raias[0].y : Math.min(...caixas.map((c) => c.y));
  idsRaias.forEach((idRaia) => {
    const linhas = linhasDaRaia.get(idRaia)!;
    const alturas = linhas.map((linha) => Math.max(...linha.map((c) => c.h)));
    const conteudo =
      alturas.reduce((s, h) => s + h, 0) + Math.max(0, linhas.length - 1) * ESPACO_LINHAS;
    const altura = raias.length
      ? Math.max(
          ALTURA_MINIMA_RAIA,
          conteudo + 2 * MARGEM_RAIA,
          (nomeDaRaia.get(idRaia)?.length ?? 0) * ALTURA_LETRA + FOLGA_NOME
        )
      : conteudo;
    let y = topo + (altura - conteudo) / 2;
    linhas.forEach((linha, i) => {
      const centro = Math.round(y + alturas[i] / 2);
      linha.forEach((c) => centroY.set(c.id, centro));
      y += alturas[i] + ESPACO_LINHAS;
    });
    novaRaia.set(idRaia, { y: topo, h: altura });
    topo += altura;
  });

  const direita = Math.max(...caixas.map((c) => centroX.get(c.id)! + c.w / 2)) + MARGEM_RAIA;
  const caixaDe = new Map(caixas.map((c) => [c.id, c]));
  const nodes = fluxo.nodes.map((n): NoFluxo => {
    if (n.type === 'raia') {
      const r = caixaDoNo(n);
      const { y, h } = novaRaia.get(n.id)!;
      const w = Math.max(LARGURA_MINIMA_RAIA, direita - r.x);
      return {
        ...n,
        position: { x: r.x, y },
        width: w,
        height: h,
        measured: { width: w, height: h },
      };
    }
    const c = caixaDe.get(n.id)!;
    const position = { x: centroX.get(n.id)! - c.w / 2, y: centroY.get(n.id)! - c.h / 2 };
    if (position.x === n.position.x && position.y === n.position.y) return n;
    return { ...n, position };
  });
  return { ...fluxo, nodes };
}
