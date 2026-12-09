import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FluxoProcesso, Processo } from '@/types/fluxosProcessos';
import { EditorFluxo } from '../EditorFluxo';

const PROCESSO = {
  id: 'p1',
  codigo: '1.1',
  nome: 'Processo de teste',
  grupoId: 'g1',
  status: 'publicado',
  versao: '1.0',
  donoCargoId: '',
  objetivo: '',
  escopo: '',
  gatilho: '',
  indicadores: [],
  regras: [],
  atualizadoEm: '2026-12-08T10:00:00+00:00',
  atualizadoPor: null,
} as Processo;

const FLUXO: FluxoProcesso = {
  nodes: [
    {
      id: 't1',
      type: 'tarefa',
      position: { x: 0, y: 0 },
      data: {
        rotulo: 'Etapa',
        doc: {
          descricao: '',
          raci: {},
          prazo: '',
          entradas: [],
          saidas: [],
          sistemas: [],
          anexos: [],
        },
      },
    },
  ],
  edges: [],
} as FluxoProcesso;

function renderizar() {
  return render(
    <EditorFluxo
      processo={PROCESSO}
      processos={[PROCESSO]}
      cargos={[]}
      fluxo={FLUXO}
      somenteLeitura
      onFluxoChange={vi.fn()}
      onAlterarProcesso={vi.fn()}
      onAbrirProcesso={vi.fn()}
    />
  );
}

describe('EditorFluxo', () => {
  it('abre com o minimapa minimizado', () => {
    const { container } = renderizar();
    expect(container.querySelector('.react-flow__minimap')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mostrar minimapa' })).toBeInTheDocument();
  });

  it('mostra o minimapa ao clicar em Mostrar minimapa', () => {
    const { container } = renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar minimapa' }));
    expect(container.querySelector('.react-flow__minimap')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Minimizar minimapa' })).toBeInTheDocument();
  });

  it('não mostra o texto "React Flow" no canto do diagrama', () => {
    const { container } = renderizar();
    expect(container.querySelector('.react-flow__attribution')).toBeNull();
    expect(screen.queryByText('React Flow')).toBeNull();
  });
});
