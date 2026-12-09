import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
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

const onFluxoChange = vi.fn();

function renderizar(extra: { semAvisoLeitura?: boolean; somenteLeitura?: boolean } = {}) {
  return render(
    <EditorFluxo
      somenteLeitura
      {...extra}
      processo={PROCESSO}
      processos={[PROCESSO]}
      cargos={[]}
      fluxo={FLUXO}
      onFluxoChange={onFluxoChange}
      onAlterarProcesso={vi.fn()}
      onAbrirProcesso={vi.fn()}
    />
  );
}

describe('EditorFluxo', () => {
  it('em só leitura, um clique no elemento abre as propriedades dele, mesmo sem guardar mudanças', () => {
    const { container } = render(
      <EditorFluxo
        somenteLeitura
        processo={PROCESSO}
        processos={[PROCESSO]}
        cargos={[]}
        fluxo={FLUXO}
        onFluxoChange={() => {}}
        onAlterarProcesso={vi.fn()}
        onAbrirProcesso={vi.fn()}
      />
    );
    expect(screen.queryByText('Etapa selecionada')).toBeNull();
    fireEvent.click(container.querySelector('.react-flow__node[data-id="t1"]')!);
    expect(screen.getByText('Etapa selecionada')).toBeInTheDocument();
  });

  it('em só leitura, a barra de baixo tem só os botões de visualização', () => {
    renderizar();
    expect(screen.getByRole('button', { name: 'Aproximar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Afastar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajustar à tela' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Desfazer/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Alinhar automaticamente/ })).toBeNull();
  });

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

  it('somente leitura avisa como criar nova versão; no link público, sem esse aviso', () => {
    const { unmount } = renderizar();
    expect(screen.getByText(/somente leitura/)).toBeInTheDocument();
    unmount();
    renderizar({ semAvisoLeitura: true });
    expect(screen.queryByText(/somente leitura/)).toBeNull();
  });

  // Um bloco animado em volta (transform) prendia o "fixed inset-0" no tamanho do bloco
  it('em tela cheia vai para o body, fora de qualquer bloco da página, com os tokens do DS', () => {
    const { container } = renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Tela cheia/ }));

    const tela = document.body.querySelector(':scope > [data-ds="v2"] .fixed.inset-0');
    expect(tela).not.toBeNull();
    expect(container.contains(tela)).toBe(false);
    expect(screen.getByRole('button', { name: /Sair da tela cheia/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sair da tela cheia/ }));
    expect(document.body.querySelector(':scope > [data-ds="v2"] .fixed.inset-0')).toBeNull();
    expect(container.querySelector('.react-flow')).not.toBeNull();
  });

  it('na edição, alinhar automaticamente aplica no fluxo; em só leitura o botão não aparece', () => {
    const { unmount } = renderizar();
    expect(screen.queryByRole('button', { name: /Alinhar automaticamente/ })).toBeNull();
    unmount();

    onFluxoChange.mockClear();
    renderizar({ somenteLeitura: false });
    fireEvent.click(screen.getByRole('button', { name: /Alinhar automaticamente/ }));
    expect(onFluxoChange).toHaveBeenCalled();
  });

  it('botão de atalhos abre a lista; em só leitura mostra só os de navegação', async () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Atalhos de teclado' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Atalhos de teclado' });
    expect(within(dialogo).getByText(/Aproximar ou afastar/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/Sair da tela cheia/)).toBeInTheDocument();
    expect(within(dialogo).getByText('Clique no elemento')).toBeInTheDocument();
    expect(within(dialogo).queryByText('Espaço')).toBeNull();
    expect(within(dialogo).queryByText('Desfazer')).toBeNull();
  });

  it('na edição a lista tem também os atalhos de edição; a tecla ? abre a lista', async () => {
    renderizar({ somenteLeitura: false });
    fireEvent.keyDown(window, { key: '?' });
    const dialogo = await screen.findByRole('dialog', { name: 'Atalhos de teclado' });
    expect(within(dialogo).getByText('Desfazer')).toBeInTheDocument();
    expect(within(dialogo).getByText(/Excluir o selecionado/)).toBeInTheDocument();
  });
});
