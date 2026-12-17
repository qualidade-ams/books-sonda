/**
 * Fase 6 (B5): planilha da tela Empresas. A exportação traz as colunas que a importação lê
 * (ida e volta); a importação acha a empresa pelo id, depois pelo nome completo e depois
 * pelo abreviado, e célula vazia não muda o valor atual (Modelagem_Fase6.md, seção 7).
 */
import { describe, it, expect } from 'vitest';
import {
  colunasPlanilhaEmpresas,
  conferirEmpresas,
  empresasImportadas,
  exportacaoEmpresas,
  type ContextoPlanilha,
} from '../empresasPlanilha';
import { matrizDaAba } from '@/utils/exportarTabela';
import { linhasDaPlanilha, type LinhaPlanilha } from '@/utils/importarPlanilha';
import type { CadastroEmpresa, EmpresaLista, SolucaoDaEmpresa } from '@/types/empresas';

const t = (chave: string, valores?: Record<string, unknown>) =>
  valores ? `${chave} ${JSON.stringify(valores)}` : chave;

const SIM = 'empresasCadastro.book.sim';
const NAO = 'empresasCadastro.book.nao';

const solucao = (
  codigo: string,
  temAms = true,
  justificativaProjeto: string | null = null
): SolucaoDaEmpresa => ({
  id: `es-${codigo}`,
  solucaoId: `s-${codigo}`,
  codigo,
  nome: codigo,
  temAms,
  emProjeto: !!justificativaProjeto,
  justificativaProjeto,
});

const CADASTRO: CadastroEmpresa = {
  grupoEmpresarial: null,
  emailTm: null,
  vigenciaInicio: null,
  vigenciaFim: null,
  tipoCobranca: 'banco_horas',
  taxaGallery: false,
  taxaFiscal: false,
  tipoBook: 'nao_tem_book',
  templatePadrao: null,
  linkSharepoint: null,
  bookPersonalizado: false,
  bookAnexo: false,
  consolidadoraId: null,
  metaSlaPercentual: null,
  quantidadeMinimaChamadosSla: null,
  grupos: [],
};

const empresa = (
  id: string,
  extra: Partial<EmpresaLista> = {},
  cadastro: Partial<CadastroEmpresa> = {}
): EmpresaLista => ({
  id,
  nomeAbreviado: id.toUpperCase(),
  nomeCompleto: `${id.toUpperCase()} LTDA`,
  status: 'ativo',
  modelo: 'liberada',
  solucoes: [],
  temAms: false,
  emProjeto: false,
  pendencias: [],
  emailCs: `cs.${id}@sonda.com`,
  emailComercial: null,
  nomeCs: null,
  nomeComercial: null,
  observacao: null,
  ...extra,
  cadastro: { ...CADASTRO, ...cadastro },
});

const ALFA = empresa(
  'alfa',
  {
    solucoes: [solucao('COMEX'), solucao('FISCAIS', false, 'Implantação')],
    temAms: true,
    emProjeto: true,
    emailComercial: 'comercial@sonda.com',
    observacao: 'Janela trimestral',
  },
  {
    grupoEmpresarial: 'GRUPO ÔMEGA',
    emailTm: 'tm@sonda.com',
    vigenciaInicio: '2026-01-01',
    vigenciaFim: '2027-12-31',
    tipoCobranca: 'ticket',
    taxaGallery: true,
    taxaFiscal: true,
    tipoBook: 'qualidade',
    templatePadrao: 'portugues',
    linkSharepoint: 'https://exemplo.sharepoint.com/alfa',
    bookPersonalizado: false,
    bookAnexo: true,
    consolidadoraId: 'beta',
    metaSlaPercentual: 95.5,
    quantidadeMinimaChamadosSla: 10,
    grupos: [
      { id: 'g1', nome: 'Gestão AMS' },
      { id: 'g2', nome: 'Fiscal N2' },
    ],
  }
);
const BETA = empresa('beta', { solucoes: [solucao('COMEX')], temAms: true });

const CTX: ContextoPlanilha = {
  empresas: [ALFA, BETA],
  solucoes: ['COMEX', 'FISCAIS'],
  templates: [
    { valor: 'portugues', rotulo: 'Português' },
    { valor: 'ingles', rotulo: 'Inglês' },
  ],
  grupos: [
    { id: 'g1', nome: 'Gestão AMS' },
    { id: 'g2', nome: 'Fiscal N2' },
    { id: 'g3', nome: 'Comex N1' },
  ],
};

const linha = (valores: Record<string, string>, n = 2): LinhaPlanilha => ({ linha: n, valores });
const conferir = (...linhas: LinhaPlanilha[]) => conferirEmpresas(linhas, CTX, t);

describe('exportacaoEmpresas', () => {
  it('traz as colunas da ida e volta, com os valores como a importação lê', () => {
    const matriz = matrizDaAba(exportacaoEmpresas([ALFA], CTX, t).abas[0]);
    const coluna = (rotulo: string) => matriz[1][matriz[0].indexOf(rotulo)];

    expect(matriz[0]).toEqual([
      'empresasCadastro.exportar.colunas.id',
      'empresasCadastro.exportar.colunas.abreviado',
      'empresasCadastro.exportar.colunas.completo',
      'empresasCadastro.exportar.colunas.grupoEmpresarial',
      'empresasCadastro.filtros.status',
      'empresasCadastro.filtros.modelo',
      'empresasCadastro.lista.colunaSolucoes',
      'empresasCadastro.exportar.colunas.ams',
      'empresasCadastro.exportar.colunas.projeto',
      'empresasCadastro.exportar.colunas.taxaGallery',
      'empresasCadastro.exportar.colunas.taxaFiscal',
      'empresasCadastro.exportar.colunas.cs',
      'empresasCadastro.exportar.colunas.comercial',
      'empresasCadastro.exportar.colunas.tm',
      'empresasCadastro.exportar.colunas.vigenciaInicio',
      'empresasCadastro.exportar.colunas.vigenciaFim',
      'empresasCadastro.book.tipoCobranca',
      'empresasCadastro.book.tipoBook',
      'empresasCadastro.book.templatePadrao',
      'empresasCadastro.book.linkSharepoint',
      'empresasCadastro.book.personalizado',
      'empresasCadastro.exportar.colunas.anexoBook',
      'empresasCadastro.book.consolidadora',
      'empresasCadastro.book.metaSla',
      'empresasCadastro.book.minimoSla',
      'empresasCadastro.exportar.colunas.grupos',
      'empresasCadastro.exportar.colunas.observacao',
    ]);
    expect(matriz[1]).toEqual([
      'alfa',
      'ALFA',
      'ALFA LTDA',
      'GRUPO ÔMEGA',
      'empresasCadastro.situacao.ativa',
      'empresasCadastro.modelo.liberada',
      'COMEX, FISCAIS',
      'COMEX',
      'FISCAIS: Implantação',
      SIM,
      SIM,
      'cs.alfa@sonda.com',
      'comercial@sonda.com',
      'tm@sonda.com',
      '01/01/2026',
      '31/12/2027',
      'empresasCadastro.book.cobranca.ticket',
      'empresasCadastro.book.tipo.qualidade',
      'Português',
      'https://exemplo.sharepoint.com/alfa',
      NAO,
      SIM,
      'BETA',
      95.5,
      10,
      'Gestão AMS; Fiscal N2',
      'Janela trimestral',
    ]);
    expect(coluna('empresasCadastro.book.consolidadora')).toBe('BETA');
  });

  it('a importação lê todas as colunas da exportação, menos status e modelo', () => {
    const exportadas = exportacaoEmpresas([], CTX, t).abas[0].colunas.map((c) => c.rotulo);
    const importadas = colunasPlanilhaEmpresas(t).map((c) => c.rotulo);
    expect(exportadas.filter((r) => !importadas.includes(r))).toEqual([
      'empresasCadastro.filtros.status',
      'empresasCadastro.filtros.modelo',
    ]);
    expect(
      colunasPlanilhaEmpresas(t)
        .filter((c) => c.obrigatoria)
        .map((c) => c.id)
    ).toEqual(['abreviado', 'completo']);
  });
});

describe('conferirEmpresas', () => {
  it('exportar e reimportar a mesma planilha não muda nada (critério 7.5)', () => {
    const matriz = matrizDaAba(exportacaoEmpresas([ALFA, BETA], CTX, t).abas[0]).map((l) =>
      l.map((v) => String(v ?? ''))
    );
    const { linhas, faltando } = linhasDaPlanilha(matriz, colunasPlanilhaEmpresas(t));
    expect(faltando).toEqual([]);
    expect(conferirEmpresas(linhas, CTX, t).map((l) => [l.situacao, l.erros])).toEqual([
      ['igual', undefined],
      ['igual', undefined],
    ]);
  });

  it('acha pelo id; sem id, pelo nome completo e depois pelo abreviado (RE-44)', () => {
    const [porId, porCompleto, porAbreviado] = conferir(
      linha({ id: 'beta', abreviado: 'BETA', completo: 'BETA NOVA LTDA' }),
      linha({ abreviado: 'ALFA NOVA', completo: 'alfa ltda' }, 3),
      linha({ abreviado: 'beta', completo: 'BETA RENOMEADA SA' }, 4)
    );
    expect(porId.situacao).toBe('atualiza');
    expect(porCompleto.situacao).toBe('atualiza');
    // A mesma empresa em duas linhas: a segunda fica de fora
    expect(porAbreviado).toMatchObject({
      situacao: 'erro',
      erros: ['empresasCadastro.importar.erros.repetida {"linha":2}'],
    });
  });

  it('id que não existe é erro', () => {
    expect(
      conferir(linha({ id: 'zeta', abreviado: 'ZETA', completo: 'ZETA SA' }))[0]
    ).toMatchObject({
      situacao: 'erro',
      erros: ['empresasCadastro.importar.erros.idNaoExiste {"id":"zeta"}'],
    });
  });

  it('célula vazia não muda o valor atual', () => {
    expect(conferir(linha({ abreviado: 'ALFA', completo: 'ALFA LTDA' }))[0].situacao).toBe('igual');
  });

  it('nome que já é de outra empresa é erro', () => {
    expect(
      conferir(linha({ id: 'alfa', abreviado: 'BETA', completo: 'ALFA LTDA' }))[0]
    ).toMatchObject({
      situacao: 'erro',
      erros: ['empresasCadastro.importar.erros.nomeDeOutra {"nome":"BETA","empresa":"BETA"}'],
    });
  });

  it('empresa nova precisa de e-mail do CS e de ao menos uma solução', () => {
    expect(conferir(linha({ abreviado: 'NOVA', completo: 'NOVA SA' }))[0]).toMatchObject({
      situacao: 'erro',
      erros: [
        'empresasCadastro.importar.erros.csVazio',
        'empresasCadastro.importar.erros.semSolucao',
      ],
    });
    expect(
      conferir(
        linha({ abreviado: 'NOVA', completo: 'NOVA SA', cs: 'cs@sonda.com', solucoes: 'COMEX' })
      )[0].situacao
    ).toBe('novo');
  });

  it('valores fora do padrão são erros da linha', () => {
    const [l] = conferir(
      linha({
        id: 'beta',
        abreviado: 'BETA',
        completo: 'BETA LTDA',
        solucoes: 'COMEX, VAREJO',
        cs: 'sem-arroba',
        vigenciaInicio: '31/02/2026',
        taxaGallery: 'talvez',
        taxaFiscal: 'talvez',
        tipoCobranca: 'Mensal',
        template: 'Espanhol',
        sharepoint: 'pasta/cliente',
        metaSla: '120',
        minimoSla: '2,5',
        consolidadora: 'ZETA',
        grupos: 'Gestão AMS; Inexistente',
        observacao: 'x'.repeat(501),
      })
    );
    const e = (chave: string, valores?: Record<string, unknown>) =>
      t(`empresasCadastro.importar.erros.${chave}`, valores);
    expect(l.situacao).toBe('erro');
    expect(l.erros).toEqual([
      e('solucaoNaoExiste', { codigo: 'VAREJO' }),
      e('email', { coluna: 'empresasCadastro.exportar.colunas.cs' }),
      e('data', { coluna: 'empresasCadastro.exportar.colunas.vigenciaInicio' }),
      e('simNao', { coluna: 'empresasCadastro.exportar.colunas.taxaGallery' }),
      e('simNao', { coluna: 'empresasCadastro.exportar.colunas.taxaFiscal' }),
      e('opcao', { coluna: 'empresasCadastro.book.tipoCobranca', valor: 'Mensal' }),
      e('opcao', { coluna: 'empresasCadastro.book.templatePadrao', valor: 'Espanhol' }),
      e('link'),
      e('metaSla'),
      e('minimoSla'),
      e('consolidadoraNaoExiste', { nome: 'ZETA' }),
      e('grupoNaoExiste', { nome: 'Inexistente' }),
      e('observacaoLonga', { limite: 500 }),
    ]);
  });

  it('soluções: cancelar só pela tela; AMS e projeto só de solução da linha', () => {
    const [cancela, foraDaLista, semJustificativa, gallery, fiscal, semTaxa] = conferir(
      linha({ id: 'alfa', abreviado: 'ALFA', completo: 'ALFA LTDA', solucoes: 'COMEX' }),
      linha({ id: 'beta', abreviado: 'BETA', completo: 'BETA LTDA', ams: 'FISCAIS' }, 3),
      linha(
        { abreviado: 'N1', completo: 'N1 SA', cs: 'a@b.com', solucoes: 'COMEX', projeto: 'COMEX:' },
        4
      ),
      linha(
        {
          abreviado: 'N2',
          completo: 'N2 SA',
          cs: 'a@b.com',
          solucoes: 'COMEX',
          taxaGallery: 'Sim',
        },
        5
      ),
      linha(
        { abreviado: 'N3', completo: 'N3 SA', cs: 'a@b.com', solucoes: 'COMEX', taxaFiscal: 'Sim' },
        6
      ),
      linha({ abreviado: 'N4', completo: 'N4 SA', cs: 'a@b.com', solucoes: 'FISCAIS' }, 7)
    );
    const e = (chave: string, valores?: Record<string, unknown>) =>
      t(`empresasCadastro.importar.erros.${chave}`, valores);
    expect(cancela.erros).toEqual([e('cancelamento', { codigo: 'FISCAIS' })]);
    expect(foraDaLista.erros).toEqual([e('foraDasSolucoes', { codigo: 'FISCAIS' })]);
    expect(semJustificativa.erros).toEqual([e('projetoSemJustificativa', { codigo: 'COMEX' })]);
    expect(gallery.erros).toEqual([e('gallerySemFiscais')]);
    expect(fiscal.erros).toEqual([e('fiscalSemFiscais')]);
    expect(semTaxa.erros).toEqual([e('fiscaisSemTaxa')]);
  });

  it('Book com tipo precisa de template e link quando a linha mexe no Book', () => {
    const [l] = conferir(
      linha({ id: 'beta', abreviado: 'BETA', completo: 'BETA LTDA', tipoBook: 'Qualidade' })
    );
    expect(l.erros).toEqual([
      'empresasCadastro.importar.erros.bookSemTemplate',
      'empresasCadastro.importar.erros.link',
    ]);
  });
});

describe('empresasImportadas', () => {
  it('existente: só o que muda, com os valores do banco', () => {
    const linhas = conferir(
      linha({
        id: 'beta',
        abreviado: 'BETA',
        completo: 'Beta Nova Ltda',
        grupoEmpresarial: 'grupo sul',
        solucoes: 'COMEX, FISCAIS',
        ams: 'COMEX',
        projeto: 'FISCAIS: Migração · COMEX: Upgrade',
        taxaGallery: 'sim',
        taxaFiscal: 'não',
        cs: 'CS.BETA@sonda.com',
        tm: 'tm@sonda.com',
        vigenciaInicio: '2026-03-01',
        vigenciaFim: '28/02/2028',
        tipoCobranca: 'Outros',
        tipoBook: 'qualidade',
        template: 'inglês',
        sharepoint: 'https://exemplo.com/beta',
        personalizado: 'Não',
        anexo: 'Sim',
        consolidadora: 'alfa',
        metaSla: '97,5',
        minimoSla: '5',
        grupos: 'Comex N1',
        observacao: 'Nova observação',
      })
    );
    expect(linhas[0].situacao).toBe('atualiza');
    expect(empresasImportadas(linhas, CTX, t)).toEqual([
      {
        empresaId: 'beta',
        nome: 'BETA',
        input: {
          dados: {
            nomeCompleto: 'Beta Nova Ltda',
            grupoEmpresarial: 'grupo sul',
            emailTm: 'tm@sonda.com',
            vigenciaInicio: '2026-03-01',
            vigenciaFim: '2028-02-28',
            observacao: 'Nova observação',
            tipoCobranca: 'outros',
            taxaGallery: true,
            tipoBook: 'qualidade',
            templatePadrao: 'ingles',
            linkSharepoint: 'https://exemplo.com/beta',
            bookAnexo: true,
            consolidadoraId: 'alfa',
            metaSlaPercentual: 97.5,
            quantidadeMinimaChamadosSla: 5,
          },
          solucoes: [
            { codigo: 'COMEX', contratada: true, emProjeto: true, justificativaProjeto: 'Upgrade' },
            {
              codigo: 'FISCAIS',
              contratada: true,
              temAms: false,
              emProjeto: true,
              justificativaProjeto: 'Migração',
            },
          ],
          grupos: ['g3'],
        },
      },
    ]);
  });

  it('nova: todos os campos informados, soluções contratadas', () => {
    const linhas = conferir(
      linha({
        abreviado: 'Nova',
        completo: 'Nova Ltda',
        cs: 'cs@sonda.com',
        solucoes: 'FISCAIS',
        ams: 'FISCAIS',
        tipoCobranca: 'banco_horas',
        grupos: 'Gestão AMS',
      })
    );
    expect(empresasImportadas(linhas, CTX, t)).toEqual([
      {
        empresaId: null,
        nome: 'NOVA',
        input: {
          dados: {
            nomeAbreviado: 'Nova',
            nomeCompleto: 'Nova Ltda',
            emailCs: 'cs@sonda.com',
            tipoCobranca: 'banco_horas',
          },
          solucoes: [{ codigo: 'FISCAIS', contratada: true, temAms: true }],
          grupos: ['g1'],
        },
      },
    ]);
  });
});
