import { describe, it, expect } from 'vitest';
import type { FluxoProcesso, NoFluxo } from '@/types/fluxosProcessos';
import { BADGE_STATUS, fluxoParaGravar, mesmoFluxo, ordenarEtapas } from '../utils';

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

describe('ordenarEtapas', () => {
  const no = (id: string, type: string, rotulo = ''): NoFluxo =>
    ({ id, type, position: { x: 0, y: 0 }, data: { rotulo } }) as NoFluxo;
  const liga = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });

  it('decisão inclusiva com nome é etapa de decisão; gateway sem nome (junção) não é etapa', () => {
    const nodes = [
      no('i1', 'inicio'),
      no('o1', 'inclusivo', 'Compensação?'),
      no('t1', 'tarefa', 'Selecionar tabela'),
      no('g1', 'decisao'),
      no('o2', 'inclusivo'),
      no('t2', 'tarefa', 'Calcular'),
      no('f1', 'fim'),
    ];
    const edges = [
      liga('i1', 'o1'),
      liga('o1', 't1'),
      liga('t1', 'g1'),
      liga('g1', 'o2'),
      liga('o2', 't2'),
      liga('t2', 'f1'),
    ];
    expect(ordenarEtapas(nodes, edges).map((n) => n.id)).toEqual(['o1', 't1', 't2']);
  });
});

describe('BADGE_STATUS', () => {
  it('usa os tons do design system novo para cada status', () => {
    expect(BADGE_STATUS.publicado).toMatchObject({ rotulo: 'Publicado', tom: 'success' });
    expect(BADGE_STATUS.em_revisao).toMatchObject({ rotulo: 'Em revisão', tom: 'warning' });
    expect(BADGE_STATUS.rascunho).toMatchObject({ rotulo: 'Rascunho', tom: 'neutral' });
  });
});
