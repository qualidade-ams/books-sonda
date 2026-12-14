import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { HistoricoSolucoes } from '../HistoricoSolucoes';
import type { PeriodoSolucao } from '@/types/empresas';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
    i18n: { language: 'pt-BR' },
  }),
}));
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;

const h = (chave: string) => `empresasCadastro.historicoSolucoes.${chave}`;

const PERIODOS: PeriodoSolucao[] = [
  {
    id: 'es-comex',
    solucaoId: 's1',
    codigo: 'COMEX',
    nome: 'COMEX',
    dataInicio: '2026-01-01',
    dataCancelamento: null,
    motivoCancelamento: null,
  },
  {
    id: 'es-comex-antiga',
    solucaoId: 's1',
    codigo: 'COMEX',
    nome: 'COMEX',
    dataInicio: '2024-01-01',
    dataCancelamento: '2025-06-30',
    motivoCancelamento: 'Contrato encerrado',
  },
];

function renderizar(podeEditar = true) {
  const onSalvar = vi.fn().mockResolvedValue(undefined);
  render(
    <HistoricoSolucoes
      empresa={{ nomeAbreviado: 'ALFA', periodosSolucoes: PERIODOS }}
      podeEditar={podeEditar}
      onFechar={vi.fn()}
      onSalvar={onSalvar}
    />
  );
  return { onSalvar };
}

const linhas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe('HistoricoSolucoes', () => {
  it('lista os períodos, com o aberto marcado como contratado', () => {
    renderizar();
    const [aberto, antigo] = linhas();
    expect(within(aberto).getByText('01/01/2026')).toBeInTheDocument();
    expect(within(aberto).getByText(h('contratada'))).toBeInTheDocument();
    expect(within(antigo).getByText('01/01/2024')).toBeInTheDocument();
    expect(within(antigo).getByText('30/06/2025')).toBeInTheDocument();
    expect(within(antigo).getByText('Contrato encerrado')).toBeInTheDocument();
  });

  it('período cancelado: corrige data e motivo do cancelamento', async () => {
    const { onSalvar } = renderizar();
    fireEvent.click(within(linhas()[1]).getByRole('button'));

    fireEvent.change(screen.getByLabelText(h('cancelamento')), {
      target: { value: '2025-05-31' },
    });
    fireEvent.change(screen.getByLabelText(h('motivo')), { target: { value: 'Distrato' } });
    fireEvent.click(screen.getByRole('button', { name: 'ds.formulario.salvar' }));

    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(PERIODOS[1], {
        dataInicio: '2024-01-01',
        dataCancelamento: '2025-05-31',
        motivo: 'Distrato',
      })
    );
  });

  it('período aberto: só a data de início, e diz onde se cancela', async () => {
    const { onSalvar } = renderizar();
    fireEvent.click(within(linhas()[0]).getByRole('button'));

    expect(screen.queryByLabelText(h('cancelamento'))).not.toBeInTheDocument();
    expect(screen.getByText(h('cancelarNaTelaAtual'))).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(h('inicio')), { target: { value: '2025-11-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'ds.formulario.salvar' }));

    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(PERIODOS[0], {
        dataInicio: '2025-11-01',
        dataCancelamento: null,
        motivo: null,
      })
    );
  });

  it('sem permissão de edição: só leitura', () => {
    renderizar(false);
    for (const linha of linhas()) expect(within(linha).queryByRole('button')).toBeNull();
  });
});
