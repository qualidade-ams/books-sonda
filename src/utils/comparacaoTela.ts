/**
 * Regras da tela Comparação Legado x Novo (Fase 4) que não dependem de componente: o grupo
 * dos indicadores, a busca, as unidades do detalhe e as exportações.
 */
import type { MesAno, Unidade } from '@/services/bancosHoras/calculo';
import { composicaoDoSaldo, type ParteDoSaldo } from '@/services/bancosHoras/comparacao';
import { formatarHoras } from '@/components/ds/horas';
import { rotuloMesLocal } from '@/utils/controleTela';
import {
  dataHoraPlanilha,
  type Exportacao,
  type Traduzir,
  type ValorCelula,
} from '@/utils/exportarTabela';
import type {
  ComparacaoEmpresa,
  DiferencaItem,
  GrupoComparacao,
  MesComparacao,
} from '@/types/comparacao';

/** Cor do selo de cada situação */
export const TOM_SITUACAO: Record<
  NonNullable<ComparacaoEmpresa['situacao']>,
  'success' | 'info' | 'danger'
> = {
  identico: 'success',
  soma_confere: 'success',
  explicada: 'info',
  divergente: 'danger',
};

/** Grupo dos indicadores: liberada, depois validada, depois a situação; sem resultado, nenhum */
export function grupoDaComparacao(e: ComparacaoEmpresa): GrupoComparacao | null {
  if (e.liberacao) return 'liberada';
  if (!e.situacao) return null;
  if (e.validacao) return 'validada';
  if (e.situacao === 'identico' || e.situacao === 'soma_confere') return 'conferem';
  return e.situacao;
}

export interface FiltroComparacao {
  busca: string;
  grupo: GrupoComparacao | null;
}

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

export function filtrarComparacoes(
  lista: ComparacaoEmpresa[],
  { busca, grupo }: FiltroComparacao
): ComparacaoEmpresa[] {
  const termo = normalizar(busca);
  return lista.filter(
    (e) =>
      (!termo || normalizar(e.empresa).includes(termo)) &&
      (!grupo || grupoDaComparacao(e) === grupo)
  );
}

const MEDIDAS = ['consumo', 'requerimentos', 'reajustes', 'saldo', 'repasse', 'excedente'] as const;
type Medida = (typeof MEDIDAS)[number];

/** Unidades com algum valor nos meses (o contrato da empresa); sem nada, horas */
export function unidadesDosMeses(meses: MesComparacao[]): Unidade[] {
  const usadas = (['horas', 'tickets'] as Unidade[]).filter((u) =>
    meses.some((m) =>
      MEDIDAS.some((medida) => m.legado[u][medida] !== 0 || m.novo[u][medida] !== 0)
    )
  );
  return usadas.length > 0 ? usadas : ['horas'];
}

// ---------------------------------------------------------------------------
// Exportação
// ---------------------------------------------------------------------------

/** Horas na planilha com o hífen comum, para o Excel não ler um caractere estranho */
const horas = (minutos: number | null | undefined, opcoes?: { sinal: 'sempre' }) =>
  minutos === null || minutos === undefined
    ? null
    : formatarHoras(minutos, opcoes).replace('−', '-');

const coluna = <T>(rotulo: string, valor: (linha: T) => ValorCelula) => ({ rotulo, valor });

export function exportacaoComparacao(lista: ComparacaoEmpresa[], t: Traduzir): Exportacao {
  const a = (chave: string) => t(`comparacaoBancosHoras.${chave}`);
  const c = coluna<ComparacaoEmpresa>;
  return {
    arquivo: a('exportar.arquivo'),
    titulo: a('titulo'),
    abas: [
      {
        nome: a('titulo'),
        linhas: lista,
        colunas: [
          c(a('colunas.empresa'), (e) => e.empresa),
          c(a('colunas.bancos'), (e) => e.bancosAtivos),
          c(a('colunas.meses'), (e) => e.mesesComparados),
          c(t('fase3Comum.situacao'), (e) =>
            e.situacao ? a(`situacoes.${e.situacao}`) : a('semResultado')
          ),
          c(a('colunas.consumoLegado'), (e) => horas(e.consumoLegadoMinutos)),
          c(a('colunas.consumoNovo'), (e) => horas(e.consumoNovoMinutos)),
          c(a('colunas.diferenca'), (e) =>
            horas(e.consumoNovoMinutos - e.consumoLegadoMinutos, { sinal: 'sempre' })
          ),
          c(a('exportar.colunas.ticketsLegado'), (e) => e.consumoLegadoTickets),
          c(a('exportar.colunas.ticketsNovo'), (e) => e.consumoNovoTickets),
          c(a('exportar.colunas.validadaPor'), (e) => e.validacao?.por),
          c(a('exportar.colunas.validadaEm'), (e) => dataHoraPlanilha(e.validacao?.em ?? null)),
          c(a('exportar.colunas.calculadoEm'), (e) => dataHoraPlanilha(e.calculadoEm)),
          c(a('exportar.colunas.erro'), (e) => e.erro),
        ],
      },
    ],
  };
}

interface LinhaItem {
  mes: MesComparacao;
  item: DiferencaItem;
}

/** Detalhe de uma empresa: o mês a mês e as diferenças por item */
export function exportacaoMesesComparacao(
  empresa: string,
  meses: MesComparacao[],
  t: Traduzir,
  idioma: string
): Exportacao {
  const a = (chave: string) => t(`comparacaoBancosHoras.${chave}`);
  const m_ = coluna<MesComparacao>;
  const i_ = coluna<LinhaItem>;
  const rotuloMes = (m: MesComparacao) => rotuloMesLocal(m.mes, idioma);
  const legado = a('exportar.colunas.legado');
  const novo = a('exportar.colunas.novo');
  const par = (rotulo: string, unidade: Unidade, medida: Medida) => [
    m_(`${rotulo} · ${legado}`, (m) =>
      unidade === 'horas' ? horas(m.legado.horas[medida]) : m.legado.tickets[medida]
    ),
    m_(`${rotulo} · ${novo}`, (m) =>
      unidade === 'horas' ? horas(m.novo.horas[medida]) : m.novo.tickets[medida]
    ),
  ];
  return {
    arquivo: `${a('exportar.arquivo')}-${empresa}`,
    titulo: `${a('titulo')} · ${empresa}`,
    abas: [
      {
        nome: a('detalhe.mesAMes'),
        linhas: meses,
        colunas: [
          m_(a('colunasMes.mes'), rotuloMes),
          m_(t('fase3Comum.situacao'), (m) => a(`situacoesMes.${m.situacao}`)),
          m_(a('colunasMes.consumoLegado'), (m) => horas(m.legado.horas.consumo)),
          m_(a('colunasMes.consumoNovo'), (m) => horas(m.novo.horas.consumo)),
          m_(a('colunasMes.diferenca'), (m) =>
            horas(m.novo.horas.consumo - m.legado.horas.consumo, { sinal: 'sempre' })
          ),
          ...par(a('exportar.colunas.requerimentos'), 'horas', 'requerimentos'),
          ...par(a('exportar.colunas.reajustes'), 'horas', 'reajustes'),
          ...par(a('exportar.colunas.saldo'), 'horas', 'saldo'),
          ...par(a('exportar.colunas.repasse'), 'horas', 'repasse'),
          ...par(a('exportar.colunas.excedente'), 'horas', 'excedente'),
          ...par(a('exportar.colunas.tickets'), 'tickets', 'consumo'),
          m_(a('colunasMes.porBanco'), (m) =>
            m.novo.porBanco.map((b) => `${b.nome} ${horas(b.minutos)}`).join(' · ')
          ),
          m_(a('exportar.colunas.origemSaldo'), (m) =>
            m.origemSaldo ? rotuloMesLocal(m.origemSaldo, idioma) : null
          ),
        ],
      },
      {
        nome: a('exportar.abaDiferencas'),
        linhas: meses.flatMap((m) => m.itens.map((item): LinhaItem => ({ mes: m, item }))),
        colunas: [
          i_(a('colunasMes.mes'), (l) => rotuloMes(l.mes)),
          i_(a('colunasItem.chamado'), (l) => l.item.chamado),
          i_(a('colunasItem.tarefa'), (l) => l.item.tarefa),
          i_(a('colunasItem.data'), (l) => dataHoraPlanilha(l.item.data)),
          i_(a('colunasItem.grupo'), (l) => l.item.grupo),
          i_(`${a('exportar.colunas.horas')} · ${legado}`, (l) => horas(l.item.minutosLegado)),
          i_(`${a('exportar.colunas.horas')} · ${novo}`, (l) => horas(l.item.minutosNovo)),
          i_(`${a('exportar.colunas.tickets')} · ${legado}`, (l) => l.item.ticketsLegado),
          i_(`${a('exportar.colunas.tickets')} · ${novo}`, (l) => l.item.ticketsNovo),
          i_(a('colunasItem.motivo'), (l) => a(`motivos.${l.item.motivo}`)),
          i_(a('exportar.colunas.explicado'), (l) =>
            a(l.item.explicado ? 'explicado' : 'semExplicacao')
          ),
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Por que o saldo difere
// ---------------------------------------------------------------------------

const indiceMes = (m: MesAno) => m.ano * 12 + m.mes;

/** Uma parte da diferença de saldo do mês, com o que a tela precisa para explicá-la */
export interface LinhaSaldo {
  parte: ParteDoSaldo;
  /** Efeito no saldo do novo em relação ao legado */
  valor: number;
  /** Lados da medida: o repasse do mês anterior (herdado), ou o próprio valor do mês */
  legado?: number;
  novo?: number;
  /** herdado e legado_sem_repasse: o mês de onde vem o repasse */
  mesAnterior?: MesAno;
  /** herdado: a diferença de saldo do mês anterior e quanto dela passou */
  saldoAnterior?: number;
  percentual?: number | null;
  /** legado_sem_repasse e novo_sem_repasse: o que o mês recebeu e o que o anterior repassou */
  recebido?: number;
  repassado?: number;
  /** legado_sem_repasse: o legado fechou este mês antes do anterior */
  foraDeOrdem?: { fechadoEm: string; anteriorFechadoEm: string };
  /** consumo: os chamados dos itens com diferença, com as tarefas */
  chamados?: { chamado: string; tarefas: string[] }[];
}

export interface ExplicacaoSaldo {
  legado: number;
  novo: number;
  diferenca: number;
  linhas: LinhaSaldo[];
}

function chamadosDosItens(mes: MesComparacao): { chamado: string; tarefas: string[] }[] {
  const porChamado = new Map<string, Set<string>>();
  for (const i of mes.itens) {
    if (i.fonte !== 'apontamento' || !i.chamado) continue;
    const tarefas = porChamado.get(i.chamado) ?? new Set<string>();
    if (i.tarefa) tarefas.add(i.tarefa);
    porChamado.set(i.chamado, tarefas);
  }
  return [...porChamado.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chamado, tarefas]) => ({ chamado, tarefas: [...tarefas].sort() }));
}

/**
 * De onde vem a diferença de saldo de horas do mês (composicaoDoSaldo), com o mês anterior
 * só quando é o imediatamente anterior. Null se o saldo é igual ou o mês foi gravado sem
 * a baseline (antes de 12/2026: o Recalcular grava de novo).
 */
export function explicacaoDoSaldo(
  mes: MesComparacao,
  anterior: MesComparacao | null
): ExplicacaoSaldo | null {
  const l = mes.legado.horas;
  const n = mes.novo.horas;
  if (l.saldo === n.saldo) return null;
  const seguido = anterior && indiceMes(mes.mes) - indiceMes(anterior.mes) === 1 ? anterior : null;
  const partes = composicaoDoSaldo('horas', mes, seguido);
  if (!partes) return null;

  const linhas = partes.map((p): LinhaSaldo => {
    switch (p.parte) {
      case 'herdado': {
        const saldoAnterior = seguido!.novo.horas.saldo - seguido!.legado.horas.saldo;
        const percentual = saldoAnterior ? (p.valor / saldoAnterior) * 100 : null;
        return {
          ...p,
          mesAnterior: seguido!.mes,
          saldoAnterior,
          percentual:
            percentual !== null &&
            Number.isInteger(percentual) &&
            percentual > 0 &&
            percentual <= 100
              ? percentual
              : null,
          legado: seguido!.legado.horas.repasse,
          novo: seguido!.novo.horas.repasse,
        };
      }
      case 'repasse_recebido':
        return { ...p, legado: l.repasseAnterior, novo: n.repasseAnterior };
      case 'legado_sem_repasse': {
        const anteriorFechadoEm = seguido!.fechamentoLegadoEm;
        const foraDeOrdem =
          Date.parse(mes.fechamentoLegadoEm) < Date.parse(anteriorFechadoEm)
            ? { fechadoEm: mes.fechamentoLegadoEm, anteriorFechadoEm }
            : undefined;
        return {
          ...p,
          mesAnterior: seguido!.mes,
          recebido: l.repasseAnterior,
          repassado: seguido!.legado.horas.repasse,
          ...(foraDeOrdem ? { foraDeOrdem } : {}),
        };
      }
      case 'novo_sem_repasse':
        return {
          ...p,
          mesAnterior: seguido!.mes,
          recebido: n.repasseAnterior,
          repassado: seguido!.novo.horas.repasse,
        };
      case 'baseline':
        return { ...p, legado: l.baseline, novo: n.baseline };
      case 'consumo':
        return { ...p, legado: l.consumo, novo: n.consumo, chamados: chamadosDosItens(mes) };
      case 'requerimentos':
      case 'reajustes':
        return { ...p, legado: l[p.parte], novo: n[p.parte] };
      default:
        return { ...p };
    }
  });
  return { legado: l.saldo, novo: n.saldo, diferenca: n.saldo - l.saldo, linhas };
}

/**
 * Consumo que o novo conta a mais em apontamentos alterados no Aranda depois do fechamento
 * do legado (motivo duracao_alterada): a diferença de consumo menos a dos outros itens.
 */
export function duracaoAlteradaDoMes(
  mes: MesComparacao
): { minutos: number; chamados: { chamado: string; alteradoEm: string | null }[] } | null {
  const alteradas = mes.itens.filter((i) => i.motivo === 'duracao_alterada');
  if (alteradas.length === 0) return null;
  const outros = mes.itens
    .filter((i) => i.fonte === 'apontamento' && i.motivo !== 'duracao_alterada')
    .reduce((s, i) => s + (i.minutosNovo ?? 0) - (i.minutosLegado ?? 0), 0);
  const porChamado = new Map<string, string | null>();
  for (const i of alteradas) {
    const chamado = i.chamado ?? '—';
    const atual = porChamado.get(chamado) ?? null;
    const em = i.alteradoEm ?? null;
    porChamado.set(chamado, !atual || (em && em > atual) ? em : atual);
  }
  return {
    minutos: mes.novo.horas.consumo - mes.legado.horas.consumo - outros,
    chamados: [...porChamado.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([chamado, alteradoEm]) => ({ chamado, alteradoEm })),
  };
}
