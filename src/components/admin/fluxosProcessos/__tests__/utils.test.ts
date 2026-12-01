import { describe, it, expect } from 'vitest';
import type { FluxoProcesso } from '@/types/fluxosProcessos';
import { fluxoParaGravar, mesmoFluxo } from '../utils';

const base: FluxoProcesso = {
  nodes: [
    {
      id: 'r1',
      type: 'raia',
      position: { x: 0, y: 0 },
      width: 1000,
      height: 200,
      zIndex: -1,
      draggable: false,
      data: { rotulo: 'Analista', cargoId: 'c1' },
    },
    { id: 't1', type: 'tarefa', position: { x: 10, y: 20 }, data: { rotulo: 'Etapa' } },
  ],
  edges: [{ id: 'e1', source: 'r1', target: 't1', label: 'Sim' }],
};

const comEstadoDeTela = (): FluxoProcesso => ({
  nodes: base.nodes.map((n) => ({
    ...n,
    selected: true,
    dragging: false,
    resizing: false,
    measured: { width: 160, height: 72 },
  })),
  edges: base.edges.map((e) => ({ ...e, selected: true })),
});

describe('fluxoParaGravar', () => {
  it('tira seleção, arrasto e medidas do React Flow e mantém o resto (inclusive o tamanho da raia)', () => {
    expect(fluxoParaGravar(comEstadoDeTela())).toEqual(base);
  });
});

describe('mesmoFluxo', () => {
  it('só seleção ou medida não conta como alteração', () => {
    expect(mesmoFluxo(base, comEstadoDeTela())).toBe(true);
  });

  it('posição, rótulo ou aresta diferente conta', () => {
    const movido = {
      ...base,
      nodes: [base.nodes[0], { ...base.nodes[1], position: { x: 11, y: 20 } }],
    };
    expect(mesmoFluxo(base, movido)).toBe(false);
    expect(mesmoFluxo(base, { ...base, edges: [] })).toBe(false);
  });
});
