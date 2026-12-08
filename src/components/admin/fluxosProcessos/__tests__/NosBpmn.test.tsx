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

describe('nó de tarefa', () => {
  it('não mostra aviso de RACI nem contagem de anexos, só o nome', () => {
    const Tarefa = TIPOS_NO.tarefa as React.ComponentType<NodeProps<NoFluxo>>;
    const props = {
      id: 't1',
      type: 'tarefa',
      data: {
        rotulo: 'Clicar em Novo',
        doc: {
          descricao: '',
          raci: {},
          prazo: '',
          entradas: [],
          saidas: [],
          sistemas: [],
          anexos: [{ id: 'a1', nome: 'manual.pdf', tamanho: '1 KB' }],
        },
      },
      selected: false,
    } as unknown as NodeProps<NoFluxo>;
    const { getByText, container } = render(
      <ReactFlowProvider>
        <Tarefa {...props} />
      </ReactFlowProvider>
    );
    expect(getByText('Clicar em Novo')).toBeInTheDocument();
    expect(container.querySelector('[title="Sem Responsável"]')).toBeNull();
    expect(container.textContent).not.toContain('1');
  });
});
