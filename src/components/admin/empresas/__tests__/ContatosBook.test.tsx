import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AbaContatos } from '../AbaContatos';
import { AbaBook } from '../AbaBook';
import type { BookEmpresa, Contato } from '@/types/empresas';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
  }),
}));

const CONTATOS: Contato[] = [
  {
    id: 'c1',
    nome: 'Pessoa A',
    email: 'a@cliente.com',
    finalidade: 'Book',
    principal: true,
    ativo: true,
  },
  {
    id: 'c2',
    nome: 'Pessoa B',
    email: 'b@cliente.com',
    finalidade: 'Saldo Parcial',
    principal: false,
    ativo: false,
  },
];
const BOOK: BookEmpresa = {
  tipoBook: 'qualidade',
  templatePadrao: 't-123',
  linkSharepoint: 'https://sharepoint.com/alfa',
  bookPersonalizado: false,
  bookAnexo: true,
  consolidadora: { id: 'e2', nomeAbreviado: 'BETA' },
  metaSlaPercentual: 95,
  quantidadeMinimaChamadosSla: null,
};
const renderizar = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <TooltipProvider>{ui}</TooltipProvider>
    </MemoryRouter>
  );

describe('AbaContatos', () => {
  it('lista os contatos, com o principal e a situação; o atalho para o Cadastro de Clientes só para quem edita', () => {
    const { unmount } = renderizar(<AbaContatos contatos={CONTATOS} podeEditar />);
    const lista = within(screen.getByRole('list', { name: 'empresasCadastro.contatos.titulo' }));
    expect(lista.getByLabelText('empresasCadastro.contatos.principal')).toBeInTheDocument();
    expect(lista.getByText('b@cliente.com')).toBeInTheDocument();
    expect(lista.getByText('fase3Comum.inativo')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'empresasCadastro.contatos.editarEmClientes' })
    ).toHaveAttribute('href', '/admin/clientes');
    unmount();
    renderizar(<AbaContatos contatos={[]} podeEditar={false} />);
    expect(screen.getByText('empresasCadastro.contatos.nenhum')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('AbaBook', () => {
  it('Book de Qualidade: cobrança, template pelo nome, SharePoint, opções e SLA', () => {
    renderizar(
      <AbaBook
        book={BOOK}
        tipoCobranca="ticket"
        temAms
        nomeTemplate="Template Samarco"
        podeEditar={false}
        onEditar={vi.fn()}
      />
    );
    expect(screen.getByText('empresasCadastro.book.cobranca.ticket')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('empresasCadastro.book.tipo.qualidade')).toBeInTheDocument();
    expect(screen.getByText('Template Samarco')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://sharepoint.com/alfa' })).toHaveAttribute(
      'href',
      'https://sharepoint.com/alfa'
    );
    expect(screen.getByText('BETA')).toBeInTheDocument();
    expect(screen.getByText('95%')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('sem AMS, não há Book; sem Book, nem template nem opções; quem edita abre a edição', () => {
    const { unmount } = renderizar(
      <AbaBook
        book={BOOK}
        tipoCobranca="banco_horas"
        temAms={false}
        podeEditar={false}
        onEditar={vi.fn()}
      />
    );
    expect(screen.getAllByText('empresasCadastro.book.semAms')).toHaveLength(2);
    expect(screen.queryByText('empresasCadastro.book.templatePadrao')).not.toBeInTheDocument();
    unmount();
    const onEditar = vi.fn();
    renderizar(
      <AbaBook
        book={{ ...BOOK, tipoBook: 'nao_tem_book' }}
        tipoCobranca="banco_horas"
        temAms
        podeEditar
        onEditar={onEditar}
      />
    );
    expect(screen.queryByText('empresasCadastro.book.linkSharepoint')).not.toBeInTheDocument();
    expect(screen.queryByText('empresasCadastro.book.consolidadora')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'empresasCadastro.book.editar' }));
    expect(onEditar).toHaveBeenCalled();
  });
});
