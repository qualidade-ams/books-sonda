import { describe, expect, it } from 'vitest';
import type { NodeChange } from '@xyflow/react';
import type { NoFluxo } from '@/types/fluxosProcessos';
import { manterEncaixeAoSoltar } from '../alinhamento';

type Mudanca = NodeChange<NoFluxo>;

describe('manterEncaixeAoSoltar', () => {
  const encaixe = { id: 'a', x: 205, y: 133 };

  it('ao soltar, troca a posição presa à grade pela posição encaixada na guia', () => {
    const mudancas: Mudanca[] = [
      { id: 'a', type: 'position', position: { x: 210, y: 130 }, dragging: false },
    ];
    expect(manterEncaixeAoSoltar(mudancas, encaixe)).toEqual([
      { id: 'a', type: 'position', position: { x: 205, y: 133 }, dragging: false },
    ]);
  });

  it('não mexe enquanto o arrasto continua', () => {
    const mudancas: Mudanca[] = [
      { id: 'a', type: 'position', position: { x: 210, y: 130 }, dragging: true },
    ];
    expect(manterEncaixeAoSoltar(mudancas, encaixe)).toBe(mudancas);
  });

  it('não mexe em outro elemento nem quando não houve encaixe', () => {
    const mudancas: Mudanca[] = [
      { id: 'b', type: 'position', position: { x: 210, y: 130 }, dragging: false },
    ];
    expect(manterEncaixeAoSoltar(mudancas, encaixe)).toBe(mudancas);
    expect(manterEncaixeAoSoltar(mudancas, null)).toBe(mudancas);
  });
});
