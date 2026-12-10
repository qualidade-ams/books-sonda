import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { GrupoArvore, Processo } from '@/types/fluxosProcessos';
import { ArvoreProcessos, todasAsPastas } from '../ArvoreProcessos';

const GRUPOS: GrupoArvore[] = [
  {
    id: 'raiz',
    nome: 'Sonda - Sustentação',
    filhos: [
      { id: 'op', nome: 'Operação', filhos: [{ id: 'fin', nome: 'Financeiro', filhos: [] }] },
    ],
  },
];
const processo = (id: string, nome: string, grupoId: string) =>
  ({ id, codigo: '', nome, grupoId, status: 'publicado', versao: '1.0' }) as Processo;
const PROCESSOS = [
  processo('p1', 'Escalation', 'op'),
  processo('p2', '10 Reembolso', 'fin'),
  processo('p3', '2 Aprovação', 'fin'),
];

/** dataTransfer mínimo: o jsdom não cria um no arrasto */
function transferencia() {
  const dados: Record<string, string> = {};
  return {
    setData: (tipo: string, valor: string) => (dados[tipo] = valor),
    getData: (tipo: string) => dados[tipo] ?? '',
    get types() {
      return Object.keys(dados);
    },
    effectAllowed: '',
    dropEffect: '',
  };
}

function renderizar(extra: Partial<Parameters<typeof ArvoreProcessos>[0]> = {}) {
  const props = {
    grupos: GRUPOS,
    processos: PROCESSOS,
    selecionadoId: null,
    busca: '',
    onSelecionar: vi.fn(),
    ...extra,
  };
  render(<ArvoreProcessos {...props} />);
  return props;
}

describe('ArvoreProcessos', () => {
  it('clicar no nome da pasta a seleciona; a seta expande e recolhe', () => {
    const onSelecionarPasta = vi.fn();
    renderizar({ onSelecionarPasta, pastaSelecionadaId: 'op' });
    expect(screen.getByRole('button', { name: 'Operação' })).toHaveAttribute(
      'aria-current',
      'true'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Financeiro' }));
    expect(onSelecionarPasta).toHaveBeenCalledWith('fin');

    fireEvent.click(screen.getByRole('button', { name: 'Recolher Operação' }));
    expect(screen.queryByRole('button', { name: 'Financeiro' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expandir Operação' }));
    expect(screen.getByRole('button', { name: 'Financeiro' })).toBeInTheDocument();
  });

  it('sem seleção de pasta (link público), clicar no nome só expande e recolhe', () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Operação' }));
    expect(screen.queryByRole('button', { name: 'Financeiro' })).toBeNull();
  });

  it('arrastar o processo para outra pasta move; para a mesma pasta, não', () => {
    const onMover = vi.fn();
    renderizar({ onMover });
    const dt = transferencia();
    const escalation = screen.getByRole('button', { name: /Escalation/ });
    expect(escalation).toHaveAttribute('draggable', 'true');

    fireEvent.dragStart(escalation, { dataTransfer: dt });
    fireEvent.dragOver(screen.getByRole('button', { name: 'Financeiro' }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: 'Financeiro' }), { dataTransfer: dt });
    expect(onMover).toHaveBeenCalledWith('p1', 'fin');

    onMover.mockClear();
    fireEvent.dragStart(escalation, { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: 'Operação' }), { dataTransfer: dt });
    expect(onMover).not.toHaveBeenCalled();
  });

  it('sem permissão de mover, o processo não é arrastável', () => {
    renderizar();
    expect(screen.getByRole('button', { name: /Escalation/ })).not.toHaveAttribute(
      'draggable',
      'true'
    );
  });

  it('renomear a pasta: Enter grava o nome novo, Esc desiste', () => {
    const onRenomearPasta = vi.fn();
    renderizar({ onRenomearPasta, onSelecionarPasta: vi.fn() });

    fireEvent.click(screen.getByRole('button', { name: 'Renomear Operação' }));
    let campo = screen.getByRole('textbox', { name: 'Nome da pasta' });
    expect(campo).toHaveValue('Operação');
    fireEvent.change(campo, { target: { value: 'Op. Fiscal' } });
    fireEvent.keyDown(campo, { key: 'Escape' });
    expect(onRenomearPasta).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: 'Nome da pasta' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Renomear Operação' }));
    campo = screen.getByRole('textbox', { name: 'Nome da pasta' });
    fireEvent.change(campo, { target: { value: '  Op. Fiscal ' } });
    fireEvent.keyDown(campo, { key: 'Enter' });
    expect(onRenomearPasta).toHaveBeenCalledWith('op', 'Op. Fiscal');
  });

  it('ordenar a pasta de A a Z, com os números em ordem natural', () => {
    const onReordenar = vi.fn();
    renderizar({ onReordenar, onSelecionarPasta: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Ordenar Financeiro de A a Z' }));
    expect(onReordenar).toHaveBeenCalledWith('fin', ['p3', 'p2']);
    // Pasta com um processo só não tem o que ordenar
    expect(screen.queryByRole('button', { name: 'Ordenar Operação de A a Z' })).toBeNull();
  });

  it('soltar um processo sobre outro o coloca antes dele, na mesma pasta ou vindo de outra', () => {
    const onMover = vi.fn();
    const onReordenar = vi.fn();
    renderizar({ onMover, onReordenar });
    const dt = transferencia();

    fireEvent.dragStart(screen.getByRole('button', { name: /Aprovação/ }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: /Reembolso/ }), { dataTransfer: dt });
    expect(onReordenar).toHaveBeenCalledWith('fin', ['p3', 'p2']);
    expect(onMover).not.toHaveBeenCalled();

    fireEvent.dragStart(screen.getByRole('button', { name: /Escalation/ }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: /Aprovação/ }), { dataTransfer: dt });
    expect(onMover).toHaveBeenCalledWith('p1', 'fin', ['p2', 'p1', 'p3']);
  });

  it('sem permissão de editar, não há renomear nem ordenar', () => {
    renderizar();
    expect(screen.queryByRole('button', { name: /Renomear/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ordenar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Nova pasta/ })).toBeNull();
  });

  it('cria uma pasta dentro de outra: Enter grava, Esc desiste', () => {
    const onCriarPasta = vi.fn();
    renderizar({ onCriarPasta, onSelecionarPasta: vi.fn() });

    fireEvent.click(screen.getByRole('button', { name: 'Nova pasta em Operação' }));
    let campo = screen.getByRole('textbox', { name: 'Nome da nova pasta' });
    fireEvent.change(campo, { target: { value: 'Chamados' } });
    fireEvent.keyDown(campo, { key: 'Escape' });
    expect(onCriarPasta).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: 'Nome da nova pasta' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Nova pasta em Operação' }));
    campo = screen.getByRole('textbox', { name: 'Nome da nova pasta' });
    fireEvent.change(campo, { target: { value: ' Chamados ' } });
    fireEvent.keyDown(campo, { key: 'Enter' });
    expect(onCriarPasta).toHaveBeenCalledWith('op', 'Chamados');
  });

  it('dois cliques no processo abrem a edição', () => {
    const onEditarProcesso = vi.fn();
    renderizar({ onEditarProcesso });
    fireEvent.doubleClick(screen.getByRole('button', { name: /Reembolso/ }));
    expect(onEditarProcesso).toHaveBeenCalledWith('p2');
  });

  it('o nome completo do processo aparece ao passar o mouse', () => {
    renderizar({ onMover: vi.fn() });
    expect(screen.getByRole('button', { name: /Reembolso/ })).toHaveAttribute(
      'title',
      '10 Reembolso'
    );
  });

  it('arrastar uma pasta sobre outra do mesmo nível a põe antes dela', () => {
    const onReordenarPastas = vi.fn();
    const onMover = vi.fn();
    render(
      <ArvoreProcessos
        grupos={[
          {
            id: 'raiz',
            nome: 'Raiz',
            filhos: [
              { id: 'a', nome: 'Alfa', filhos: [] },
              { id: 'b', nome: 'Beta', filhos: [] },
              { id: 'c', nome: 'Gama', filhos: [] },
            ],
          },
        ]}
        processos={[]}
        selecionadoId={null}
        busca=""
        onSelecionar={vi.fn()}
        onSelecionarPasta={vi.fn()}
        onMover={onMover}
        onReordenarPastas={onReordenarPastas}
      />
    );
    const dt = transferencia();
    fireEvent.dragStart(screen.getByRole('button', { name: 'Gama' }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: 'Alfa' }), { dataTransfer: dt });
    expect(onReordenarPastas).toHaveBeenCalledWith(['c', 'a', 'b']);
    expect(onMover).not.toHaveBeenCalled();

    // Pasta de outro nível não troca de lugar com ela
    onReordenarPastas.mockClear();
    fireEvent.dragStart(screen.getByRole('button', { name: 'Beta' }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: 'Raiz' }), { dataTransfer: dt });
    expect(onReordenarPastas).not.toHaveBeenCalled();
  });

  it('todasAsPastas lista todas as pastas, do topo às subpastas, com o nível', () => {
    expect(todasAsPastas(GRUPOS)).toEqual([
      { id: 'raiz', nome: 'Sonda - Sustentação', nivel: 0 },
      { id: 'op', nome: 'Operação', nivel: 1 },
      { id: 'fin', nome: 'Financeiro', nivel: 2 },
    ]);
  });
});
