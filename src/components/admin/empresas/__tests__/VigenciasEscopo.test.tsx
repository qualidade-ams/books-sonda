import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { VigenciasEscopo } from '../VigenciasEscopo';
import type { VigenciaEscopoCadastro } from '@/types/bancosHorasCadastro';
import type { Catalogo } from '@/types/catalogo';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
    i18n: { language: 'pt-BR' },
  }),
}));
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

const autoria = { atualizadoEm: '2026-06-02T12:00:00Z', atualizadoPor: null };
const produto = (id: string, nome: string) => ({
  id,
  solucaoId: 's1',
  codigo: id,
  nome,
  descricao: null,
  ordem: 1,
  ativo: true,
  aClassificar: false,
  ...autoria,
});
const modulo = (id: string, produtoId: string, nome: string, ordem: number, ativo = true) => ({
  id,
  produtoId,
  nome,
  descricao: null,
  ordem,
  ativo,
  ...autoria,
});
const CATALOGO: Catalogo = {
  solucoes: [],
  produtos: [produto('ce', 'CE PLUS'), produto('gal', 'GALLERY'), produto('ven', 'VENDOR')],
  modulos: [
    modulo('m2', 'ce', 'Drawback', 2),
    modulo('m1', 'ce', 'Câmbio', 1),
    modulo('m3', 'ce', 'Antigo', 3, false),
    modulo('v1', 'ven', 'Pedidos', 1),
  ],
};
const item = (
  id: string,
  produtoId: string,
  moduloId: string | null,
  inicio: string | null,
  fim: string | null,
  motivo: string | null = null
): VigenciaEscopoCadastro => ({ id, produtoId, moduloId, inicio, fim, motivo });

const BANCO = { id: 'b1', inicioVigencia: '2025-01-01' };
const e = (chave: string) => `empresasCadastro.edicaoBanco.${chave}`;

function renderizar(vigencias: VigenciaEscopoCadastro[]) {
  const onEncerrar = vi.fn(async () => undefined);
  const onNovaVigencia = vi.fn(async () => undefined);
  render(
    <VigenciasEscopo
      banco={{ ...BANCO, vigenciasEscopo: vigencias }}
      catalogo={CATALOGO}
      onEncerrar={onEncerrar}
      onNovaVigencia={onNovaVigencia}
    />
  );
  return { onEncerrar, onNovaVigencia };
}

describe('VigenciasEscopo', () => {
  const HISTORICO = [
    item('x1', 'gal', null, null, null),
    item('x2', 'ce', null, null, '2025-09-01', 'Saiu o Câmbio'),
    item('x3', 'ce', 'm2', '2025-10-01', null),
    item('x5', 'ven', 'v1', null, '2025-02-01'),
    item('x4', 'ven', 'v1', '2025-03-01', '2025-06-01', 'Fim do contrato'),
  ];

  it('lista cada período do item; sem início, vale desde o início do banco', () => {
    renderizar(HISTORICO);
    const lista = within(screen.getByRole('list', { name: e('vigenciasEscopo') }));
    expect(lista.getAllByRole('listitem')).toHaveLength(5);
    const gallery = lista.getByText(/GALLERY/).closest('li')!;
    expect(gallery).toHaveTextContent(e('todosModulos'));
    expect(gallery).toHaveTextContent(`${e('emDiante')} {"inicio":"01/2025"}`);
    const encerrado = lista.getByText(/Fim do contrato/).closest('li')!;
    expect(encerrado).toHaveTextContent('VENDOR');
    expect(encerrado).toHaveTextContent('Pedidos');
    expect(encerrado).toHaveTextContent(`${e('ate')} {"inicio":"03/2025","fim":"06/2025"}`);
  });

  it('encerrar só nos itens em aberto; nova vigência só no último período sem nada aberto', () => {
    renderizar(HISTORICO);
    expect(screen.getAllByRole('button', { name: new RegExp(e('encerrarItem')) })).toHaveLength(2);
    const reabrir = screen.getAllByRole('button', { name: new RegExp(e('reabrirItem')) });
    // CE PLUS inteiro encerrado não reabre: o Drawback está em aberto no banco
    expect(reabrir).toHaveLength(1);
    expect(reabrir[0].closest('li')).toHaveTextContent('Fim do contrato');
  });

  it('encerrar o módulo de um produto inteiro: escolhe o módulo, o último mês e o motivo', async () => {
    const { onEncerrar } = renderizar([item('x1', 'ce', null, null, null)]);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(e('encerrarItem')) }));
    const dialogo = within(screen.getByRole('alertdialog'));
    const confirmar = dialogo.getByRole('button', { name: e('encerrar') });
    fireEvent.change(dialogo.getByLabelText(new RegExp(e('motivoEncerrar'))), {
      target: { value: 'Câmbio saiu do contrato' },
    });
    expect(confirmar).toBeDisabled();
    await userEvent.click(dialogo.getByRole('combobox', { name: e('encerrarQual') }));
    // Produto inteiro e os módulos ativos, na ordem do catálogo
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      e('produtoInteiro'),
      'Câmbio',
      'Drawback',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Câmbio' }));
    fireEvent.change(dialogo.getByLabelText(new RegExp(e('ultimoMes'))), {
      target: { value: '2025-09' },
    });
    fireEvent.click(confirmar);
    await waitFor(() =>
      expect(onEncerrar).toHaveBeenCalledWith({
        bancoId: 'b1',
        produtoId: 'ce',
        moduloId: 'm1',
        ultimoMes: '2025-09-01',
        motivo: 'Câmbio saiu do contrato',
      })
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('o último mês não pode ser antes do início do item', () => {
    renderizar([item('x3', 'ce', 'm2', '2025-10-01', null)]);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(e('encerrarItem')) }));
    const dialogo = within(screen.getByRole('alertdialog'));
    expect(dialogo.queryByRole('combobox')).not.toBeInTheDocument();
    const mes = dialogo.getByLabelText(new RegExp(e('ultimoMes')));
    expect(mes).toHaveAttribute('min', '2025-10');
    fireEvent.change(dialogo.getByLabelText(new RegExp(e('motivoEncerrar'))), {
      target: { value: 'x' },
    });
    fireEvent.change(mes, { target: { value: '2025-09' } });
    expect(dialogo.getByRole('button', { name: e('encerrar') })).toBeDisabled();
    fireEvent.change(mes, { target: { value: '2025-10' } });
    expect(dialogo.getByRole('button', { name: e('encerrar') })).toBeEnabled();
  });

  it('nova vigência começa depois do fim do período anterior', async () => {
    const { onNovaVigencia } = renderizar(HISTORICO);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(e('reabrirItem')) }));
    const dialogo = within(screen.getByRole('alertdialog'));
    const mes = dialogo.getByLabelText(new RegExp(e('aPartirDe')));
    expect(mes).toHaveAttribute('min', '2025-07');
    const confirmar = dialogo.getByRole('button', { name: e('registrar') });
    fireEvent.change(mes, { target: { value: '2025-06' } });
    expect(confirmar).toBeDisabled();
    fireEvent.change(mes, { target: { value: '2026-01' } });
    fireEvent.click(confirmar);
    await waitFor(() =>
      expect(onNovaVigencia).toHaveBeenCalledWith({
        bancoId: 'b1',
        produtoId: 'ven',
        moduloId: 'v1',
        desde: '2026-01-01',
      })
    );
  });
});
