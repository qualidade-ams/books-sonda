import { describe, it, expect } from 'vitest';
import type { FluxoProcesso, NoFluxo, TipoNo } from '@/types/fluxosProcessos';
import { caixaDoNo, type Caixa } from '../alinhamento';
import { alinharAutomaticamente } from '../organizacao';

const no = (id: string, tipo: TipoNo, x: number, y: number, extra: Partial<NoFluxo> = {}) =>
  ({ id, type: tipo, position: { x, y }, data: { rotulo: id }, ...extra }) as NoFluxo;
const raia = (id: string, y: number, h = 200) =>
  no(id, 'raia', 0, y, { width: 1200, height: h, measured: { width: 1200, height: h } });
const seta = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });

const caixa = (f: FluxoProcesso, id: string): Caixa =>
  caixaDoNo(f.nodes.find((n) => n.id === id) as NoFluxo);
const centroX = (c: Caixa) => c.x + c.w / 2;
const centroY = (c: Caixa) => c.y + c.h / 2;
const sobrepoe = (a: Caixa, b: Caixa) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const fluxo = (nodes: NoFluxo[]): FluxoProcesso => ({ nodes, edges: [] });

describe('alinharAutomaticamente', () => {
  it('elementos quase na mesma linha ficam com o mesmo centro vertical', () => {
    // tarefa (72 de altura) e eventos (48): centros 140, 140 e 130
    const f = alinharAutomaticamente(
      fluxo([no('a', 'inicio', 0, 116), no('b', 'tarefa', 150, 104), no('c', 'fim', 400, 106)])
    );
    const [a, b, c] = ['a', 'b', 'c'].map((id) => centroY(caixa(f, id)));
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('elementos quase na mesma coluna ficam com o mesmo centro horizontal', () => {
    const f = alinharAutomaticamente(
      fluxo([no('a', 'tarefa', 300, 0), no('b', 'tarefa', 318, 200), no('c', 'decisao', 345, 400)])
    );
    const [a, b, c] = ['a', 'b', 'c'].map((id) => centroX(caixa(f, id)));
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('mantém a ordem do desenho e aproxima o que está espalhado, a partir do mesmo canto', () => {
    const antes = fluxo([no('a', 'tarefa', 0, 0), no('b', 'tarefa', 900, 600)]);
    const f = alinharAutomaticamente(antes);
    const [a, b] = ['a', 'b'].map((id) => caixa(f, id));
    expect({ x: a.x, y: a.y }).toEqual({ x: 0, y: 0 });
    expect(b.x).toBeGreaterThan(a.x + a.w);
    expect(b.y).toBeGreaterThan(a.y + a.h);
    expect(b.x).toBeLessThan(900);
    expect(b.y).toBeLessThan(600);
  });

  it('separa elementos empilhados no mesmo lugar, seguindo a seta', () => {
    const f = alinharAutomaticamente({
      nodes: [
        no('b', 'tarefa', 100, 100),
        no('a', 'tarefa', 100, 100),
        no('c', 'tarefa', 110, 104),
      ],
      edges: [seta('a', 'b'), seta('b', 'c')],
    });
    const [a, b, c] = ['a', 'b', 'c'].map((id) => caixa(f, id));
    expect(sobrepoe(a, b) || sobrepoe(b, c) || sobrepoe(a, c)).toBe(false);
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
    expect(centroY(a)).toBe(centroY(b));
    expect(centroY(b)).toBe(centroY(c));
  });

  it('separa elementos sobrepostos em alturas diferentes da mesma raia', () => {
    const f = alinharAutomaticamente(
      fluxo([raia('r1', 0, 300), no('a', 'tarefa', 100, 40), no('b', 'tarefa', 130, 90)])
    );
    expect(sobrepoe(caixa(f, 'a'), caixa(f, 'b'))).toBe(false);
  });

  it('raias ficam coladas uma na outra, do tamanho do conteúdo, e cada elemento na sua', () => {
    const f = alinharAutomaticamente(
      fluxo([
        raia('r1', 0, 600),
        raia('r2', 600, 600),
        no('a', 'tarefa', 100, 50),
        no('b', 'tarefa', 400, 700),
      ])
    );
    const [r1, r2, a, b] = ['r1', 'r2', 'a', 'b'].map((id) => caixa(f, id));
    expect(r2.y).toBe(r1.y + r1.h);
    expect(r1.h).toBeLessThan(600);
    expect(a.y).toBeGreaterThanOrEqual(r1.y);
    expect(a.y + a.h).toBeLessThanOrEqual(r1.y + r1.h);
    expect(b.y).toBeGreaterThanOrEqual(r2.y);
    expect(b.y + b.h).toBeLessThanOrEqual(r2.y + r2.h);
  });

  it('afasta elementos sobrepostos na mesma linha', () => {
    const f = alinharAutomaticamente(
      fluxo([no('a', 'tarefa', 0, 0), no('b', 'tarefa', 100, 10), no('c', 'tarefa', 190, 5)])
    );
    const [a, b, c] = ['a', 'b', 'c'].map((id) => caixa(f, id));
    expect(sobrepoe(a, b)).toBe(false);
    expect(sobrepoe(b, c)).toBe(false);
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
  });

  it('não junta linhas de raias diferentes e mantém cada elemento na sua raia', () => {
    // centros a 20 px um do outro, mas de raias diferentes
    const f = alinharAutomaticamente(
      fluxo([
        raia('r1', 0),
        raia('r2', 200),
        no('a', 'tarefa', 100, 150),
        no('b', 'tarefa', 400, 170),
      ])
    );
    const [r1, r2, a, b] = ['r1', 'r2', 'a', 'b'].map((id) => caixa(f, id));
    expect(centroY(a)).not.toBe(centroY(b));
    expect(centroY(a)).toBeGreaterThanOrEqual(r1.y);
    expect(centroY(a)).toBeLessThan(r1.y + r1.h);
    expect(centroY(b)).toBeGreaterThanOrEqual(r2.y);
    expect(centroY(b)).toBeLessThan(r2.y + r2.h);
  });

  it('dois elementos da mesma linha não viram a mesma coluna', () => {
    const f = alinharAutomaticamente(fluxo([no('a', 'inicio', 0, 0), no('b', 'fim', 30, 0)]));
    expect(centroX(caixa(f, 'a'))).not.toBe(centroX(caixa(f, 'b')));
    expect(sobrepoe(caixa(f, 'a'), caixa(f, 'b'))).toBe(false);
  });

  it('a raia não fica mais baixa que o nome dela (escrito na vertical)', () => {
    const nome = 'Configurações Gerais GIA ANUAL - TO (DIF)';
    const longa = { ...raia('r1', 0, 600), data: { rotulo: nome } } as NoFluxo;
    const f = alinharAutomaticamente(fluxo([longa, no('a', 'tarefa', 100, 50)]));
    expect(caixa(f, 'r1').h).toBeGreaterThanOrEqual(nome.length * 8);
  });

  it('não mexe nas setas e devolve o mesmo fluxo quando não há elementos', () => {
    const vazio = fluxo([]);
    expect(alinharAutomaticamente(vazio)).toBe(vazio);
    const edges = [seta('a', 'b')];
    const f = alinharAutomaticamente({
      nodes: [no('a', 'tarefa', 0, 0), no('b', 'tarefa', 300, 8)],
      edges,
    });
    expect(f.edges).toBe(edges);
  });
});
