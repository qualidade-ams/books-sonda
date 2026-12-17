import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { EdicaoIdentidade } from '../EdicaoIdentidade';
import type { EmpresaDetalhe } from '@/types/empresas';
import type { Solucao } from '@/types/catalogo';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
  }),
}));
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
// O Select do DS é do Radix, que usa APIs de ponteiro que o jsdom não tem
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

const SOLUCOES = [
  { id: 's1', codigo: 'COMEX', nome: 'Comércio Exterior', ordem: 1, ativo: true },
  { id: 's2', codigo: 'FISCAIS', nome: 'Soluções Fiscais', ordem: 2, ativo: true },
] as Solucao[];

const GRUPOS = [
  { id: 'g1', nome: 'Diretoria', descricao: null },
  { id: 'g2', nome: 'Financeiro', descricao: null },
];

const EMPRESA = {
  id: 'e1',
  nomeAbreviado: 'ALFA',
  nomeCompleto: 'ALFA INDÚSTRIA LTDA',
  grupoEmpresarial: null,
  status: 'ativo',
  vigenciaInicio: '2026-01-01',
  vigenciaFim: null,
  emailCs: 'cs@sonda.com',
  emailComercial: null,
  emailTm: null,
  observacao: null,
  taxaGallery: false,
  taxaFiscal: false,
  solucoes: [
    {
      id: 'es1',
      solucaoId: 's1',
      codigo: 'COMEX',
      nome: 'COMEX',
      temAms: true,
      emProjeto: false,
      justificativaProjeto: null,
    },
  ],
  grupos: [{ id: 'g1', nome: 'Diretoria', descricao: null }],
  anexos: [
    { id: 'a1', nome: 'contrato.pdf', tamanhoBytes: 1000, storagePath: 'empresas/e1/contrato.pdf' },
  ],
} as unknown as EmpresaDetalhe;

const chave = (nome: string) => screen.getByRole('switch', { name: nome });
const contratada = (solucao: string) =>
  chave(`empresasCadastro.edicao.contratadaDe {"solucao":"${solucao}"}`);
const salvar = (rotulo = 'ds.formulario.salvar') =>
  fireEvent.click(screen.getByRole('button', { name: rotulo }));

function renderizar(props: Partial<React.ComponentProps<typeof EdicaoIdentidade>> = {}) {
  const onSalvar = vi.fn(async () => undefined);
  const onFechar = vi.fn();
  const onAdicionarArquivos = vi.fn();
  const onRemoverPendente = vi.fn();
  render(
    <EdicaoIdentidade
      empresa={EMPRESA}
      solucoes={SOLUCOES}
      gruposDisponiveis={GRUPOS}
      anexosPendentes={[]}
      onAdicionarArquivos={onAdicionarArquivos}
      onRemoverPendente={onRemoverPendente}
      onFechar={onFechar}
      onSalvar={onSalvar}
      {...props}
    />
  );
  return { onSalvar, onFechar, onAdicionarArquivos, onRemoverPendente };
}

describe('EdicaoIdentidade', () => {
  it('nova empresa: grava os campos, as soluções contratadas e os grupos', async () => {
    const { onSalvar } = renderizar({ empresa: null });
    expect(screen.getByText('empresasCadastro.edicao.novaTitulo')).toBeInTheDocument();
    expect(screen.getByText('empresasCadastro.edicao.novaAviso')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/empresasCadastro.identidade.nomeCompleto/), {
      target: { value: 'beta comércio ltda' },
    });
    fireEvent.change(screen.getByLabelText(/empresasCadastro.identidade.nomeAbreviado/), {
      target: { value: 'beta' },
    });
    fireEvent.change(screen.getByLabelText(/empresasCadastro.identidade.emailCs/), {
      target: { value: ' CS@Sonda.com ' },
    });
    fireEvent.change(screen.getByLabelText('empresasCadastro.edicao.vigenciaInicio'), {
      target: { value: '2027-01-01' },
    });
    fireEvent.click(contratada('FISCAIS'));
    fireEvent.click(chave('empresasCadastro.edicao.taxaGalleryDe'));
    fireEvent.click(chave('empresasCadastro.edicao.taxaFiscalDe'));
    await userEvent.click(
      screen.getByRole('combobox', { name: 'empresasCadastro.edicao.adicionarGrupo' })
    );
    await userEvent.click(screen.getByRole('option', { name: 'Financeiro' }));

    salvar('empresasCadastro.edicao.criar');
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(
        {
          dados: {
            nomeCompleto: 'BETA COMÉRCIO LTDA',
            nomeAbreviado: 'BETA',
            grupoEmpresarial: null,
            emailCs: 'cs@sonda.com',
            emailComercial: null,
            emailTm: null,
            vigenciaInicio: '2027-01-01',
            vigenciaFim: null,
            observacao: null,
            taxaGallery: true,
            taxaFiscal: true,
          },
          solucoes: [{ codigo: 'FISCAIS', contratada: true }],
          grupos: ['g2'],
        },
        []
      )
    );
  });

  it('nova empresa: campos obrigatórios, e-mails, vigência e ao menos uma solução', () => {
    const { onSalvar } = renderizar({ empresa: null });
    salvar('empresasCadastro.edicao.criar');
    expect(screen.getByText('erros.empresas.nomeCompletoVazio')).toBeInTheDocument();
    expect(screen.getByText('erros.empresas.nomeAbreviadoVazio')).toBeInTheDocument();
    expect(screen.getByText('erros.empresas.emailCsVazio')).toBeInTheDocument();
    expect(screen.getByText('empresasCadastro.edicao.semSolucao')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/empresasCadastro.identidade.emailComercial/), {
      target: { value: 'sem-arroba' },
    });
    fireEvent.change(screen.getByLabelText('empresasCadastro.edicao.vigenciaInicio'), {
      target: { value: '2027-02-01' },
    });
    fireEvent.change(screen.getByLabelText('empresasCadastro.edicao.vigenciaFim'), {
      target: { value: '2027-01-01' },
    });
    expect(screen.getByText('empresasCadastro.edicao.emailInvalido')).toBeInTheDocument();
    expect(screen.getByText('empresasCadastro.edicao.fimAntesInicio')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'empresasCadastro.edicao.criar' })).toBeDisabled();
    expect(onSalvar).not.toHaveBeenCalled();
  });

  it('editar: só manda as soluções que mudaram; cancelar pede o motivo', async () => {
    const { onSalvar } = renderizar();
    expect(screen.getByText('empresasCadastro.edicao.editarTitulo')).toBeInTheDocument();

    fireEvent.click(contratada('COMEX'));
    const dialogo = screen.getByRole('alertdialog', {
      name: 'empresasCadastro.edicao.cancelarTitulo {"solucao":"COMEX"}',
    });
    fireEvent.change(within(dialogo).getByLabelText(/empresasCadastro.edicao.motivoCancelamento/), {
      target: { value: 'Fim do contrato' },
    });
    fireEvent.click(
      within(dialogo).getByRole('button', { name: 'empresasCadastro.edicao.cancelarSolucao' })
    );
    expect(
      screen.getByText('empresasCadastro.edicao.cancelaHoje {"motivo":"Fim do contrato"}')
    ).toBeInTheDocument();
    fireEvent.click(contratada('FISCAIS'));
    fireEvent.click(chave('empresasCadastro.edicao.taxaFiscalDe'));

    salvar();
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(
        expect.objectContaining({
          solucoes: [
            { codigo: 'COMEX', contratada: false, motivoCancelamento: 'Fim do contrato' },
            { codigo: 'FISCAIS', contratada: true },
          ],
          grupos: ['g1'],
        }),
        []
      )
    );
  });

  it('FISCAIS contratada pede a taxa FISCAL (e-docs), a GALLERY ou as duas', async () => {
    const { onSalvar } = renderizar();
    fireEvent.click(contratada('FISCAIS'));
    salvar();
    expect(screen.getByText('empresasCadastro.edicao.fiscaisSemTaxa')).toBeInTheDocument();
    expect(onSalvar).not.toHaveBeenCalled();

    fireEvent.click(chave('empresasCadastro.edicao.taxaFiscalDe'));
    expect(screen.queryByText('empresasCadastro.edicao.fiscaisSemTaxa')).not.toBeInTheDocument();
    salvar();
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(
        expect.objectContaining({
          dados: expect.objectContaining({ taxaFiscal: true, taxaGallery: false }),
        }),
        []
      )
    );
  });

  it('renomear avisa sobre o Book; tirar FISCAIS desliga as taxas FISCAL e GALLERY', async () => {
    const { onSalvar } = renderizar({
      empresa: {
        ...EMPRESA,
        taxaGallery: true,
        taxaFiscal: true,
        solucoes: [{ ...EMPRESA.solucoes[0], id: 'es2', solucaoId: 's2', codigo: 'FISCAIS' }],
      },
    });
    expect(screen.queryByText('empresasCadastro.edicao.renomeouAviso')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/empresasCadastro.identidade.nomeCompleto/), {
      target: { value: 'ALFA S.A.' },
    });
    expect(screen.getByText('empresasCadastro.edicao.renomeouAviso')).toBeInTheDocument();

    fireEvent.click(contratada('FISCAIS'));
    const dialogo = screen.getByRole('alertdialog');
    fireEvent.change(within(dialogo).getByLabelText(/empresasCadastro.edicao.motivoCancelamento/), {
      target: { value: 'Distrato' },
    });
    fireEvent.click(
      within(dialogo).getByRole('button', { name: 'empresasCadastro.edicao.cancelarSolucao' })
    );
    expect(
      screen.queryByRole('switch', { name: 'empresasCadastro.edicao.taxaGalleryDe' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'empresasCadastro.edicao.taxaFiscalDe' })
    ).not.toBeInTheDocument();
    salvar();
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(
        expect.objectContaining({
          dados: expect.objectContaining({
            nomeCompleto: 'ALFA S.A.',
            taxaGallery: false,
            taxaFiscal: false,
          }),
        }),
        []
      )
    );
  });

  it('grupos e anexos: remover grupo, remover anexo salvo e adicionar arquivo', async () => {
    const { onSalvar, onAdicionarArquivos, onRemoverPendente } = renderizar({
      anexosPendentes: [{ id: 'p1', nome: 'aditivo.pdf', tamanhoBytes: 2_000_000 }],
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'ds.formulario.remover {"item":"Diretoria"}' })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'empresasCadastro.edicao.removerAnexo {"nome":"contrato.pdf"}',
      })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'empresasCadastro.edicao.removerAnexo {"nome":"aditivo.pdf"}',
      })
    );
    expect(onRemoverPendente).toHaveBeenCalledWith('p1');

    const arquivo = new File(['x'], 'ata.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('empresasCadastro.edicao.adicionarArquivo'), {
      target: { files: [arquivo] },
    });
    expect(onAdicionarArquivos).toHaveBeenCalledWith([arquivo]);

    salvar();
    await waitFor(() =>
      expect(onSalvar).toHaveBeenCalledWith(expect.objectContaining({ grupos: [] }), ['a1'])
    );
  });

  it('com 5 anexos, não deixa adicionar mais', () => {
    renderizar({
      anexosPendentes: [1, 2, 3, 4].map((n) => ({
        id: `p${n}`,
        nome: `${n}.pdf`,
        tamanhoBytes: 1,
      })),
    });
    expect(
      screen.getByRole('button', { name: /empresasCadastro.edicao.adicionarArquivo/ })
    ).toBeDisabled();
  });

  it('erro ao salvar mantém a tela aberta; sucesso deixa a tela decidir', async () => {
    const onSalvar = vi.fn(async () => {
      throw new Error('falhou');
    });
    const { onFechar } = renderizar({ onSalvar });
    salvar();
    await waitFor(() => expect(onSalvar).toHaveBeenCalled());
    expect(onFechar).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'ds.formulario.salvar' })).toBeEnabled();
  });
});
