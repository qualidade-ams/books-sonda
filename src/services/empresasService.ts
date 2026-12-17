/**
 * Empresas, tela nova (Modelagem_Fase3.md, seção 3). Lê a empresa nova (mesmo id
 * do legado) com os satélites da tela atual, e grava o que a transição permite
 * editar aqui: AMS e projeto por solução, ID e organizações do Aranda, ramo e
 * Contrato FISCAL. Os bancos ficam em bancosHorasCadastroService.
 */

import { supabase } from '@/integrations/supabase/client';
import { ErroTraduzivel, falhaDoBanco } from '@/errors/erroTraduzivel';
import type {
  BancoCobrindoSolucao,
  CadastroEmpresa,
  ContratoFiscal,
  DadosEmpresaInput,
  DivergenciaSincronizacao,
  EmpresaDetalhe,
  EmpresaImportada,
  EmpresaLista,
  InformacoesContrato,
  ModeloEmpresa,
  Pendencia,
  PeriodoSolucao,
  PeriodoSolucaoInput,
  SalvarEmpresaInput,
  SalvarInformacoesInput,
  SolucaoAmsInput,
  SolucaoContratoInput,
  SolucaoDaEmpresa,
  TotaisEmpresas,
} from '@/types/empresas';

type Cliente = typeof supabase;
type Linha = Record<string, any>;

const LIMITE_JUSTIFICATIVA = 200;
const LIMITE_DESCRICAO = 500;

const falha = falhaDoBanco;

const chaveNome = (nome: string) => nome.trim().toLowerCase();
const textoOuNulo = (texto: string | null | undefined) => texto?.trim() || null;
const numeroOuNulo = (valor: unknown) =>
  valor === null || valor === undefined ? null : Number(valor);

/** Relação 1:1 do PostgREST: chega como objeto ou como lista de um item */
const umOuNulo = <T>(valor: T | T[] | null | undefined): T | null =>
  Array.isArray(valor) ? (valor[0] ?? null) : (valor ?? null);

// ---------------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------------

export function modeloDaEmpresa(modeloCalculo: string, bancosAtivos: number): ModeloEmpresa {
  if (modeloCalculo === 'multiplo') return 'liberada';
  return bancosAtivos > 1 ? 'multiplo' : 'legado';
}

function fiscalIncompleto(f: ContratoFiscal): boolean {
  if (f.modalidade === null || f.edocs24x7 === null || f.atualizacaoContratada === null)
    return true;
  if (f.atualizacaoContratada && f.atualizacoesPorAno === null) return true;
  // Banco de dados vale para SaaS e On Premise; DBA só para On Premise
  if (f.bancoDados === null) return true;
  if (f.modalidade !== 'on_premise') return false;
  if (f.dba === null) return true;
  const atendimento = f.dba === 'atendimento' || f.dba === 'atendimento_monitoramento';
  const monitoramento = f.dba === 'monitoramento' || f.dba === 'atendimento_monitoramento';
  return (
    (atendimento && f.minutosAtendimento === null) ||
    (monitoramento && f.minutosMonitoramento === null)
  );
}

/**
 * Informações novas ainda não preenchidas (RN-35). O valor padrão da carga conta
 * como preenchido: só o nulo é pendente.
 */
export function calcularPendencias(e: {
  solucoes: Pick<SolucaoDaEmpresa, 'codigo' | 'temAms' | 'emProjeto'>[];
  informacoes: InformacoesContrato | null;
  organizacoesAtivas: number;
  emProjeto: boolean;
}): Pendencia[] {
  const pendencias: Pendencia[] = [];
  if (!e.informacoes?.ramoId) pendencias.push('ramo');
  // RN-28: o Contrato FISCAL só existe para quem contrata FISCAIS
  if (
    e.solucoes.some((s) => s.codigo === 'FISCAIS') &&
    (!e.informacoes || fiscalIncompleto(e.informacoes.fiscal))
  )
    pendencias.push('contrato_fiscal');
  if (e.solucoes.some((s) => s.temAms) && e.organizacoesAtivas === 0)
    pendencias.push('organizacao');
  if (e.emProjeto && !e.solucoes.some((s) => s.emProjeto)) pendencias.push('projeto_sem_solucao');
  return pendencias;
}

export function totaisEmpresas(
  lista: Pick<EmpresaLista, 'status' | 'pendencias'>[]
): TotaisEmpresas {
  return {
    total: lista.length,
    ativas: lista.filter((e) => e.status === 'ativo').length,
    inativas: lista.filter((e) => e.status === 'inativo').length,
    pendentes: lista.filter((e) => e.pendencias.length > 0).length,
  };
}

// ---------------------------------------------------------------------------
// Conversões
// ---------------------------------------------------------------------------

const porOrdemDaSolucao = (a: Linha, b: Linha) =>
  (a.solucoes?.ordem ?? 0) - (b.solucoes?.ordem ?? 0);

/** Soluções contratadas hoje: só o período aberto (sem cancelamento) */
const solucoesDaLinha = (linhas: Linha[] | null): SolucaoDaEmpresa[] =>
  (linhas ?? [])
    .filter((s) => !s.data_cancelamento)
    .sort(porOrdemDaSolucao)
    .map((s) => ({
      id: s.id,
      solucaoId: s.solucao_id,
      codigo: s.solucoes?.codigo ?? '',
      nome: s.solucoes?.nome ?? '',
      temAms: s.tem_ams,
      emProjeto: s.em_projeto,
      justificativaProjeto: s.justificativa_projeto,
    }));

/** Todos os períodos: por solução e, dentro dela, do mais recente ao mais antigo */
const periodosDaLinha = (linhas: Linha[] | null): PeriodoSolucao[] =>
  [...(linhas ?? [])]
    .sort(
      (a, b) =>
        porOrdemDaSolucao(a, b) || String(b.data_inicio).localeCompare(String(a.data_inicio))
    )
    .map((s) => ({
      id: s.id,
      solucaoId: s.solucao_id,
      codigo: s.solucoes?.codigo ?? '',
      nome: s.solucoes?.nome ?? '',
      dataInicio: s.data_inicio,
      dataCancelamento: s.data_cancelamento ?? null,
      motivoCancelamento: s.motivo_cancelamento ?? null,
    }));

/** Hoje em Brasília, YYYY-MM-DD */
const diaEmBrasilia = (agora: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);

function validarPeriodo(aberto: boolean, p: PeriodoSolucaoInput, hoje: string) {
  if (!p.dataInicio)
    throw new ErroTraduzivel('erros.empresas.periodoSemInicio', {}, 'Informe a data de início.');
  if (aberto) return;
  if (!p.dataCancelamento)
    throw new ErroTraduzivel(
      'erros.empresas.periodoSemCancelamento',
      {},
      'Informe a data de cancelamento.'
    );
  if (p.dataCancelamento > hoje)
    throw new ErroTraduzivel(
      'erros.empresas.cancelamentoFuturo',
      {},
      'A data de cancelamento não pode ser futura.'
    );
  if (p.dataCancelamento < p.dataInicio)
    throw new ErroTraduzivel(
      'erros.empresas.cancelamentoAntesDoInicio',
      {},
      'A data de cancelamento não pode ser anterior ao início.'
    );
  if ((p.motivo?.trim().length ?? 0) > LIMITE_JUSTIFICATIVA)
    throw new ErroTraduzivel(
      'erros.empresas.motivoCancelamentoLongo',
      { limite: LIMITE_JUSTIFICATIVA },
      `O motivo do cancelamento passa de ${LIMITE_JUSTIFICATIVA} caracteres.`
    );
}

function informacoesDaLinha(c: Linha | null): InformacoesContrato {
  return {
    ramoId: c?.ramo_atividade_id ?? null,
    ramoSecundarioId: c?.ramo_secundario_id ?? null,
    descricaoAtividade: c?.descricao_atividade ?? null,
    fiscal: {
      modalidade: c?.fiscal_modalidade ?? null,
      edocs24x7: c?.fiscal_edocs_24x7 ?? null,
      atualizacaoContratada: c?.fiscal_atualizacao_contratada ?? null,
      atualizacoesPorAno: c?.fiscal_atualizacoes_por_ano ?? null,
      dba: c?.fiscal_dba ?? null,
      minutosAtendimento: c?.fiscal_dba_minutos_atendimento ?? null,
      minutosMonitoramento: c?.fiscal_dba_minutos_monitoramento ?? null,
      bancoDados: c?.fiscal_banco_dados ?? null,
    },
  };
}

const informacoesParaBanco = (empresaId: string, i: InformacoesContrato) => ({
  empresa_id: empresaId,
  ramo_atividade_id: i.ramoId,
  ramo_secundario_id: i.ramoSecundarioId,
  descricao_atividade: textoOuNulo(i.descricaoAtividade),
  fiscal_modalidade: i.fiscal.modalidade,
  fiscal_edocs_24x7: i.fiscal.edocs24x7,
  fiscal_atualizacao_contratada: i.fiscal.atualizacaoContratada,
  fiscal_atualizacoes_por_ano: i.fiscal.atualizacoesPorAno,
  fiscal_dba: i.fiscal.dba,
  fiscal_dba_minutos_atendimento: i.fiscal.minutosAtendimento,
  fiscal_dba_minutos_monitoramento: i.fiscal.minutosMonitoramento,
  fiscal_banco_dados: i.fiscal.bancoDados,
});

function validarInformacoes(i: InformacoesContrato) {
  if (i.ramoId && i.ramoSecundarioId === i.ramoId) {
    throw new ErroTraduzivel(
      'erros.empresas.ramoSecundarioIgual',
      {},
      'O ramo secundário precisa ser diferente do principal.'
    );
  }
  if ((i.descricaoAtividade?.trim().length ?? 0) > LIMITE_DESCRICAO) {
    throw new ErroTraduzivel(
      'erros.empresas.descricaoLonga',
      { limite: LIMITE_DESCRICAO },
      `A descrição da atividade passa de ${LIMITE_DESCRICAO} caracteres.`
    );
  }
  if (i.fiscal.atualizacoesPorAno !== null && i.fiscal.atualizacoesPorAno < 1) {
    throw new ErroTraduzivel(
      'erros.empresas.atualizacoesPorAno',
      {},
      'Informe ao menos uma atualização por ano.'
    );
  }
  if ((i.fiscal.minutosAtendimento ?? 0) < 0 || (i.fiscal.minutosMonitoramento ?? 0) < 0) {
    throw new ErroTraduzivel(
      'erros.empresas.dbaNegativo',
      {},
      'As horas de DBA não podem ser negativas.'
    );
  }
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Edição do cadastro (Fase 6): salvar_empresa e alterar_status_empresa
// ---------------------------------------------------------------------------

const LIMITE_OBSERVACAO = 500;

const COLUNAS_DADOS: Record<keyof DadosEmpresaInput, string> = {
  nomeCompleto: 'nome_completo',
  nomeAbreviado: 'nome_abreviado',
  grupoEmpresarial: 'grupo_empresarial',
  emailCs: 'email_gestor',
  emailComercial: 'email_comercial',
  emailTm: 'email_tm',
  vigenciaInicio: 'vigencia_inicio',
  vigenciaFim: 'vigencia_fim',
  observacao: 'observacao',
  tipoCobranca: 'tipo_cobranca',
  taxaGallery: 'taxa_gallery',
  taxaFiscal: 'taxa_fiscal',
  tipoBook: 'tipo_book',
  templatePadrao: 'template_padrao',
  linkSharepoint: 'link_sharepoint',
  bookPersonalizado: 'book_personalizado',
  bookAnexo: 'book_anexo',
  consolidadoraId: 'empresa_consolidadora_id',
  metaSlaPercentual: 'meta_sla_percentual',
  quantidadeMinimaChamadosSla: 'quantidade_minima_chamados_sla',
};

const vazio = (valor: unknown) => typeof valor === 'string' && valor.trim() === '';

/** Só os campos presentes; texto vazio vai como nulo (limpa o campo opcional) */
const dadosParaBanco = (dados: DadosEmpresaInput) =>
  Object.fromEntries(
    Object.entries(dados)
      .filter(([campo, valor]) => valor !== undefined && campo in COLUNAS_DADOS)
      .map(([campo, valor]) => [
        COLUNAS_DADOS[campo as keyof DadosEmpresaInput],
        vazio(valor) ? null : valor,
      ])
  );

const solucaoParaBanco = (s: SolucaoContratoInput) => {
  const linha: Linha = { codigo: s.codigo, contratada: s.contratada };
  if (s.temAms !== undefined) linha.tem_ams = s.temAms;
  if (s.emProjeto !== undefined) linha.em_projeto = s.emProjeto;
  if (s.justificativaProjeto !== undefined) linha.justificativa_projeto = s.justificativaProjeto;
  if (s.motivoCancelamento !== undefined) linha.motivo_cancelamento = s.motivoCancelamento;
  return linha;
};

const OBRIGATORIOS: [keyof DadosEmpresaInput, string, string][] = [
  ['nomeCompleto', 'erros.empresas.nomeCompletoVazio', 'Informe o nome completo da empresa.'],
  ['nomeAbreviado', 'erros.empresas.nomeAbreviadoVazio', 'Informe o nome abreviado da empresa.'],
  ['emailCs', 'erros.empresas.emailCsVazio', 'Informe o e-mail do Customer Success.'],
];

function validarEmpresa(criando: boolean, { dados, solucoes = [] }: SalvarEmpresaInput) {
  for (const [campo, chave, mensagem] of OBRIGATORIOS) {
    const valor = dados[campo];
    if ((criando || valor !== undefined) && (valor == null || vazio(valor)))
      throw new ErroTraduzivel(chave, {}, mensagem);
  }
  if ((dados.observacao?.length ?? 0) > LIMITE_OBSERVACAO) {
    throw new ErroTraduzivel(
      'erros.empresas.observacaoLonga',
      { limite: LIMITE_OBSERVACAO },
      `A observação passa de ${LIMITE_OBSERVACAO} caracteres.`
    );
  }
  for (const s of solucoes) {
    if (!s.contratada) {
      const motivo = s.motivoCancelamento?.trim() ?? '';
      if (!motivo)
        throw new ErroTraduzivel(
          'erros.empresas.motivoCancelamentoVazio',
          { solucao: s.codigo },
          `Informe o motivo do cancelamento de ${s.codigo}.`
        );
      if (motivo.length > LIMITE_JUSTIFICATIVA)
        throw new ErroTraduzivel(
          'erros.empresas.motivoCancelamentoLongo',
          { limite: LIMITE_JUSTIFICATIVA },
          `O motivo do cancelamento passa de ${LIMITE_JUSTIFICATIVA} caracteres.`
        );
    } else if (s.emProjeto) {
      const justificativa = s.justificativaProjeto?.trim() ?? '';
      if (!justificativa)
        throw new ErroTraduzivel(
          'erros.empresas.justificativaVazia',
          {},
          'Explique brevemente o projeto.'
        );
      if (justificativa.length > LIMITE_JUSTIFICATIVA)
        throw new ErroTraduzivel(
          'erros.empresas.justificativaLonga',
          { limite: LIMITE_JUSTIFICATIVA },
          `A justificativa do projeto passa de ${LIMITE_JUSTIFICATIVA} caracteres.`
        );
    }
  }
}

/** Nome repetido (índice único) com o nome; o resto vai como falha com o detalhe do banco */
function erroAoSalvar(erro: { message: string; code?: string }): Error {
  const repetido = erro.code === '23505' && /nome (completo|abreviado) "(.*)"/.exec(erro.message);
  if (repetido) {
    const chave =
      repetido[1] === 'completo'
        ? 'erros.empresas.nomeCompletoRepetido'
        : 'erros.empresas.nomeAbreviadoRepetido';
    return new ErroTraduzivel(chave, { nome: repetido[2] }, erro.message);
  }
  return falha('salvar a empresa', erro);
}

const COLUNAS_LISTA = `id, nome_abreviado, nome_completo, status, modelo_calculo, email_gestor,
  email_comercial, observacao, em_projeto,
  grupo_empresarial, email_tm, vigencia_inicio, vigencia_fim, tipo_cobranca, taxa_gallery, taxa_fiscal,
  tipo_book, template_padrao, link_sharepoint, book_personalizado, book_anexo,
  empresa_consolidadora_id, meta_sla_percentual, quantidade_minima_chamados_sla,
  empresas_solucoes(id, solucao_id, tem_ams, em_projeto, justificativa_projeto, data_cancelamento, solucoes(codigo, nome, ordem)),
  empresas_informacoes_contrato(*),
  empresas_organizacoes_aranda(ativo),
  bancos_horas(ativo)`;

/**
 * O resto do cadastro, para a planilha; ausente fica com o padrão do banco.
 * Os grupos vêm à parte: a chave de empresa_grupos aponta para empresas_clientes (mesmo id),
 * então não dá para embuti-los na consulta de empresas.
 */
const cadastroDaLinha = (e: Linha, grupos: Linha[]): CadastroEmpresa => ({
  grupoEmpresarial: e.grupo_empresarial ?? null,
  emailTm: e.email_tm ?? null,
  vigenciaInicio: e.vigencia_inicio ?? null,
  vigenciaFim: e.vigencia_fim ?? null,
  tipoCobranca: e.tipo_cobranca ?? 'banco_horas',
  taxaGallery: !!e.taxa_gallery,
  taxaFiscal: !!e.taxa_fiscal,
  tipoBook: e.tipo_book ?? 'nao_tem_book',
  templatePadrao: e.template_padrao ?? null,
  linkSharepoint: e.link_sharepoint ?? null,
  bookPersonalizado: !!e.book_personalizado,
  bookAnexo: !!e.book_anexo,
  consolidadoraId: e.empresa_consolidadora_id ?? null,
  metaSlaPercentual: numeroOuNulo(e.meta_sla_percentual),
  quantidadeMinimaChamadosSla: numeroOuNulo(e.quantidade_minima_chamados_sla),
  grupos: grupos
    .map((g) => umOuNulo<Linha>(g.grupos_responsaveis))
    .filter(Boolean)
    .map((g) => ({ id: g.id, nome: g.nome })),
});

const COLUNAS_SOLUCAO = `id, solucao_id, tem_ams, em_projeto, justificativa_projeto,
  data_inicio, data_cancelamento, motivo_cancelamento, solucoes(codigo, nome, ordem)`;

export class EmpresasService {
  constructor(private readonly cliente: Cliente = supabase) {}

  /** Nome de cada e-mail (minúsculo) pelo cadastro de usuários; sem permissão, nenhum */
  private async nomesPorEmail(emails: (string | null)[]): Promise<Map<string, string>> {
    const unicos = [...new Set(emails.filter(Boolean).map((e) => e!.toLowerCase()))];
    if (unicos.length === 0) return new Map();
    const { data, error } = await this.cliente.rpc('perfis_resumo', {
      p_ids: null,
      p_emails: unicos,
    });
    if (error) return new Map();
    return new Map(
      (data ?? []).filter((p) => p.full_name).map((p) => [p.email.toLowerCase(), p.full_name])
    );
  }

  async listar(): Promise<EmpresaLista[]> {
    const [{ data, error }, vinculos] = await Promise.all([
      this.cliente.from('empresas').select(COLUNAS_LISTA).order('nome_abreviado'),
      this.cliente.from('empresa_grupos').select('empresa_id, grupos_responsaveis(id, nome)'),
    ]);
    if (error) throw falha('carregar as empresas', error);
    if (vinculos.error) throw falha('carregar as empresas', vinculos.error);

    const gruposPorEmpresa = new Map<string, Linha[]>();
    for (const v of (vinculos.data ?? []) as Linha[]) {
      gruposPorEmpresa.set(v.empresa_id, [...(gruposPorEmpresa.get(v.empresa_id) ?? []), v]);
    }

    const linhas = data as Linha[];
    const nomes = await this.nomesPorEmail(
      linhas.flatMap((e) => [e.email_gestor, e.email_comercial])
    );
    const nomeDe = (email: string | null) =>
      email ? (nomes.get(email.toLowerCase()) ?? null) : null;

    return linhas.map((e) => {
      const solucoes = solucoesDaLinha(e.empresas_solucoes);
      const contrato = umOuNulo<Linha>(e.empresas_informacoes_contrato);
      return {
        id: e.id,
        nomeAbreviado: e.nome_abreviado,
        nomeCompleto: e.nome_completo,
        status: e.status,
        modelo: modeloDaEmpresa(
          e.modelo_calculo,
          (e.bancos_horas ?? []).filter((b: Linha) => b.ativo).length
        ),
        solucoes,
        temAms: solucoes.some((s) => s.temAms),
        emProjeto: e.em_projeto,
        pendencias: calcularPendencias({
          solucoes,
          informacoes: contrato ? informacoesDaLinha(contrato) : null,
          organizacoesAtivas: (e.empresas_organizacoes_aranda ?? []).filter((o: Linha) => o.ativo)
            .length,
          emProjeto: e.em_projeto,
        }),
        emailCs: e.email_gestor,
        emailComercial: e.email_comercial,
        nomeCs: nomeDe(e.email_gestor),
        nomeComercial: nomeDe(e.email_comercial),
        observacao: e.observacao,
        cadastro: cadastroDaLinha(e, gruposPorEmpresa.get(e.id) ?? []),
      };
    });
  }

  async carregar(empresaId: string): Promise<EmpresaDetalhe> {
    const [empresa, solucoes, contrato, organizacoes, contatos, grupos, anexos, bancos] =
      await Promise.all([
        this.cliente.from('empresas').select('*').eq('id', empresaId).single(),
        this.cliente.from('empresas_solucoes').select(COLUNAS_SOLUCAO).eq('empresa_id', empresaId),
        this.cliente
          .from('empresas_informacoes_contrato')
          .select('*')
          .eq('empresa_id', empresaId)
          .maybeSingle(),
        this.cliente
          .from('empresas_organizacoes_aranda')
          .select('id, nome_organizacao')
          .eq('empresa_id', empresaId)
          .eq('ativo', true)
          .order('nome_organizacao'),
        this.cliente
          .from('clientes')
          .select('id, nome_completo, email, finalidade_envio, principal_contato, status')
          .eq('empresa_id', empresaId)
          .order('nome_completo'),
        this.cliente
          .from('empresa_grupos')
          .select('grupos_responsaveis(id, nome, descricao)')
          .eq('empresa_id', empresaId),
        this.cliente
          .from('empresa_anexos')
          .select('id, nome_original, tamanho_bytes, storage_path, ordem')
          .eq('empresa_id', empresaId)
          .order('ordem'),
        this.cliente.from('bancos_horas').select('ativo').eq('empresa_id', empresaId),
      ]);
    const erro =
      empresa.error ??
      solucoes.error ??
      contrato.error ??
      organizacoes.error ??
      contatos.error ??
      grupos.error ??
      anexos.error ??
      bancos.error;
    if (erro) throw falha('carregar a empresa', erro);

    const e = empresa.data as Linha;
    let consolidadora: EmpresaDetalhe['book']['consolidadora'] = null;
    if (e.empresa_consolidadora_id) {
      const { data, error } = await this.cliente
        .from('empresas')
        .select('id, nome_abreviado')
        .eq('id', e.empresa_consolidadora_id)
        .maybeSingle();
      if (error) throw falha('carregar a empresa', error);
      if (data) consolidadora = { id: data.id, nomeAbreviado: data.nome_abreviado };
    }

    const listaSolucoes = solucoesDaLinha(solucoes.data as Linha[]);
    const informacoes = informacoesDaLinha(contrato.data as Linha | null);

    return {
      id: e.id,
      nomeAbreviado: e.nome_abreviado,
      nomeCompleto: e.nome_completo,
      grupoEmpresarial: e.grupo_empresarial ?? null,
      status: e.status,
      modelo: modeloDaEmpresa(e.modelo_calculo, bancos.data.filter((b) => b.ativo).length),
      vigenciaInicio: e.vigencia_inicio ?? null,
      vigenciaFim: e.vigencia_fim ?? null,
      emailCs: e.email_gestor ?? null,
      emailComercial: e.email_comercial ?? null,
      emailTm: e.email_tm ?? null,
      observacao: e.observacao ?? null,
      emProjeto: e.em_projeto,
      idAranda: e.id_aranda ?? null,
      tipoCobranca: e.tipo_cobranca ?? 'banco_horas',
      taxaGallery: !!e.taxa_gallery,
      taxaFiscal: !!e.taxa_fiscal,
      descricaoStatus: e.descricao_status ?? null,
      solucoes: listaSolucoes,
      periodosSolucoes: periodosDaLinha(solucoes.data as Linha[]),
      informacoes,
      organizacoes: organizacoes.data.map((o) => ({ id: o.id, nome: o.nome_organizacao })),
      contatos: contatos.data.map((c) => ({
        id: c.id,
        nome: c.nome_completo,
        email: c.email,
        finalidade: c.finalidade_envio,
        principal: !!c.principal_contato,
        ativo: c.status === 'ativo',
      })),
      grupos: (grupos.data as Linha[])
        .map((g) => umOuNulo<Linha>(g.grupos_responsaveis))
        .filter(Boolean)
        .map((g) => ({ id: g.id, nome: g.nome, descricao: g.descricao })),
      anexos: anexos.data.map((a) => ({
        id: a.id,
        nome: a.nome_original,
        tamanhoBytes: a.tamanho_bytes,
        storagePath: a.storage_path,
      })),
      book: {
        tipoBook: e.tipo_book,
        templatePadrao: e.template_padrao ?? null,
        linkSharepoint: e.link_sharepoint ?? null,
        bookPersonalizado: !!e.book_personalizado,
        bookAnexo: !!e.book_anexo,
        consolidadora,
        metaSlaPercentual: numeroOuNulo(e.meta_sla_percentual),
        quantidadeMinimaChamadosSla: numeroOuNulo(e.quantidade_minima_chamados_sla),
      },
      pendencias: calcularPendencias({
        solucoes: listaSolucoes,
        informacoes: contrato.data ? informacoes : null,
        organizacoesAtivas: organizacoes.data.length,
        emProjeto: e.em_projeto,
      }),
      atualizadoEm: e.updated_at,
      atualizadoPor: e.updated_by,
    };
  }

  /**
   * Cria (empresaId nulo) ou edita a empresa numa transação só: identidade, Book, soluções e
   * grupos. O cadastro atual acompanha pela sincronização invertida. Devolve o id.
   */
  async salvarEmpresa(empresaId: string | null, input: SalvarEmpresaInput): Promise<string> {
    validarEmpresa(empresaId === null, input);
    const { data, error } = await this.cliente.rpc('salvar_empresa', {
      p_empresa_id: empresaId,
      p_dados: dadosParaBanco(input.dados),
      p_solucoes: input.solucoes ? input.solucoes.map(solucaoParaBanco) : null,
      p_grupos: input.grupos ?? null,
    });
    if (error) throw erroAoSalvar(error);
    return data as string;
  }

  /**
   * Importação da planilha: uma chamada do salvar_empresa por empresa, na ordem. Para no
   * primeiro erro, dizendo de qual empresa; as anteriores ficam gravadas.
   */
  async importar(itens: EmpresaImportada[]): Promise<void> {
    for (const item of itens) {
      try {
        await this.salvarEmpresa(item.empresaId, item.input);
      } catch (erro) {
        throw new ErroTraduzivel(
          'erros.daLinha',
          { linha: item.nome, erro },
          `${item.nome}: ${(erro as Error).message}`
        );
      }
    }
  }

  /** Inativar exige justificativa e inativa os contatos e encerra as taxas (no banco) */
  async alterarStatus(
    empresaId: string,
    status: 'ativo' | 'inativo',
    justificativa: string | null
  ): Promise<void> {
    const texto = justificativa?.trim() || null;
    if (status === 'inativo' && !texto)
      throw new ErroTraduzivel(
        'erros.empresas.justificativaInativacao',
        {},
        'Informe a justificativa da inativação.'
      );
    const { error } = await this.cliente.rpc('alterar_status_empresa', {
      p_empresa_id: empresaId,
      p_status: status,
      p_justificativa: texto,
    });
    if (error) throw falha('alterar o status da empresa', error);
  }

  /** Diferenças entre o cadastro novo e o atual, para o aviso da tela */
  async conferirSincronizacao(): Promise<DivergenciaSincronizacao[]> {
    const { data, error } = await this.cliente.rpc('conferir_sincronizacao_empresas');
    if (error) throw falha('conferir a sincronização', error);
    return ((data as Linha[]) ?? []).map((d) => ({
      empresaId: d.empresa_id,
      nomeAbreviado: d.nome_abreviado,
      campo: d.campo,
      valorNovo: d.valor_novo ?? null,
      valorAtual: d.valor_atual ?? null,
    }));
  }

  /** AMS e projeto por solução; quais soluções a empresa contrata vem da tela atual */
  async salvarSolucoes(solucoes: SolucaoAmsInput[]): Promise<void> {
    for (const s of solucoes) {
      if (!s.emProjeto) continue;
      const justificativa = s.justificativaProjeto?.trim() ?? '';
      if (!justificativa)
        throw new ErroTraduzivel(
          'erros.empresas.justificativaVazia',
          {},
          'Explique brevemente o projeto.'
        );
      if (justificativa.length > LIMITE_JUSTIFICATIVA) {
        throw new ErroTraduzivel(
          'erros.empresas.justificativaLonga',
          { limite: LIMITE_JUSTIFICATIVA },
          `A justificativa do projeto passa de ${LIMITE_JUSTIFICATIVA} caracteres.`
        );
      }
    }
    for (const s of solucoes) {
      const { error } = await this.cliente
        .from('empresas_solucoes')
        .update({
          tem_ams: s.temAms,
          em_projeto: s.emProjeto,
          justificativa_projeto: s.emProjeto ? s.justificativaProjeto!.trim() : null,
        })
        .eq('id', s.id);
      if (error) throw falha('salvar AMS e projetos', error);
    }
  }

  /**
   * Corrige o período de uma solução: o início de qualquer período; data e motivo do
   * cancelamento só de período já cancelado (cancelar é desmarcar na tela atual).
   */
  async salvarPeriodoSolucao(
    original: PeriodoSolucao,
    alteracao: PeriodoSolucaoInput,
    agora: Date = new Date()
  ): Promise<void> {
    const aberto = !original.dataCancelamento;
    validarPeriodo(aberto, alteracao, diaEmBrasilia(agora));
    const { error } = await this.cliente
      .from('empresas_solucoes')
      .update(
        aberto
          ? { data_inicio: alteracao.dataInicio }
          : {
              data_inicio: alteracao.dataInicio,
              data_cancelamento: alteracao.dataCancelamento,
              motivo_cancelamento: textoOuNulo(alteracao.motivo),
            }
      )
      .eq('id', original.id);
    if (error) throw falha('salvar o período da solução', error);
  }

  /** Bancos ativos da empresa cujo escopo em aberto tem produto de alguma das soluções */
  async bancosQueCobremSolucoes(
    empresaId: string,
    codigos: string[]
  ): Promise<BancoCobrindoSolucao[]> {
    if (codigos.length === 0) return [];
    const { data, error } = await this.cliente
      .from('bancos_horas')
      .select('nome, ordem, bancos_horas_escopo(fim_vigencia, produtos(solucoes(codigo)))')
      .eq('empresa_id', empresaId)
      .eq('ativo', true)
      .order('ordem');
    if (error) throw falha('verificar os bancos da solução', error);

    return (data as Linha[]).flatMap((banco) => {
      const cobertas = new Set<string>(
        (banco.bancos_horas_escopo ?? [])
          .filter((e: Linha) => e.fim_vigencia == null)
          .map((e: Linha) => umOuNulo<Linha>(umOuNulo<Linha>(e.produtos)?.solucoes)?.codigo)
          .filter(Boolean)
      );
      return codigos.filter((c) => cobertas.has(c)).map((c) => ({ banco: banco.nome, solucao: c }));
    });
  }

  /** Aba Informações: ID e organizações do Aranda, ramo e Contrato FISCAL */
  async salvarInformacoes(empresaId: string, input: SalvarInformacoesInput): Promise<void> {
    validarInformacoes(input.informacoes);

    const { error: erroEmpresa } = await this.cliente
      .from('empresas')
      .update({ id_aranda: textoOuNulo(input.idAranda) })
      .eq('id', empresaId);
    if (erroEmpresa) throw falha('salvar as informações', erroEmpresa);

    const { error: erroContrato } = await this.cliente
      .from('empresas_informacoes_contrato')
      .upsert(informacoesParaBanco(empresaId, input.informacoes), { onConflict: 'empresa_id' });
    if (erroContrato) throw falha('salvar as informações do contrato', erroContrato);

    await this.salvarOrganizacoes(empresaId, input.organizacoes);
  }

  private async salvarOrganizacoes(empresaId: string, nomes: string[]): Promise<void> {
    const desejadas = new Map<string, string>();
    for (const nome of nomes) {
      const limpo = nome.trim().toUpperCase();
      if (limpo) desejadas.set(chaveNome(limpo), limpo);
    }

    const { data: atuais, error } = await this.cliente
      .from('empresas_organizacoes_aranda')
      .select('id, nome_organizacao, ativo')
      .eq('empresa_id', empresaId);
    if (error) throw falha('salvar as organizações', error);

    // Inativa antes de incluir: libera o nome para a mesma empresa reutilizar
    for (const o of atuais.filter(
      (o) => o.ativo && !desejadas.has(chaveNome(o.nome_organizacao))
    )) {
      const { error: e } = await this.cliente
        .from('empresas_organizacoes_aranda')
        .update({ ativo: false })
        .eq('id', o.id);
      if (e) throw falha('salvar as organizações', e);
    }

    for (const [chave, nome] of desejadas) {
      const existentes = atuais.filter((o) => chaveNome(o.nome_organizacao) === chave);
      if (existentes.some((o) => o.ativo)) continue;
      const inativa = existentes[0];
      const { error: e } = inativa
        ? await this.cliente
            .from('empresas_organizacoes_aranda')
            .update({ ativo: true })
            .eq('id', inativa.id)
        : await this.cliente
            .from('empresas_organizacoes_aranda')
            .insert({ empresa_id: empresaId, nome_organizacao: nome });
      if (e?.code === '23505') throw await this.organizacaoDeOutra(nome);
      if (e) throw falha('salvar as organizações', e);
    }
  }

  /** Um nome de organização pertence a uma única empresa: diz qual */
  private async organizacaoDeOutra(nome: string): Promise<Error> {
    const { data } = await this.cliente
      .from('empresas_organizacoes_aranda')
      .select('nome_organizacao, empresas(nome_abreviado)')
      .eq('ativo', true);
    const dona = (data as Linha[] | null)?.find(
      (o) => chaveNome(o.nome_organizacao) === chaveNome(nome)
    );
    const empresa = umOuNulo<Linha>(dona?.empresas)?.nome_abreviado;
    return empresa
      ? new ErroTraduzivel(
          'erros.empresas.organizacaoDeOutra',
          { organizacao: nome, empresa },
          `A organização ${nome} já pertence à ${empresa}.`
        )
      : new ErroTraduzivel(
          'erros.empresas.organizacaoDeOutraEmpresa',
          { organizacao: nome },
          `A organização ${nome} já pertence a outra empresa.`
        );
  }
}

export const empresasService = new EmpresasService();
