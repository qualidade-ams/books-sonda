import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { GrupoArvore, Processo } from '@/types/fluxosProcessos';
import { EditarProcessoDialog } from '../EditarProcessoDialog';

const GRUPOS = [
  { id: 'g1', nome: 'Sonda - Sustentação', filhos: [{ id: 'g2', nome: 'Chamados', filhos: [] }] },
] as GrupoArvore[];
const processo = (campos: Partial<Processo>) =>
  ({
    id: 'p1',
    codigo: '04.',
    nome: 'Chamado com IC',
    grupoId: 'g1',
    status: 'rascunho',
    versao: '0.1',
    donoCargoId: '',
    ...campos,
  }) as Processo;
const OUTRO = processo({ id: 'p2', codigo: '05', nome: 'Chamado Ciclo' });

function montar(extra: Partial<Parameters<typeof EditarProcessoDialog>[0]> = {}) {
  const props = {
    processo: processo({}),
    grupos: GRUPOS,
    cargos: [{ id: 'c1', nome: 'Analista' }],
    processos: [processo({}), OUTRO],
    podeEditarDados: true,
    salvando: false,
    onFechar: vi.fn(),
    onSalvar: vi.fn(),
    ...extra,
  };
  render(<EditarProcessoDialog {...props} />);
  return { ...props, dialogo: screen.getByRole('dialog', { name: 'Editar processo' }) };
}

describe('EditarProcessoDialog', () => {
  it('abre com os dados do processo e salva o código e o nome sem espaços nas pontas', () => {
    const { dialogo, onSalvar } = montar();
    expect(within(dialogo).getByLabelText(/Código/)).toHaveValue('04.');
    fireEvent.change(within(dialogo).getByLabelText(/Código/), { target: { value: ' 04 ' } });
    fireEvent.change(within(dialogo).getByLabelText(/Nome/), {
      target: { value: 'Chamado com IC aberto ' },
    });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    expect(onSalvar).toHaveBeenCalledWith({
      codigo: '04',
      nome: 'Chamado com IC aberto',
      grupoId: 'g1',
      donoCargoId: '',
    });
  });

  it('não deixa repetir o código de outro processo nem deixar código ou nome vazios', () => {
    const { dialogo, onSalvar } = montar();
    fireEvent.change(within(dialogo).getByLabelText(/Código/), { target: { value: '05' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    expect(
      within(dialogo).getByText('Já existe um processo com o código "05". Use outro código.')
    ).toBeInTheDocument();

    fireEvent.change(within(dialogo).getByLabelText(/Código/), { target: { value: ' ' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    expect(within(dialogo).getByText('Informe o código e o nome do processo.')).toBeInTheDocument();
    expect(onSalvar).not.toHaveBeenCalled();
  });

  it('publicado muda o código e a pasta; nome e dono pedem nova versão', () => {
    const { dialogo, onSalvar } = montar({
      processo: processo({ status: 'publicado', versao: '1.0' }),
      podeEditarDados: false,
    });
    expect(within(dialogo).getByLabelText(/Código/)).not.toBeDisabled();
    fireEvent.change(within(dialogo).getByLabelText(/Código/), { target: { value: '05' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    expect(onSalvar).not.toHaveBeenCalled();
    expect(
      within(dialogo).getByText(/Já existe um processo com o código "05"/)
    ).toBeInTheDocument();
    expect(within(dialogo).getByLabelText(/Nome/)).toBeDisabled();
    expect(within(dialogo).getByLabelText('Grupo')).not.toBeDisabled();
    expect(within(dialogo).getByText(/crie uma nova versão/)).toBeInTheDocument();
  });

  it('transformar em pasta pede confirmação antes', () => {
    const onTransformarEmPasta = vi.fn();
    const { dialogo } = montar({ onTransformarEmPasta });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Transformar em pasta' }));
    expect(onTransformarEmPasta).not.toHaveBeenCalled();
    expect(within(dialogo).getByText(/O fluxo deste rascunho será excluído/)).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, transformar' }));
    expect(onTransformarEmPasta).toHaveBeenCalled();
  });

  it('sem a ação, não oferece transformar em pasta', () => {
    const { dialogo } = montar();
    expect(within(dialogo).queryByRole('button', { name: 'Transformar em pasta' })).toBeNull();
  });
});
