import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { EdicaoBook } from '../EdicaoBook';
import type { EmpresaDetalhe } from '@/types/empresas';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
  }),
}));
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

const COM_AMS = [
  {
    id: 'es1',
    solucaoId: 's1',
    codigo: 'COMEX',
    nome: 'COMEX',
    temAms: true,
    emProjeto: false,
    justificativaProjeto: null,
  },
];
const EMPRESA = {
  id: 'e1',
  nomeAbreviado: 'ALFA',
  tipoCobranca: 'banco_horas',
  solucoes: COM_AMS,
  book: {
    tipoBook: 'qualidade',
    templatePadrao: 'portugues',
    linkSharepoint: 'https://sharepoint.com/alfa',
    bookPersonalizado: true,
    bookAnexo: false,
    consolidadora: null,
    metaSlaPercentual: 95,
    quantidadeMinimaChamadosSla: null,
  },
} as unknown as EmpresaDetalhe;

const TEMPLATES = [
  { valor: 'portugues', rotulo: 'Português' },
  { valor: 'ingles', rotulo: 'Inglês' },
];
const CONSOLIDADORAS = [{ id: 'e2', nomeAbreviado: 'BETA' }];

function renderizar(props: Partial<React.ComponentProps<typeof EdicaoBook>> = {}) {
  const onSalvar = vi.fn(async () => undefined);
  const onFechar = vi.fn();
  render(
    <EdicaoBook
      empresa={EMPRESA}
      templates={TEMPLATES}
      consolidadoras={CONSOLIDADORAS}
      onFechar={onFechar}
      onSalvar={onSalvar}
      {...props}
    />
  );
  return { onSalvar, onFechar };
}
const radio = (nome: string) => screen.getByRole('radio', { name: nome });
const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'ds.formulario.salvar' }));

describe('EdicaoBook', () => {
  it('grava cobrança, Book de Qualidade, consolidadora e SLA', async () => {
    const { onSalvar } = renderizar();
    fireEvent.click(radio('empresasCadastro.book.cobranca.ticket'));
    fireEvent.click(screen.getByRole('switch', { name: 'empresasCadastro.book.anexo' }));
    await userEvent.click(
      screen.getByRole('combobox', { name: 'empresasCadastro.book.consolidadora' })
    );
    await userEvent.click(screen.getByRole('option', { name: 'BETA' }));
    fireEvent.change(screen.getByLabelText('empresasCadastro.edicaoBook.minimoSla'), {
      target: { value: '10' },
    });

    salvar();
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith({
        tipoCobranca: 'ticket',
        tipoBook: 'qualidade',
        templatePadrao: 'portugues',
        linkSharepoint: 'https://sharepoint.com/alfa',
        bookPersonalizado: true,
        bookAnexo: true,
        consolidadoraId: 'e2',
        metaSlaPercentual: 95,
        quantidadeMinimaChamadosSla: 10,
      })
    );
  });

  it('"Não tem Book" limpa template, SharePoint e as opções de Qualidade', async () => {
    const { onSalvar } = renderizar();
    fireEvent.click(radio('empresasCadastro.book.tipo.nao_tem_book'));
    expect(screen.queryByLabelText(/empresasCadastro.book.linkSharepoint/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'empresasCadastro.book.personalizado' })
    ).not.toBeInTheDocument();
    salvar();
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(
        expect.objectContaining({
          tipoBook: 'nao_tem_book',
          templatePadrao: null,
          linkSharepoint: null,
          bookPersonalizado: false,
          bookAnexo: false,
          consolidadoraId: null,
        })
      )
    );
  });

  it('com Book: template e SharePoint válidos; meta de SLA de 0 a 100', () => {
    const { onSalvar } = renderizar({
      empresa: {
        ...EMPRESA,
        book: { ...EMPRESA.book, tipoBook: 'outros', templatePadrao: null, linkSharepoint: null },
      },
    });
    fireEvent.change(screen.getByLabelText('empresasCadastro.edicaoBook.metaSla'), {
      target: { value: '120' },
    });
    salvar();
    expect(screen.getByText('empresasCadastro.edicaoBook.templateVazio')).toBeInTheDocument();
    expect(screen.getByText('empresasCadastro.edicaoBook.sharepointInvalido')).toBeInTheDocument();
    expect(screen.getByText('empresasCadastro.edicaoBook.metaInvalida')).toBeInTheDocument();
    expect(onSalvar).not.toHaveBeenCalled();
  });

  it('sem AMS em nenhuma solução, não há o que editar', () => {
    renderizar({
      empresa: { ...EMPRESA, solucoes: [{ ...COM_AMS[0], temAms: false }] },
    });
    expect(screen.getByText('empresasCadastro.edicaoBook.semAms')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ds.formulario.salvar' })).not.toBeInTheDocument();
  });

  it('erro ao salvar mantém a tela aberta', async () => {
    const onSalvar = vi.fn(async () => {
      throw new Error('falhou');
    });
    const { onFechar } = renderizar({ onSalvar });
    salvar();
    await waitFor(() => expect(onSalvar).toHaveBeenCalled());
    expect(onFechar).not.toHaveBeenCalled();
  });
});
