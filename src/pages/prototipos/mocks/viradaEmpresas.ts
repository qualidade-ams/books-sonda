// Dados fictícios do protótipo da virada do cadastro de empresas (Fase 6). Mesma forma dos tipos
// reais de @/types/empresas, mais os campos que a Fase 6 acrescenta (tipo de cobrança e taxa GALLERY).
import type { EmpresaDetalhe, EmpresaLista, GrupoResponsavel } from '@/types/empresas';

export type TipoCobranca = 'banco_horas' | 'ticket' | 'outros';

/** O que a Fase 6 acrescenta à empresa (Modelagem_Fase6.md, P4 e P7) */
export interface EmpresaVirada extends EmpresaDetalhe {
  tipoCobranca: TipoCobranca;
  /** Justificativa do status (obrigatória ao inativar) */
  descricaoStatus: string | null;
  /** Só com FISCAIS: a empresa usa a taxa GALLERY no legado (Taxas, até a Fase 7) */
  taxaGallery: boolean;
  /** Para as consequências de inativar */
  contatosAtivos: number;
  taxasVigentes: number;
}

export const GRUPOS_RESPONSAVEIS_MOCK: GrupoResponsavel[] = [
  { id: 'g1', nome: 'Qualidade AMS', descricao: 'Cópia de todos os Books' },
  { id: 'g2', nome: 'Gestão COMEX', descricao: null },
  { id: 'g3', nome: 'Gestão FISCAL', descricao: null },
  { id: 'g4', nome: 'Diretoria', descricao: 'Só Books consolidados' },
];

export const GRUPOS_EMPRESARIAIS_MOCK = ['GRUPO ALFA', 'GRUPO BETA', 'HOLDING GAMA'];

export const TEMPLATES_MOCK = [
  { valor: 'portugues', rotulo: 'Português' },
  { valor: 'ingles', rotulo: 'Inglês' },
  { valor: 'tpl-1', rotulo: 'Template Alfa (personalizado)' },
];

export const EMPRESA_MOCK: EmpresaVirada = {
  atualizadoEm: '2026-12-10T15:30:00Z',
  atualizadoPor: null,
  id: 'e1',
  nomeAbreviado: 'EMPRESA ALFA',
  nomeCompleto: 'EMPRESA ALFA INDÚSTRIA E COMÉRCIO S.A.',
  grupoEmpresarial: 'GRUPO ALFA',
  status: 'ativo',
  modelo: 'liberada',
  vigenciaInicio: '2025-01-01',
  vigenciaFim: '2027-12-31',
  emailCs: 'cs.teste@exemplo.com',
  emailComercial: 'comercial.teste@exemplo.com',
  emailTm: null,
  observacao: 'Cliente com janela de atendimento estendida aos sábados.',
  emProjeto: false,
  idAranda: null,
  solucoes: [
    {
      id: 's1',
      solucaoId: 'comex',
      codigo: 'COMEX',
      nome: 'Comércio Exterior',
      temAms: true,
      emProjeto: false,
      justificativaProjeto: null,
    },
    {
      id: 's2',
      solucaoId: 'fiscais',
      codigo: 'FISCAIS',
      nome: 'Soluções Fiscais',
      temAms: true,
      emProjeto: true,
      justificativaProjeto: 'Implantação do e-DOCS em andamento.',
    },
  ],
  periodosSolucoes: [],
  informacoes: {
    ramoId: null,
    ramoSecundarioId: null,
    descricaoAtividade: null,
    fiscal: {
      modalidade: 'on_premise',
      edocs24x7: false,
      atualizacaoContratada: false,
      atualizacoesPorAno: null,
      dba: 'nao_contratado',
      minutosAtendimento: null,
      minutosMonitoramento: null,
      bancoDados: 'sql_server',
    },
  },
  organizacoes: [{ id: 'o1', nome: 'EMPRESA ALFA INDÚSTRIA E COMÉRCIO S.A.' }],
  contatos: [
    {
      id: 'c1',
      nome: 'Contato Teste Um',
      email: 'contato1@exemplo.com',
      finalidade: 'ambos',
      principal: true,
      ativo: true,
    },
    {
      id: 'c2',
      nome: 'Contato Teste Dois',
      email: 'contato2@exemplo.com',
      finalidade: 'book',
      principal: false,
      ativo: true,
    },
  ],
  grupos: [GRUPOS_RESPONSAVEIS_MOCK[0], GRUPOS_RESPONSAVEIS_MOCK[1]],
  anexos: [{ id: 'a1', nome: 'Contrato assinado.pdf', tamanhoBytes: 820_000, storagePath: 'x' }],
  book: {
    tipoBook: 'qualidade',
    templatePadrao: 'portugues',
    linkSharepoint: 'https://exemplo.sharepoint.com/sites/empresa-alfa',
    bookPersonalizado: false,
    bookAnexo: true,
    consolidadora: null,
    metaSlaPercentual: 95,
    quantidadeMinimaChamadosSla: 10,
  },
  pendencias: [],
  tipoCobranca: 'banco_horas',
  descricaoStatus: null,
  taxaGallery: false,
  contatosAtivos: 2,
  taxasVigentes: 1,
};

/** Empresa nova: nasce no modelo múltiplo, sem banco (Modelagem_Fase6.md, seção 4) */
export const EMPRESA_NOVA_MOCK: EmpresaVirada = {
  ...EMPRESA_MOCK,
  id: 'nova',
  nomeAbreviado: '',
  nomeCompleto: '',
  grupoEmpresarial: null,
  vigenciaInicio: null,
  vigenciaFim: null,
  emailCs: null,
  emailComercial: null,
  emailTm: null,
  observacao: null,
  solucoes: [],
  organizacoes: [],
  contatos: [],
  grupos: [],
  anexos: [],
  book: {
    tipoBook: 'nao_tem_book',
    templatePadrao: null,
    linkSharepoint: null,
    bookPersonalizado: false,
    bookAnexo: false,
    consolidadora: null,
    metaSlaPercentual: null,
    quantidadeMinimaChamadosSla: null,
  },
  tipoCobranca: 'banco_horas',
  contatosAtivos: 0,
  taxasVigentes: 0,
};

const linha = (
  id: string,
  nomeAbreviado: string,
  nomeCompleto: string,
  status: 'ativo' | 'inativo',
  codigos: string[]
): EmpresaLista => ({
  id,
  nomeAbreviado,
  nomeCompleto,
  status,
  modelo: 'liberada',
  solucoes: codigos.map((codigo, i) => ({
    id: `${id}-${i}`,
    solucaoId: codigo.toLowerCase(),
    codigo,
    nome: codigo,
    temAms: true,
    emProjeto: false,
    justificativaProjeto: null,
  })),
  temAms: true,
  emProjeto: false,
  pendencias: [],
  emailCs: 'cs.teste@exemplo.com',
  emailComercial: null,
  nomeCs: 'Usuário Teste',
  nomeComercial: null,
  observacao: null,
});

export const LISTA_MOCK: EmpresaLista[] = [
  linha('e1', 'EMPRESA ALFA', 'EMPRESA ALFA INDÚSTRIA E COMÉRCIO S.A.', 'ativo', [
    'COMEX',
    'FISCAIS',
  ]),
  linha('e2', 'EMPRESA BETA', 'EMPRESA BETA LOGÍSTICA LTDA.', 'ativo', ['COMEX']),
  linha('e3', 'EMPRESA GAMA', 'EMPRESA GAMA ENERGIA S.A.', 'ativo', ['FISCAIS']),
  linha('e4', 'EMPRESA DELTA', 'EMPRESA DELTA ALIMENTOS S.A.', 'inativo', ['FISCAIS']),
];
