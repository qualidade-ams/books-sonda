import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import type { NoFluxo } from '@/types/fluxosProcessos';
import { TIPOS_NO } from '../NosBpmn';
import { ROTULO_TIPO } from '../utils';
import { caixaDoNo } from '../alinhamento';

describe('nó de decisão inclusiva (OU)', () => {
  it('está registrado no editor com rótulo próprio', () => {
    expect(TIPOS_NO.inclusivo).toBeDefined();
    expect(ROTULO_TIPO.inclusivo).toBe('Decisão (inclusiva)');
  });

  it('tem o tamanho dos outros losangos enquanto não foi medido', () => {
    const no = {
      id: 'o1',
      type: 'inclusivo',
      position: { x: 10, y: 20 },
      data: { rotulo: '' },
    } as NoFluxo;
    expect(caixaDoNo(no)).toEqual({ id: 'o1', x: 10, y: 20, w: 56, h: 56 });
  });

  it('mostra o nome do nó', () => {
    const Inclusivo = TIPOS_NO.inclusivo as React.ComponentType<NodeProps<NoFluxo>>;
    const props = {
      id: 'o1',
      type: 'inclusivo',
      data: { rotulo: 'Compensação?' },
      selected: false,
    } as unknown as NodeProps<NoFluxo>;
    const { getByText } = render(
      <ReactFlowProvider>
        <Inclusivo {...props} />
      </ReactFlowProvider>
    );
    expect(getByText('Compensação?')).toBeInTheDocument();
  });
});
