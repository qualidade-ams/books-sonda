/**
 * Comparação Legado x Novo (Modelagem_Fase4.md, seções 2 a 4). Funções puras:
 * a rotina do sync-api lê os dois lados e grava o resultado.
 *
 *   Legado: snapshot_calculo de banco_horas_fechamentos (o que o cliente recebeu)
 *   Novo:   resultado do motor por banco (calcularEmpresaMes)
 *
 * Empresa de 1 banco compara consumo, requerimentos, reajustes, saldo, repasse e
 * excedente; com vários bancos, só consumo, requerimentos e reajustes somados. O
 * valor a faturar é só informativo (diferenças de taxa conhecidas, RC-71/72/74).
 */

import type { MesAno, Unidade } from './calculo';
import type { ResultadoBancoMes } from './motorBancosHoras';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface MedidasUnidade {
  consumo: number;
  requerimentos: number;
  /** Entradas − saídas */
  reajustes: number;
  saldo: number;
  repasse: number;
  excedente: number;
  /**
   * Montam o saldo (baseline + repasse recebido + reajustes − consumo − requerimentos) e
   * explicam de onde vem a diferença dele. Ausentes nos fechamentos do legado sem esses
   * campos no snapshot e nos meses gravados antes de 12/2026: aí não há composição.
   */
  baseline?: number;
  repasseAnterior?: number;
}

/** Horas em minutos; tickets em quantidade */
export interface MedidasMes {
  horas: MedidasUnidade;
  tickets: MedidasUnidade;
  valorAFaturar: number;
}

export interface ConsumoDoBanco {
  bancoId: string;
  nome: string;
  minutos: number;
  tickets: number;
}

export type SituacaoMes = 'igual' | 'explicada' | 'divergente';
export type SituacaoComparacao = 'identico' | 'soma_confere' | 'explicada' | 'divergente';

export const MOTIVOS_DIFERENCA = [
  'acima_24h',
  'fuso',
  'depois_do_fechamento',
  'removido_do_aranda',
  'organizacao_so_no_novo',
  'organizacao_curinga',
  'codigo_trocado',
  'regra_do_legado',
  'lancado_depois_do_mes',
  'duracao_alterada',
  'retroativo_descartado',
  'retroativo_aprovado',
  'organizacao_fora_do_cadastro',
  'codigo_sem_regra',
  'fora_do_escopo',
  'sem_motivo',
] as const;

export type MotivoDiferenca = (typeof MOTIVOS_DIFERENCA)[number];

const MOTIVOS_EXPLICADOS = new Set<MotivoDiferenca>([
  'acima_24h',
  'fuso',
  'depois_do_fechamento',
  'removido_do_aranda',
  'organizacao_so_no_novo',
  'organizacao_curinga',
  'codigo_trocado',
  'regra_do_legado',
  'lancado_depois_do_mes',
  'duracao_alterada',
  'retroativo_descartado',
  'retroativo_aprovado',
]);

/**
 * Mudanças na lista de códigos de resolução do legado (bancoHorasIntegracaoService e
 * bancoHorasQuarentenaService) depois dos primeiros fechamentos: o mês fechado antes
 * da data seguiu a lista antiga. Datas dos commits que mudaram a lista.
 */
export const MUDANCAS_CODIGOS_LEGADO: {
  em: string;
  passouAContar: string[];
  deixouDeContar: string[];
}[] = [
  {
    em: '2026-06-21',
    passouAContar: [
      'Nota Publicada (Banco=S| SLA=N)',
      'Parametrização / Funcionalidade (Banco=S |SLA=S)',
    ],
    deixouDeContar: [],
  },
  { em: '2026-06-29', passouAContar: ['Alocação T&M'], deixouDeContar: [] },
  {
    em: '2026-07-02',
    passouAContar: ['Monitoramento DBA (Banco=S |SLA=N)'],
    deixouDeContar: ['Monitoramento DBA (Banco=S |SLA=S)'],
  },
  {
    em: '2026-07-10',
    passouAContar: ['Parametrização / Funcionalidade (Banco=S| SLA=N)'],
    deixouDeContar: ['Parametrização / Funcionalidade (Banco=S |SLA=S)'],
  },
  {
    em: '2026-08-01',
    passouAContar: ['Alocação', 'Alocação (Banco=S |SLA=N)', 'Alocação (Banco=S| SLA=N)'],
    deixouDeContar: [],
  },
  {
    em: '2026-09-22',
    passouAContar: ['Alocação - T&M Banco de Horas (Banco=S |SLA=N)'],
    deixouDeContar: ['Alocação - T&M (Banco=S |SLA=N)'],
  },
];

/** Um apontamento ou ticket que contou num dos lados */
export interface ItemLado {
  /** UUID do Aranda; "legado:<id>" quando o item do legado não existe mais no Aranda */
  chave: string;
  fonte: 'apontamento' | 'ticket';
  minutos: number;
  tickets: number;
}

/** Campos do Aranda usados para reconhecer o motivo da diferença */
export interface DadosItem {
  chave: string;
  fonte: 'apontamento' | 'ticket';
  chamado: string | null;
  /** Data do apontamento ou do ticket (ISO, UTC) */
  data: string | null;
  grupo: string | null;
  organizacao: string | null;
  codigoResolucao: string | null;
  /** Quando chegou ao Supabase ou mudou no Aranda, o mais recente */
  sincronizadoEm: string | null;
  /** Quando o apontamento foi lançado no Aranda (data_sistema); null em ticket */
  lancadoEm: string | null;
  /** Última troca do código de resolução do chamado no Aranda */
  codigoTrocadoEm: string | null;
  /** Duração que o legado lê (tempo_gasto_horas, sem os dias inteiros): monta o lado legado */
  minutosTexto: number;
  /** Número da tarefa do apontamento no Aranda (nro_tarefa); null em ticket */
  tarefa?: string | null;
  /** Última alteração do apontamento no Aranda (tarefa ou chamado), a mais recente */
  modificadoEm?: string | null;
}

export interface ContextoItens {
  mes: MesAno;
  /** fechado_em do fechamento do legado */
  fechadoEm: string | null;
  /** Nome que o legado usa para achar a organização (ILIKE) */
  nomeLegado: string;
  /** Organizações do Aranda vinculadas à empresa nova */
  organizacoesNovas: string[];
  /** O código de resolução conta nas Regras de contagem? */
  codigoConta: (codigo: string | null, fonte: 'apontamento' | 'ticket') => boolean;
  /** Itens que o modelo novo não pôs em nenhum banco */
  semBanco: Set<string>;
  /**
   * Itens que a quarentena do legado descartou ou aprovou depois do fechamento (chave →
   * status): o id está no fechamento, mas o consumo do legado não os soma
   */
  retroativosDoLegado?: Map<string, 'descartado' | 'aprovado'>;
}

export interface DiferencaItem {
  chave: string;
  fonte: 'apontamento' | 'ticket';
  chamado: string | null;
  data: string | null;
  grupo: string | null;
  /** null: o item não entrou nesse lado (ou é ticket) */
  minutosLegado: number | null;
  minutosNovo: number | null;
  /** null: o item não entrou nesse lado (ou é apontamento) */
  ticketsLegado: number | null;
  ticketsNovo: number | null;
  motivo: MotivoDiferenca;
  explicado: boolean;
  /** Número da tarefa no Aranda; ausente nos meses gravados antes de 12/2026 */
  tarefa?: string | null;
  /** duracao_alterada: quando o apontamento mudou no Aranda */
  alteradoEm?: string | null;
}

export type Medida = Exclude<keyof MedidasUnidade, 'baseline' | 'repasseAnterior'>;

export interface DiferencaMedida {
  unidade: Unidade;
  medida: Medida;
  legado: number;
  novo: number;
}

// ---------------------------------------------------------------------------
// Legado
// ---------------------------------------------------------------------------

const INTERVALO = /^(?:([+-]?\d+)\s+days?)?\s*(?:([+-])?(\d+):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/;

/**
 * Minutos de um interval do Postgres em texto ("96:40:00", "-16:40:00",
 * "1 day 02:00:00", "-1 days +02:00:00"). Os segundos são ignorados, como no legado.
 */
export function minutosDoIntervalo(texto: string | null | undefined): number {
  const t = (texto ?? '').trim();
  if (!t) return 0;
  const m = INTERVALO.exec(t);
  if (!m) throw new Error(`Intervalo inválido: "${t}"`);
  const [, dias, sinal, horas, minutos] = m;
  const tempo = horas ? (Number(horas) * 60 + Number(minutos)) * (sinal === '-' ? -1 : 1) : 0;
  return (dias ? Number(dias) * 1440 : 0) + tempo;
}

const numero = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v));

/** Medidas do mês a partir do snapshot_calculo (cópia da linha de banco_horas_calculos) */
export function medidasDoLegado(snapshot: Record<string, unknown>): MedidasMes {
  const h = (campo: string) => minutosDoIntervalo(snapshot[campo] as string | null);
  const t = (campo: string) => numero(snapshot[campo]);
  // Baseline e repasse recebido só entram quando o snapshot os tem (composição do saldo)
  const entrada = (ler: (campo: string) => number, sufixo: string) =>
    `baseline_${sufixo}` in snapshot
      ? {
          baseline: ler(`baseline_${sufixo}`),
          repasseAnterior: ler(`repasses_mes_anterior_${sufixo}`),
        }
      : {};
  return {
    horas: {
      consumo: h('consumo_horas'),
      requerimentos: h('requerimentos_horas'),
      reajustes: h('reajustes_horas'),
      saldo: h('saldo_horas'),
      repasse: h('repasse_horas'),
      excedente: h('excedentes_horas'),
      ...entrada(h, 'horas'),
    },
    tickets: {
      consumo: t('consumo_tickets'),
      requerimentos: t('requerimentos_tickets'),
      reajustes: t('reajustes_tickets'),
      saldo: t('saldo_tickets'),
      repasse: t('repasse_tickets'),
      excedente: t('excedentes_tickets'),
      ...entrada(t, 'tickets'),
    },
    valorAFaturar: numero(snapshot.valor_a_faturar),
  };
}

// ---------------------------------------------------------------------------
// Novo
// ---------------------------------------------------------------------------

const UNIDADES: Unidade[] = ['horas', 'tickets'];
const MEDIDAS: Medida[] = [
  'consumo',
  'requerimentos',
  'reajustes',
  'saldo',
  'repasse',
  'excedente',
];
const MEDIDAS_BASE: Medida[] = ['consumo', 'requerimentos', 'reajustes'];

const medidasVazias = (): MedidasUnidade => ({
  consumo: 0,
  requerimentos: 0,
  reajustes: 0,
  saldo: 0,
  repasse: 0,
  excedente: 0,
  baseline: 0,
  repasseAnterior: 0,
});

export interface MedidasNovo {
  total: MedidasMes;
  porBanco: ConsumoDoBanco[];
  /** Unidades dos contratos dos bancos do mês; sem banco, as duas */
  unidades: Unidade[];
  bancos: number;
}

/** Soma os bancos do mês. O saldo é o de antes do consumo entre bancos, como no legado */
export function medidasDoNovo(bancos: ResultadoBancoMes[]): MedidasNovo {
  const total: MedidasMes = { horas: medidasVazias(), tickets: medidasVazias(), valorAFaturar: 0 };
  for (const b of bancos) {
    for (const u of UNIDADES) {
      const r = b[u];
      if (!r) continue;
      for (const medida of MEDIDAS) total[u][medida] += r[medida];
      total[u].baseline += r.baseline;
      total[u].repasseAnterior += r.repasseAnterior;
    }
    total.valorAFaturar += b.valorAFaturar;
  }
  const usadas = UNIDADES.filter((u) => bancos.some((b) => b[u]));
  return {
    total,
    porBanco: bancos.map((b) => ({
      bancoId: b.bancoId,
      nome: b.nome,
      minutos: b.horas?.consumo ?? 0,
      tickets: b.tickets?.consumo ?? 0,
    })),
    unidades: usadas.length > 0 ? usadas : UNIDADES,
    bancos: bancos.length,
  };
}

// ---------------------------------------------------------------------------
// Itens
// ---------------------------------------------------------------------------

const FUSO = 'America/Sao_Paulo';

function mesDaData(iso: string, timeZone: string): MesAno {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(new Date(iso));
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
  return { mes: valor('month'), ano: valor('year') };
}

const mesmoMes = (a: MesAno, b: MesAno) => a.mes === b.mes && a.ano === b.ano;
const normalizar = (texto: string | null) => (texto ?? '').trim().toUpperCase();

/** ILIKE do Postgres: % = qualquer sequência, _ = um caractere, sem diferença de maiúsculas */
function casaComoIlike(texto: string, padrao: string): boolean {
  const regex = padrao
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  return new RegExp(`^${regex}$`, 'i').test(texto.trim());
}

const depoisDoFechamento = (data: string | null, ctx: ContextoItens) =>
  !!ctx.fechadoEm && !!data && data > ctx.fechadoEm;

/** O legado mudou a contagem do código depois de fechar o mês */
const regraDoLegadoMudou = (
  codigo: string | null,
  lista: 'passouAContar' | 'deixouDeContar',
  ctx: ContextoItens
) =>
  !!codigo &&
  MUDANCAS_CODIGOS_LEGADO.some((m) => m[lista].includes(codigo) && depoisDoFechamento(m.em, ctx));

const indiceMes = (m: MesAno) => m.ano * 12 + m.mes;

function lancadoDepoisDoMes(d: DadosItem): boolean {
  if (!d.data || !d.lancadoEm) return false;
  return indiceMes(mesDaData(d.lancadoEm, FUSO)) > indiceMes(mesDaData(d.data, FUSO));
}

function motivoSoNoNovo(d: DadosItem, ctx: ContextoItens): MotivoDiferenca {
  const retroativo = ctx.retroativosDoLegado?.get(d.chave);
  if (retroativo)
    return retroativo === 'descartado' ? 'retroativo_descartado' : 'retroativo_aprovado';
  if (d.data) {
    if (mesmoMes(mesDaData(d.data, FUSO), ctx.mes) && !mesmoMes(mesDaData(d.data, 'UTC'), ctx.mes))
      return 'fuso';
  }
  if (depoisDoFechamento(d.sincronizadoEm, ctx)) return 'depois_do_fechamento';
  if (depoisDoFechamento(d.codigoTrocadoEm, ctx)) return 'codigo_trocado';
  if (regraDoLegadoMudou(d.codigoResolucao, 'passouAContar', ctx)) return 'regra_do_legado';
  if (lancadoDepoisDoMes(d)) return 'lancado_depois_do_mes';
  const organizacao = normalizar(d.organizacao);
  if (
    organizacao &&
    !casaComoIlike(organizacao, ctx.nomeLegado) &&
    ctx.organizacoesNovas.some((o) => normalizar(o) === organizacao)
  )
    return 'organizacao_so_no_novo';
  return 'sem_motivo';
}

function motivoSoNoLegado(
  chave: string,
  d: DadosItem | undefined,
  ctx: ContextoItens
): MotivoDiferenca {
  if (!d) return 'removido_do_aranda';
  if (d.data) {
    if (mesmoMes(mesDaData(d.data, 'UTC'), ctx.mes) && !mesmoMes(mesDaData(d.data, FUSO), ctx.mes))
      return 'fuso';
  }
  const organizacao = normalizar(d.organizacao);
  if (!ctx.organizacoesNovas.some((o) => normalizar(o) === organizacao)) {
    const curinga = /[_%]/.test(ctx.nomeLegado) && casaComoIlike(organizacao, ctx.nomeLegado);
    return curinga ? 'organizacao_curinga' : 'organizacao_fora_do_cadastro';
  }
  if (depoisDoFechamento(d.codigoTrocadoEm, ctx)) return 'codigo_trocado';
  if (!ctx.codigoConta(d.codigoResolucao, d.fonte)) {
    return regraDoLegadoMudou(d.codigoResolucao, 'deixouDeContar', ctx)
      ? 'regra_do_legado'
      : 'codigo_sem_regra';
  }
  if (ctx.semBanco.has(chave)) return 'fora_do_escopo';
  return 'sem_motivo';
}

/**
 * Itens que estão só de um lado ou com quantidade diferente, cada um com o primeiro
 * motivo reconhecido (Modelagem_Fase4.md, seção 4). Ordem: data, os sem dados no fim.
 */
export function diferencasDosItens(
  legado: ItemLado[],
  novo: ItemLado[],
  dados: Map<string, DadosItem>,
  ctx: ContextoItens
): DiferencaItem[] {
  const doLegado = new Map(legado.map((i) => [i.chave, i]));
  const doNovo = new Map(novo.map((i) => [i.chave, i]));
  const chaves = [...new Set([...doLegado.keys(), ...doNovo.keys()])];

  const diferencas: DiferencaItem[] = [];
  for (const chave of chaves) {
    const l = doLegado.get(chave);
    const n = doNovo.get(chave);
    if (l && n && l.minutos === n.minutos && l.tickets === n.tickets) continue;

    const d = dados.get(chave);
    let motivo: MotivoDiferenca;
    if (l && n) {
      motivo = n.minutos >= 1440 && l.minutos === n.minutos % 1440 ? 'acima_24h' : 'sem_motivo';
    } else if (n) {
      motivo = d ? motivoSoNoNovo(d, ctx) : 'sem_motivo';
    } else {
      motivo = motivoSoNoLegado(chave, d, ctx);
    }

    const fonte = (l ?? n)!.fonte;
    const ticket = fonte === 'ticket';
    diferencas.push({
      chave,
      fonte,
      chamado: d?.chamado ?? null,
      data: d?.data ?? null,
      grupo: d?.grupo ?? null,
      minutosLegado: !ticket && l ? l.minutos : null,
      minutosNovo: !ticket && n ? n.minutos : null,
      ticketsLegado: ticket && l ? l.tickets : null,
      ticketsNovo: ticket && n ? n.tickets : null,
      motivo,
      explicado: MOTIVOS_EXPLICADOS.has(motivo),
      tarefa: d?.tarefa ?? null,
    });
  }

  return diferencas.sort(porData);
}

function porData(a: DiferencaItem, b: DiferencaItem): number {
  if (a.data !== b.data) {
    if (a.data === null) return 1;
    if (b.data === null) return -1;
    return a.data < b.data ? -1 : 1;
  }
  return a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0;
}

/**
 * Até 03/08/2026 (a4cbf479) o legado montava a lista de apontamentos do fechamento com
 * ILIKE '%nome%', mas o consumo com o nome exato: uma organização que só contém o nome
 * (GARRETT MOTION INDUSTRIA AUTOMOTIVABRASIL para MOTIVA) entrava na lista sem entrar no
 * consumo. Devolve as chaves desses apontamentos quando o consumo gravado bate com a soma
 * dos outros. Se não bater, o legado pode tê-los somado, e eles ficam na comparação.
 */
export function listadosSemContar(
  itens: {
    chave: string;
    fonte: 'apontamento' | 'ticket';
    organizacao: string | null;
    minutos: number;
  }[],
  nomeLegado: string,
  consumoLegado: number
): Set<string> {
  const apontamentos = itens.filter((i) => i.fonte === 'apontamento');
  const soContemONome = (o: string | null) =>
    !!o && !casaComoIlike(o, nomeLegado) && casaComoIlike(o, `%${nomeLegado.trim()}%`);
  const fora = apontamentos.filter((i) => soContemONome(i.organizacao));
  if (fora.length === 0) return new Set();
  const somaDosOutros = apontamentos
    .filter((i) => !soContemONome(i.organizacao))
    .reduce((s, i) => s + i.minutos, 0);
  return somaDosOutros === consumoLegado ? new Set(fora.map((i) => i.chave)) : new Set();
}

/**
 * O legado guarda só os ids dos apontamentos do mês, não a duração de cada um. Se a soma
 * de hoje desses mesmos apontamentos não bate com o consumo que o legado gravou, alguma
 * duração mudou no Aranda depois do fechamento. A duração antiga não fica guardada: os
 * candidatos são os apontamentos iguais nos dois lados e alterados depois do fechamento.
 *
 * minutos: quanto o novo conta a mais por essas alterações (0 quando não há candidato,
 * e a diferença fica sem explicação).
 */
export function duracoesAlteradas(
  legado: ItemLado[],
  novo: ItemLado[],
  dados: Map<string, DadosItem>,
  ctx: Pick<ContextoItens, 'fechadoEm'>,
  consumoLegado: number
): { itens: DiferencaItem[]; minutos: number } {
  const nenhum = { itens: [], minutos: 0 };
  const apontamentos = legado.filter((i) => i.fonte === 'apontamento');
  const minutos = apontamentos.reduce((s, i) => s + i.minutos, 0) - consumoLegado;
  if (minutos === 0 || !ctx.fechadoEm) return nenhum;

  const doNovo = new Map(novo.map((i) => [i.chave, i]));
  const itens: DiferencaItem[] = [];
  for (const l of apontamentos) {
    const n = doNovo.get(l.chave);
    const d = dados.get(l.chave);
    if (!n || n.minutos !== l.minutos || !d?.modificadoEm) continue;
    if (Date.parse(d.modificadoEm) <= Date.parse(ctx.fechadoEm)) continue;
    itens.push({
      chave: l.chave,
      fonte: 'apontamento',
      chamado: d.chamado,
      data: d.data,
      grupo: d.grupo,
      minutosLegado: null,
      minutosNovo: n.minutos,
      ticketsLegado: null,
      ticketsNovo: null,
      motivo: 'duracao_alterada',
      explicado: true,
      tarefa: d.tarefa ?? null,
      alteradoEm: d.modificadoEm,
    });
  }
  return itens.length > 0 ? { itens: itens.sort(porData), minutos } : nenhum;
}

// ---------------------------------------------------------------------------
// Mês
// ---------------------------------------------------------------------------

const PESO: Record<SituacaoMes, number> = { igual: 0, explicada: 1, divergente: 2 };
const pior = (...s: SituacaoMes[]): SituacaoMes =>
  s.reduce((a, b) => (PESO[b] > PESO[a] ? b : a), 'igual');

/** Os dois lados de um mês */
export interface LadosDoMes {
  legado: MedidasMes;
  novo: MedidasMes;
  /** fechado_em do fechamento do legado */
  fechadoEm?: string;
}

/**
 * De onde vem a diferença de saldo (novo − legado), parte por parte:
 *   herdado            a diferença do repasse do mês anterior, que este mês recebe
 *   repasse_recebido   sem o mês anterior na comparação: o repasse recebido diferente
 *   legado_sem_repasse o legado recebeu um repasse diferente do que ele mesmo calculou
 *                      no mês anterior (ex.: fechou este mês antes do anterior)
 *   novo_sem_repasse   o mesmo, no modelo novo
 *   baseline, reajustes, consumo, requerimentos: o movimento do próprio mês
 *   sem_causa          o que a conta não fecha
 */
export const PARTES_DO_SALDO = [
  'herdado',
  'repasse_recebido',
  'legado_sem_repasse',
  'novo_sem_repasse',
  'baseline',
  'reajustes',
  'consumo',
  'requerimentos',
  'sem_causa',
] as const;

export type ParteDoSaldo = (typeof PARTES_DO_SALDO)[number];

export interface ComposicaoParte {
  parte: ParteDoSaldo;
  /** Efeito no saldo do novo em relação ao legado (negativo: o novo tem menos) */
  valor: number;
}

/**
 * Decompõe a diferença de saldo da unidade pela conta do saldo
 * (baseline + repasse recebido + reajustes − consumo − requerimentos). Só as partes
 * diferentes de zero. Null quando falta baseline ou repasse recebido num dos lados.
 */
export function composicaoDoSaldo(
  unidade: Unidade,
  atual: LadosDoMes,
  anterior: LadosDoMes | null
): ComposicaoParte[] | null {
  const l = atual.legado[unidade];
  const n = atual.novo[unidade];
  if ([l.baseline, l.repasseAnterior, n.baseline, n.repasseAnterior].some((v) => v === undefined))
    return null;

  const partes: ComposicaoParte[] = [];
  const somar = (parte: ParteDoSaldo, valor: number) => {
    if (valor !== 0) partes.push({ parte, valor });
  };
  if (anterior) {
    const repasseLegado = anterior.legado[unidade].repasse;
    const repasseNovo = anterior.novo[unidade].repasse;
    somar('herdado', repasseNovo - repasseLegado);
    somar('legado_sem_repasse', repasseLegado - l.repasseAnterior!);
    somar('novo_sem_repasse', n.repasseAnterior! - repasseNovo);
  } else {
    somar('repasse_recebido', n.repasseAnterior! - l.repasseAnterior!);
  }
  somar('baseline', n.baseline! - l.baseline!);
  somar('reajustes', n.reajustes - l.reajustes);
  somar('consumo', l.consumo - n.consumo);
  somar('requerimentos', l.requerimentos - n.requerimentos);
  somar('sem_causa', n.saldo - l.saldo - partes.reduce((s, p) => s + p.valor, 0));
  return partes;
}

export interface EntradaCompararMes extends LadosDoMes {
  unidades: Unidade[];
  /** Saldo, repasse e excedente só se comparam com 1 banco */
  umBanco: boolean;
  itens: DiferencaItem[];
  /** Reajustes do novo lançados depois do fechamento do legado (entradas − saídas) */
  reajustesDepois?: Record<Unidade, number>;
  /** Consumo a mais no novo por durações alteradas no Aranda depois do fechamento */
  consumoAlterado?: Record<Unidade, number>;
  /** Situação da diferença de saldo que vem de um mês anterior (null: nenhuma) */
  herdada: SituacaoMes | null;
  /** O mês imediatamente anterior, quando também foi comparado */
  anterior?: LadosDoMes | null;
  /** A área explicou a diferença do mês, e os números ainda são os da justificativa */
  justificada?: boolean;
}

export interface ResultadoCompararMes {
  situacao: SituacaoMes;
  diferencas: DiferencaMedida[];
  /** Situação da diferença de saldo do mês (null: saldo em dia) */
  origem: SituacaoMes | null;
  /**
   * Situação da diferença que passa ao mês seguinte pelo repasse (null: nada passa).
   * Fim de período com repasse 00:00 nos dois lados não passa nada, mesmo com saldo diferente.
   */
  passa: SituacaoMes | null;
}

/** A diferença de consumo da unidade é inteiramente explicada pelos itens? */
function consumoExplicado(
  unidade: Unidade,
  diferenca: number,
  itens: DiferencaItem[],
  alterado: number
) {
  const fonte = unidade === 'horas' ? 'apontamento' : 'ticket';
  const daUnidade = itens.filter((i) => i.fonte === fonte);
  // A diferença dos candidatos de duração alterada vem somada (alterado), não item a item
  const soma = daUnidade
    .filter((i) => i.motivo !== 'duracao_alterada')
    .reduce(
      (s, i) =>
        unidade === 'horas'
          ? s + (i.minutosNovo ?? 0) - (i.minutosLegado ?? 0)
          : s + (i.ticketsNovo ?? 0) - (i.ticketsLegado ?? 0),
      0
    );
  return (
    daUnidade.length > 0 && daUnidade.every((i) => i.explicado) && soma + alterado === diferenca
  );
}

const antes = (a?: string, b?: string) => !!a && !!b && Date.parse(a) < Date.parse(b);

export function compararMes(e: EntradaCompararMes): ResultadoCompararMes {
  const diferencas: DiferencaMedida[] = [];
  const porMedida = new Map<string, SituacaoMes>();
  let base: SituacaoMes = 'igual';
  let saldoDifere = false;
  let repasseDifere = false;

  for (const unidade of e.unidades) {
    for (const medida of MEDIDAS) {
      const legado = e.legado[unidade][medida];
      const novo = e.novo[unidade][medida];
      if (legado === novo) continue;
      const deSaldo = !MEDIDAS_BASE.includes(medida);
      if (deSaldo && !e.umBanco) continue;
      diferencas.push({ unidade, medida, legado, novo });
      if (deSaldo) {
        saldoDifere = true;
        if (medida === 'repasse') repasseDifere = true;
        continue;
      }
      const explicada =
        (medida === 'consumo' &&
          consumoExplicado(unidade, novo - legado, e.itens, e.consumoAlterado?.[unidade] ?? 0)) ||
        (medida === 'reajustes' && novo - legado === (e.reajustesDepois?.[unidade] ?? 0));
      const s: SituacaoMes = explicada ? 'explicada' : 'divergente';
      porMedida.set(`${unidade}:${medida}`, s);
      base = pior(base, s);
    }
  }

  // A justificativa da área explica o que sobrou sem motivo, inclusive o saldo herdado
  const explicar = (s: SituacaoMes): SituacaoMes =>
    e.justificada && s === 'divergente' ? 'explicada' : s;

  if (!saldoDifere) return { situacao: explicar(base), diferencas, origem: null, passa: null };

  const composicoes = e.unidades.map((u) => ({
    unidade: u,
    partes: composicaoDoSaldo(u, e, e.anterior ?? null),
  }));
  let causa: SituacaoMes;
  let passa: boolean;
  if (composicoes.every((c) => c.partes !== null)) {
    // Cada parte da diferença de saldo com a situação dela
    const situacaoDaParte = (unidade: Unidade, p: ComposicaoParte): SituacaoMes => {
      switch (p.parte) {
        case 'herdado':
        case 'repasse_recebido':
          return e.herdada ?? 'divergente';
        case 'legado_sem_repasse':
          // O legado fechou este mês antes do anterior: o repasse ainda não existia
          return antes(e.fechadoEm, e.anterior?.fechadoEm) ? 'explicada' : 'divergente';
        case 'consumo':
        case 'requerimentos':
        case 'reajustes':
          return porMedida.get(`${unidade}:${p.parte}`) ?? 'divergente';
        default:
          return 'divergente';
      }
    };
    const situacoes = composicoes.flatMap((c) =>
      c.partes!.map((p) => situacaoDaParte(c.unidade, p))
    );
    // Saldo igual e repasse ou excedente diferente: regra de saída diferente (parâmetro)
    causa = situacoes.length > 0 ? pior(...situacoes) : 'divergente';
    passa = repasseDifere;
  } else {
    // Meses sem baseline no snapshot: a diferença de saldo passa adiante enquanto existir
    causa = base !== 'igual' ? pior(base, e.herdada ?? 'igual') : (e.herdada ?? 'divergente');
    passa = true;
  }
  const origem = explicar(causa);
  return {
    situacao: explicar(pior(base, causa)),
    diferencas,
    origem,
    passa: passa ? origem : null,
  };
}

/** Os números do mês que a justificativa da área guardou */
export interface NumerosJustificados {
  legado: MedidasMes;
  novo: MedidasMes;
}

/**
 * A justificativa vale enquanto os números comparados do mês (as medidas das unidades
 * que o mês conta) são os mesmos de quando foi escrita. Se a diferença mudar, o mês
 * volta a Divergente até a área explicar de novo. O valor a faturar é só informativo.
 */
export function justificativaVale(
  j: NumerosJustificados,
  legado: MedidasMes,
  novo: MedidasMes,
  unidades: Unidade[]
): boolean {
  return unidades.every((u) =>
    MEDIDAS.every((m) => j.legado?.[u]?.[m] === legado[u][m] && j.novo?.[u]?.[m] === novo[u][m])
  );
}

// ---------------------------------------------------------------------------
// Empresa
// ---------------------------------------------------------------------------

export interface EntradaMesComparacao {
  mes: MesAno;
  legado: MedidasMes;
  novo: MedidasMes;
  unidades: Unidade[];
  bancos: number;
  itens: DiferencaItem[];
  reajustesDepois?: Record<Unidade, number>;
  consumoAlterado?: Record<Unidade, number>;
  /** fechado_em do fechamento do legado */
  fechadoEm?: string;
  /** Justificativa da área que ainda vale (justificativaVale) */
  justificada?: boolean;
}

export interface MesComparado extends EntradaMesComparacao, ResultadoCompararMes {
  /** Mês onde começou a diferença de saldo que este mês carrega (null: saldo em dia) */
  origemSaldo: MesAno | null;
}

export interface ResultadoComparacao {
  situacao: SituacaoComparacao;
  mesesComparados: number;
  meses: MesComparado[];
  consumo: {
    legadoMinutos: number;
    novoMinutos: number;
    legadoTickets: number;
    novoTickets: number;
  };
}

const indice = (m: MesAno) => m.ano * 12 + m.mes;

/**
 * Compara os meses em ordem. A diferença de saldo passa de um mês para o outro pelo
 * repasse, até o repasse voltar a bater (Modelagem_Fase4.md, 3.3): no fim de período
 * com repasse 00:00 nos dois lados, o mês seguinte começa sem herança.
 */
export function compararEmpresa(entradas: EntradaMesComparacao[]): ResultadoComparacao {
  const ordenadas = [...entradas].sort((a, b) => indice(a.mes) - indice(b.mes));
  const meses: MesComparado[] = [];
  let herdada: SituacaoMes | null = null;
  let cadeia: MesAno | null = null;
  let anterior: EntradaMesComparacao | null = null;

  for (const e of ordenadas) {
    const seguido = anterior && indice(e.mes) - indice(anterior.mes) === 1 ? anterior : null;
    const r = compararMes({
      ...e,
      umBanco: e.bancos <= 1,
      herdada,
      anterior: seguido
        ? { legado: seguido.legado, novo: seguido.novo, fechadoEm: seguido.fechadoEm }
        : null,
    });
    const origemSaldo = r.origem === null ? null : herdada !== null && cadeia ? cadeia : e.mes;
    herdada = r.passa;
    cadeia = r.passa !== null ? (origemSaldo ?? e.mes) : null;
    meses.push({ ...e, ...r, origemSaldo });
    anterior = e;
  }

  const geral = pior(...meses.map((m) => m.situacao));
  const umBanco = ordenadas.every((e) => e.bancos <= 1);
  const soma = (f: (e: EntradaMesComparacao) => number) => ordenadas.reduce((s, e) => s + f(e), 0);

  return {
    situacao: geral === 'igual' ? (umBanco ? 'identico' : 'soma_confere') : geral,
    mesesComparados: ordenadas.length,
    meses,
    consumo: {
      legadoMinutos: soma((e) => e.legado.horas.consumo),
      novoMinutos: soma((e) => e.novo.horas.consumo),
      legadoTickets: soma((e) => e.legado.tickets.consumo),
      novoTickets: soma((e) => e.novo.tickets.consumo),
    },
  };
}
