/**
 * Modo sombra (Modelagem_Fase4.md, seções 2, 7 e 8). Roda no sync-api, pelo pacote
 * vendor/comparacao.cjs, para as empresas que ainda estão no modelo legado:
 *
 *   1. fecha no modelo novo os meses que o legado fechou depois da ativação (C2, P5),
 *      ou grava nova versão quando o legado reabriu e fechou de novo;
 *   2. compara os meses fechados do legado desde o início dos apontamentos (fev/2024)
 *      com o motor (comparacao.ts) e grava o resultado em bancos_horas_comparacao.
 *
 * Nada aqui envia e-mail ou mexe no legado.
 */

import { comCache } from './cache';
import { estaVigente, type MesAno, type Unidade } from './calculo';
import { criarClassificador } from './classificacao';
import { fecharMes, itensDeConsumoPorBanco, type RepositorioFechamento } from './fechamento';
import { calcularEmpresaMes } from './motorBancosHoras';
import {
  compararEmpresa,
  diferencasDosItens,
  duracoesAlteradas,
  justificativaVale,
  listadosSemContar,
  medidasDoLegado,
  medidasDoNovo,
  type ConsumoDoBanco,
  type DadosItem,
  type DiferencaItem,
  type EntradaMesComparacao,
  type ItemLado,
  type MedidasMes,
  type NumerosJustificados,
  type SituacaoComparacao,
  type SituacaoMes,
} from './comparacao';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface EmpresaSombra {
  id: string;
  /** Nome que o legado usa para achar a organização no Aranda (ILIKE) */
  nomeLegado: string;
}

/** Linha de banco_horas_fechamentos (legado) */
export interface FechamentoLegado {
  /** banco_horas_fechamentos.id */
  id?: string;
  mes: MesAno;
  fechadoEm: string;
  snapshot: Record<string, unknown>;
  /** apontamentos_aranda.id_externo */
  apontamentosIds: string[];
  /** apontamentos_tickets_aranda.nro_solicitacao */
  ticketsIds: string[];
}

/**
 * Item que a quarentena do legado (banco_horas_ajustes_retroativos) descartou ou aprovou
 * depois do fechamento: o id entra em apontamentos_ids/tickets_ids, mas o consumo do
 * snapshot_calculo não muda (aprovado vira reajuste no mês de aplicação)
 */
export interface RetroativoDoLegado {
  fechamentoId: string;
  status: 'descartado' | 'aprovado';
  fonte: 'apontamento' | 'ticket';
  /** id_externo (apontamento) ou nro_solicitacao (ticket) */
  idLegado: string;
}

/** Mês que a área explicou, com os números de quando a justificativa foi escrita */
export interface JustificativaSombra extends NumerosJustificados {
  mes: MesAno;
}

/** Dados do Aranda de um item do legado, com o id que o legado guardou */
export interface ItemDoLegado extends DadosItem {
  idLegado: string;
}

export const MAX_ITENS_POR_MES = 500;

/**
 * Primeiro mês comparado: o início dos apontamentos. A diferença de um mês costuma
 * vir do saldo dos anteriores, por isso a comparação não fica só nos últimos 12 meses.
 */
export const INICIO_DA_COMPARACAO: MesAno = { mes: 2, ano: 2024 };

export interface MesPayload {
  ano: number;
  mes: number;
  situacao: SituacaoMes;
  legado: MedidasMes;
  /** unidades: o que os bancos do mês contam (ticket não conta em banco só de horas) */
  novo: MedidasMes & { porBanco: ConsumoDoBanco[]; unidades: Unidade[] };
  origem_saldo: MesAno | null;
  itens: DiferencaItem[];
  itens_total: number;
  fechamento_legado_em: string;
}

/** Entrada de bancos_horas_gravar_comparacao (migration 24); sem meses, a empresa sai */
export type PayloadComparacao =
  | { empresa_id: string; meses: [] }
  | {
      empresa_id: string;
      situacao: SituacaoComparacao;
      meses_comparados: number;
      consumo_legado_minutos: number;
      consumo_novo_minutos: number;
      consumo_legado_tickets: number;
      consumo_novo_tickets: number;
      meses: MesPayload[];
    };

/** Leituras e gravações do modo sombra que o motor não faz */
export interface RepositorioSombra {
  empresasEmLegado(): Promise<EmpresaSombra[]>;
  fechamentosLegado(empresaId: string, de: MesAno, ate: MesAno): Promise<FechamentoLegado[]>;
  /** O mês mais recente que o legado fechou: a transição da liberação (liberacao.ts) */
  ultimoFechamentoLegado(empresaId: string): Promise<FechamentoLegado | null>;
  /** fechado_em dos fechamentos vigentes do modelo novo, um por banco e mês */
  fechamentosNovos(
    empresaId: string,
    de: MesAno,
    ate: MesAno
  ): Promise<{ bancoId: string; mes: MesAno; fechadoEm: string }[]>;
  /** Apontamentos e tickets do fechamento vigente do modelo novo */
  itensFechados(empresaId: string, mes: MesAno): Promise<ItemLado[]>;
  organizacoes(empresaId: string): Promise<string[]>;
  codigos(): Promise<{ codigo: string; contaHoras: boolean; contaTickets: boolean }[]>;
  itensDoLegado(apontamentos: string[], tickets: string[]): Promise<ItemDoLegado[]>;
  dadosDosItens(chaves: { apontamentos: string[]; tickets: string[] }): Promise<DadosItem[]>;
  /** Última troca do código de resolução de cada chamado no Aranda (chamado → data) */
  trocasDeCodigo(chamados: string[]): Promise<Map<string, string>>;
  /** Reajustes ativos do mês lançados depois de fechadoEm, entradas − saídas */
  reajustesDepoisDoFechamento(
    empresaId: string,
    mes: MesAno,
    fechadoEm: string
  ): Promise<Record<Unidade, number>>;
  /** Meses que a área explicou na tela (bancos_horas_comparacao_justificativas) */
  justificativas(empresaId: string): Promise<JustificativaSombra[]>;
  /** Retroativos descartados ou aprovados na quarentena do legado */
  retroativosDoLegado(empresaId: string): Promise<RetroativoDoLegado[]>;
  gravar(payload: PayloadComparacao): Promise<void>;
  registrarErro(empresaId: string, mensagem: string): Promise<void>;
}

export interface DependenciasSombra {
  motor: RepositorioFechamento;
  sombra: RepositorioSombra;
}

export interface OpcoesSombra {
  /** Mês corrente (aberto): fica fora da comparação */
  hoje: MesAno;
  /** Só fecha em sombra o que o legado fechar a partir daqui (P5); null = não fecha */
  fecharDesde: string | null;
  /** Só o fechamento em sombra, sem comparar (sincronizações seguintes do dia, 8.2) */
  somenteFechamento?: boolean;
}

export interface ResultadoEmpresaSombra {
  fechamentos: number;
  /** null: a empresa saiu da comparação (sem mês fechado no legado) ou não foi comparada */
  situacao: SituacaoComparacao | null;
}

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

const indice = (m: MesAno) => m.ano * 12 + (m.mes - 1);
const doIndice = (i: number): MesAno => ({ mes: (i % 12) + 1, ano: Math.floor(i / 12) });
const chaveMes = (m: MesAno) => `${m.ano}-${m.mes}`;
const UNIDADE_DA_FONTE: Record<'apontamento' | 'ticket', Unidade> = {
  apontamento: 'horas',
  ticket: 'tickets',
};

/**
 * Fecha no modelo novo os meses que o legado fechou (ou refechou) desde a ativação.
 *
 * O mês já fechado no novo é refeito (retificação) quando:
 *   - o legado fechou de novo depois do fechamento do novo;
 *   - um banco ativo e vigente no mês não tem fechamento nele (cadastrado depois, com
 *     vigência retroativa). Sem isso o banco ficava aberto e recontava os itens que o
 *     fechamento dos outros já tinha congelado: consumo duplicado na soma dos bancos;
 *   - um mês anterior foi retificado: o saldo encadeia, então os seguintes mudam.
 */
async function fecharEmSombra(
  { motor, sombra }: DependenciasSombra,
  empresaId: string,
  legado: FechamentoLegado[],
  fecharDesde: string,
  de: MesAno,
  ate: MesAno
): Promise<number> {
  const aFechar = legado.filter((f) => f.fechadoEm >= fecharDesde);
  if (aFechar.length === 0) return 0;
  const ativos = (await motor.bancos(empresaId)).filter((b) => b.ativo);
  if (ativos.length === 0) return 0;

  // mês → banco → fechado_em
  const novoEm = new Map<string, Map<string, string>>();
  for (const f of await sombra.fechamentosNovos(empresaId, de, ate)) {
    const doMes = novoEm.get(chaveMes(f.mes)) ?? new Map<string, string>();
    doMes.set(f.bancoId, f.fechadoEm);
    novoEm.set(chaveMes(f.mes), doMes);
  }

  let fechados = 0;
  let refazerSeguintes = false;
  for (const f of [...aFechar].sort((a, b) => indice(a.mes) - indice(b.mes))) {
    const doMes = novoEm.get(chaveMes(f.mes)) ?? new Map<string, string>();
    const jaFechado = doMes.size > 0;
    const emDia =
      jaFechado &&
      !refazerSeguintes &&
      [...doMes.values()].every((em) => em >= f.fechadoEm) &&
      ativos.filter((b) => estaVigente(b, f.mes)).every((b) => doMes.has(b.bancoId));
    if (emDia) continue;
    await fecharMes(motor, empresaId, f.mes, jaFechado ? 'retificacao' : 'geracao_book');
    fechados++;
    if (jaFechado) refazerSeguintes = true;
  }
  return fechados;
}

/**
 * Itens dos dois lados de um mês com consumo diferente, com o motivo de cada diferença,
 * e o consumo que o novo conta a mais por durações alteradas no Aranda depois do fechamento
 */
async function itensDoMes(
  { sombra }: DependenciasSombra,
  motor: RepositorioFechamento,
  empresa: EmpresaSombra,
  f: FechamentoLegado,
  consumoLegado: number,
  bancosDoMes: string[],
  fechado: boolean,
  contexto: {
    organizacoes: string[];
    codigoConta: (c: string | null, fonte: 'apontamento' | 'ticket') => boolean;
    /** Retroativos da quarentena deste fechamento: fonte:idLegado → status */
    retroativos: Map<string, RetroativoDoLegado['status']>;
  }
): Promise<{ itens: DiferencaItem[]; consumoAlterado: number }> {
  // Lado legado: os ids guardados no fechamento, com a duração que o legado lê
  // (menos os retroativos da quarentena: o id está lá, mas o legado não somou no consumo)
  const doLegado = await sombra.itensDoLegado(f.apontamentosIds, f.ticketsIds);
  const encontrados = new Set(doLegado.map((d) => `${d.fonte}:${d.idLegado}`));
  const retroativosDoLegado = new Map<string, RetroativoDoLegado['status']>();
  for (const d of doLegado) {
    const status = contexto.retroativos.get(`${d.fonte}:${d.idLegado}`);
    if (status) retroativosDoLegado.set(d.chave, status);
  }
  // (menos os de outra organização que só contém o nome: estão na lista, não no consumo)
  const contados = doLegado.filter((d) => !retroativosDoLegado.has(d.chave));
  const semContar = listadosSemContar(
    contados.map((d) => ({ ...d, minutos: d.fonte === 'apontamento' ? d.minutosTexto : 0 })),
    empresa.nomeLegado,
    consumoLegado
  );
  const legado: ItemLado[] = contados
    .filter((d) => !semContar.has(d.chave))
    .map((d) => ({
      chave: d.chave,
      fonte: d.fonte,
      minutos: d.fonte === 'apontamento' ? d.minutosTexto : 0,
      tickets: d.fonte === 'ticket' ? 1 : 0,
    }));
  for (const [fonte, ids] of [
    ['apontamento', f.apontamentosIds],
    ['ticket', f.ticketsIds],
  ] as const) {
    for (const id of ids) {
      const chave = `${fonte}:${id}`;
      if (!encontrados.has(chave) && !contexto.retroativos.has(chave)) {
        legado.push({
          chave: `legado:${id}`,
          fonte,
          minutos: 0,
          tickets: fonte === 'ticket' ? 1 : 0,
        });
      }
    }
  }

  // Lado novo: o fechamento congelado ou, no mês aberto no novo, os itens de cada banco
  let novo: ItemLado[];
  const semBanco = new Set<string>();
  if (fechado) {
    novo = await sombra.itensFechados(empresa.id, f.mes);
  } else {
    const cadastros = await motor.bancos(empresa.id);
    const classificador = criarClassificador(cadastros, await motor.dePara(), f.mes);
    const porBanco = await itensDeConsumoPorBanco(
      motor,
      empresa.id,
      f.mes,
      new Map(cadastros.map((b) => [b.bancoId, b])),
      classificador,
      bancosDoMes
    );
    novo = [...porBanco.values()].flat().map((i) => ({
      chave: i.itemId,
      fonte: i.fonte as 'apontamento' | 'ticket',
      minutos: i.minutos,
      tickets: i.tickets,
    }));
    // O que conta mas não coube em nenhum banco do mês
    const nosBancos = new Set(novo.map((i) => i.chave));
    const janelas = new Set(
      cadastros
        .filter((b) => b.ativo && estaVigente(b, f.mes))
        .map((b) => `${b.diaInicioApuracao}-${b.diaFimApuracao}`)
    );
    if (janelas.size === 0) janelas.add('1-0');
    for (const janela of janelas) {
      const [di, df] = janela.split('-').map(Number);
      for (const i of await motor.consumoItens(empresa.id, f.mes, di, df)) {
        if (!nosBancos.has(i.itemId)) semBanco.add(i.itemId);
      }
    }
  }

  // Dados do Aranda dos itens que só o novo tem
  const dados = new Map<string, DadosItem>(doLegado.map((d) => [d.chave, d]));
  const faltam = novo.filter((i) => !dados.has(i.chave));
  if (faltam.length > 0) {
    const buscados = await sombra.dadosDosItens({
      apontamentos: faltam.filter((i) => i.fonte === 'apontamento').map((i) => i.chave),
      tickets: faltam.filter((i) => i.fonte === 'ticket').map((i) => i.chave),
    });
    for (const d of buscados) dados.set(d.chave, d);
  }

  // Troca de código depois do fechamento, para os itens que estão só de um lado
  const doNovo = new Set(novo.map((i) => i.chave));
  const doLado = new Set(legado.map((i) => i.chave));
  const chamados = [
    ...new Set(
      [...dados.values()]
        .filter((d) => d.chamado && doNovo.has(d.chave) !== doLado.has(d.chave))
        .map((d) => d.chamado!)
    ),
  ];
  if (chamados.length > 0) {
    const trocas = await sombra.trocasDeCodigo(chamados);
    for (const [k, d] of dados) {
      const em = d.chamado ? trocas.get(d.chamado) : undefined;
      if (em) dados.set(k, { ...d, codigoTrocadoEm: em });
    }
  }

  const ctx = {
    mes: f.mes,
    fechadoEm: f.fechadoEm,
    nomeLegado: empresa.nomeLegado,
    organizacoesNovas: contexto.organizacoes,
    codigoConta: contexto.codigoConta,
    semBanco,
    retroativosDoLegado,
  };
  const diferencas = diferencasDosItens(legado, novo, dados, ctx);
  const alteradas = duracoesAlteradas(legado, novo, dados, ctx, consumoLegado);
  return { itens: [...diferencas, ...alteradas.itens], consumoAlterado: alteradas.minutos };
}

// ---------------------------------------------------------------------------
// Empresa
// ---------------------------------------------------------------------------

export async function processarEmpresa(
  deps: DependenciasSombra,
  empresa: EmpresaSombra,
  opcoes: OpcoesSombra
): Promise<ResultadoEmpresaSombra> {
  const { sombra } = deps;
  const de = INICIO_DA_COMPARACAO;
  const ate = doIndice(indice(opcoes.hoje) - 1);

  const legado = (await sombra.fechamentosLegado(empresa.id, de, ate)).sort(
    (a, b) => indice(a.mes) - indice(b.mes)
  );

  const fechamentos = opcoes.fecharDesde
    ? await fecharEmSombra(deps, empresa.id, legado, opcoes.fecharDesde, de, ate)
    : 0;
  if (opcoes.somenteFechamento) return { fechamentos, situacao: null };

  if (legado.length === 0) {
    await sombra.gravar({ empresa_id: empresa.id, meses: [] });
    return { fechamentos, situacao: null };
  }

  // Leituras com cache só depois de fechar: o cálculo precisa ver os fechamentos novos
  const motor = comCache(deps.motor);
  const [organizacoes, codigos, justificativas, retroativos] = await Promise.all([
    sombra.organizacoes(empresa.id),
    sombra.codigos(),
    sombra.justificativas(empresa.id),
    sombra.retroativosDoLegado(empresa.id),
  ]);
  // fechamento → fonte:idLegado → status
  const retroativosDoFechamento = new Map<string, Map<string, RetroativoDoLegado['status']>>();
  for (const r of retroativos) {
    const doFechamento = retroativosDoFechamento.get(r.fechamentoId) ?? new Map();
    doFechamento.set(`${r.fonte}:${r.idLegado}`, r.status);
    retroativosDoFechamento.set(r.fechamentoId, doFechamento);
  }
  const justificativaDoMes = new Map(justificativas.map((j) => [chaveMes(j.mes), j]));
  const regra = new Map(codigos.map((c) => [c.codigo, c]));
  const codigoConta = (codigo: string | null, fonte: 'apontamento' | 'ticket') => {
    const c = codigo === null ? undefined : regra.get(codigo);
    return !!c && (fonte === 'apontamento' ? c.contaHoras : c.contaTickets);
  };

  const entradas: EntradaMesComparacao[] = [];
  const porBancoDoMes = new Map<string, ConsumoDoBanco[]>();
  const unidadesDoMes = new Map<string, Unidade[]>();
  for (const f of legado) {
    const resultado = await calcularEmpresaMes(motor, empresa.id, f.mes);
    const novo = medidasDoNovo(resultado.bancos);
    const medidasLegado = medidasDoLegado(f.snapshot);
    porBancoDoMes.set(chaveMes(f.mes), novo.porBanco);
    unidadesDoMes.set(chaveMes(f.mes), novo.unidades);

    const consumoDifere = novo.unidades.some(
      (u) => medidasLegado[u].consumo !== novo.total[u].consumo
    );
    const fechado = resultado.bancos.length > 0 && resultado.bancos.every((b) => b.fechado);
    const doMes = consumoDifere
      ? await itensDoMes(
          deps,
          motor,
          empresa,
          f,
          medidasLegado.horas.consumo,
          resultado.bancos.map((b) => b.bancoId),
          fechado,
          {
            organizacoes,
            codigoConta,
            retroativos: (f.id && retroativosDoFechamento.get(f.id)) || new Map(),
          }
        )
      : { itens: [], consumoAlterado: 0 };
    const itens = doMes.itens.filter((i) => novo.unidades.includes(UNIDADE_DA_FONTE[i.fonte]));
    const reajustesDiferem = novo.unidades.some(
      (u) => medidasLegado[u].reajustes !== novo.total[u].reajustes
    );
    const reajustesDepois = reajustesDiferem
      ? await sombra.reajustesDepoisDoFechamento(empresa.id, f.mes, f.fechadoEm)
      : undefined;

    const justificativa = justificativaDoMes.get(chaveMes(f.mes));
    entradas.push({
      mes: f.mes,
      legado: medidasLegado,
      novo: novo.total,
      unidades: novo.unidades,
      bancos: novo.bancos,
      itens,
      reajustesDepois,
      consumoAlterado: doMes.consumoAlterado
        ? { horas: doMes.consumoAlterado, tickets: 0 }
        : undefined,
      fechadoEm: f.fechadoEm,
      justificada:
        !!justificativa &&
        justificativaVale(justificativa, medidasLegado, novo.total, novo.unidades),
    });
  }

  const r = compararEmpresa(entradas);
  const fechadoEm = new Map(legado.map((f) => [chaveMes(f.mes), f.fechadoEm]));
  await sombra.gravar({
    empresa_id: empresa.id,
    situacao: r.situacao,
    meses_comparados: r.mesesComparados,
    consumo_legado_minutos: r.consumo.legadoMinutos,
    consumo_novo_minutos: r.consumo.novoMinutos,
    consumo_legado_tickets: r.consumo.legadoTickets,
    consumo_novo_tickets: r.consumo.novoTickets,
    meses: r.meses.map((m) => ({
      ano: m.mes.ano,
      mes: m.mes.mes,
      situacao: m.situacao,
      legado: m.legado,
      novo: {
        ...m.novo,
        porBanco: porBancoDoMes.get(chaveMes(m.mes)) ?? [],
        unidades: unidadesDoMes.get(chaveMes(m.mes)) ?? [],
      },
      origem_saldo: m.origemSaldo,
      itens: m.itens.slice(0, MAX_ITENS_POR_MES),
      itens_total: m.itens.length,
      fechamento_legado_em: fechadoEm.get(chaveMes(m.mes))!,
    })),
  });
  return { fechamentos, situacao: r.situacao };
}

// ---------------------------------------------------------------------------
// Rodada
// ---------------------------------------------------------------------------

export interface ResumoSombra {
  empresas: number;
  comparadas: number;
  /** Saíram da comparação: sem mês fechado no legado */
  removidas: number;
  fechamentos: number;
  erros: number;
}

/**
 * Todas as empresas em Legado, uma por vez. A falha de uma empresa vai para a
 * comparação dela (bancos_horas_erro_comparacao) e a rodada segue.
 */
export async function executarModoSombra(
  deps: { motor: () => RepositorioFechamento; sombra: RepositorioSombra },
  opcoes: OpcoesSombra & { empresaId?: string }
): Promise<ResumoSombra> {
  const todas = await deps.sombra.empresasEmLegado();
  const empresas = opcoes.empresaId ? todas.filter((e) => e.id === opcoes.empresaId) : todas;
  const resumo: ResumoSombra = {
    empresas: empresas.length,
    comparadas: 0,
    removidas: 0,
    fechamentos: 0,
    erros: 0,
  };

  for (const empresa of empresas) {
    try {
      const r = await processarEmpresa(
        { motor: deps.motor(), sombra: deps.sombra },
        empresa,
        opcoes
      );
      resumo.fechamentos += r.fechamentos;
      if (opcoes.somenteFechamento) continue;
      if (r.situacao) resumo.comparadas++;
      else resumo.removidas++;
    } catch (e) {
      resumo.erros++;
      await deps.sombra.registrarErro(empresa.id, e instanceof Error ? e.message : String(e));
    }
  }
  return resumo;
}
