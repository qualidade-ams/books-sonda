/**
 * Acerto do banco novo com o que o legado enviou ao cliente.
 *
 * Para cada mês que o legado fechou (o Book que o cliente recebeu), compara o consumo total
 * (consumo + requerimentos − reajustes) do modelo novo, somados os bancos, com o do legado.
 * O Banco padrão fica fora quando a empresa tem outro banco no mês: ele não aparece para o
 * cliente, só recebe o que não coube nos outros (decisão do usuário, 22/12/2026).
 * A diferença vira um reajuste no mês: entrada quando o novo contou a mais, saída quando
 * contou a menos. Depois simula o banco com esses reajustes e mostra o que ainda não bate
 * no saldo e no repasse (saldo de partida, baseline, repasse: cadastro, não consumo).
 *
 * O cálculo é sempre com o banco aberto (sem os fechamentos gravados no novo): os meses
 * fechados no novo (10 e 11/2026) são refeitos depois, pelo recálculo, com os reajustes.
 */

import { estaVigente, type MesAno } from '@/services/bancosHoras/calculo';
import { comCache } from '@/services/bancosHoras/cache';
import {
  medidasDoLegado,
  medidasDoNovo,
  type MedidasMes,
  type MedidasUnidade,
} from '@/services/bancosHoras/comparacao';
import type { RepositorioFechamento } from '@/services/bancosHoras/fechamento';
import { calcularEmpresaMes, type ReajusteBanco } from '@/services/bancosHoras/motorBancosHoras';
import { INICIO_DA_COMPARACAO, type FechamentoLegado } from '@/services/bancosHoras/sombra';

export type Unidade = 'horas' | 'tickets';
const UNIDADES: Unidade[] = ['horas', 'tickets'];
const indice = (m: MesAno) => m.ano * 12 + (m.mes - 1);
export const chaveMes = (m: MesAno) => `${m.ano}-${m.mes}`;

const consumoTotal = (u: MedidasUnidade) => u.consumo + u.requerimentos - u.reajustes;

/** Consumo total do novo menos o do legado, nas unidades que os bancos do mês contam */
export function acertoDoMes(
  legado: MedidasMes,
  novo: MedidasMes,
  unidades: Unidade[]
): Record<Unidade, number> {
  const acerto: Record<Unidade, number> = { horas: 0, tickets: 0 };
  for (const u of unidades) {
    acerto[u] = Math.round(consumoTotal(novo[u]) - consumoTotal(legado[u]));
  }
  return acerto;
}

/** O banco que recebe o acerto: o único do mês ou o único banco por solução; senão, null */
export function bancoDoAcerto(vigentes: { bancoId: string; padrao: boolean }[]): string | null {
  if (vigentes.length === 1) return vigentes[0].bancoId;
  const solucoes = vigentes.filter((b) => !b.padrao);
  return solucoes.length === 1 ? solucoes[0].bancoId : null;
}

/** Entrada quando o novo contou a mais, saída quando contou a menos */
export function reajustesDoAcerto(
  acerto: Record<Unidade, number>,
  bancoId: string,
  mes: MesAno
): ReajusteBanco[] {
  const porTipo = new Map<'entrada' | 'saida', ReajusteBanco>();
  for (const u of UNIDADES) {
    const valor = acerto[u];
    if (!valor) continue;
    const tipo = valor > 0 ? 'entrada' : 'saida';
    const r = porTipo.get(tipo) ?? {
      bancoId,
      mes: mes.mes,
      ano: mes.ano,
      tipo,
      minutos: 0,
      tickets: 0,
    };
    if (u === 'horas') r.minutos = Math.abs(valor);
    else r.tickets = Math.abs(valor);
    porTipo.set(tipo, r);
  }
  return (['entrada', 'saida'] as const).filter((t) => porTipo.has(t)).map((t) => porTipo.get(t)!);
}

/** O repositório do motor com os reajustes propostos somados aos gravados */
export function comReajustesExtras(
  motor: RepositorioFechamento,
  extras: ReajusteBanco[]
): RepositorioFechamento {
  return {
    ...motor,
    async reajustes(bancoIds, de, ate) {
      const gravados = await motor.reajustes(bancoIds, de, ate);
      const propostos = extras.filter(
        (r) => bancoIds.includes(r.bancoId) && indice(r) >= indice(de) && indice(r) <= indice(ate)
      );
      return [...gravados, ...propostos];
    },
  };
}

/** Os bancos comparados com o legado: sem o Banco padrão, se houver outro banco no mês */
function bancosComparados<T extends { bancoId: string }>(bancos: T[], padrao: Set<string>): T[] {
  const outros = bancos.filter((b) => !padrao.has(b.bancoId));
  return outros.length > 0 ? outros : bancos;
}

/** Os meses com acerto acima do limite (valor absoluto): divergência alta, fica de fora */
export function mesesAcimaDoLimite<M extends Pick<MesLevantado, 'acerto'>>(
  levantamento: { meses: M[] },
  limite: { minutos: number; tickets: number }
): M[] {
  return levantamento.meses.filter(
    (m) => Math.abs(m.acerto.horas) > limite.minutos || Math.abs(m.acerto.tickets) > limite.tickets
  );
}

/** O banco como se nenhum mês estivesse fechado no novo */
const aberto = (motor: RepositorioFechamento): RepositorioFechamento => ({
  ...motor,
  fechamentos: async () => [],
});

export interface ResidualMes {
  unidade: Unidade;
  medida: 'saldo' | 'repasse';
  legado: number;
  novo: number;
}

export interface MesLevantado {
  mes: MesAno;
  unidades: Unidade[];
  legado: MedidasMes;
  novo: MedidasMes;
  acerto: Record<Unidade, number>;
  /** Banco que recebe o reajuste; null: sem banco no mês ou com mais de um banco por solução */
  bancoId: string | null;
  bancoNome: string | null;
  /** O novo não tem banco vigente no mês */
  semBanco: boolean;
  /** O mês já tem fechamento gravado no novo: o reajuste pede o recálculo dele */
  fechadoNoNovo: boolean;
  /** O que ainda difere no saldo e no repasse depois dos reajustes propostos */
  residual: ResidualMes[];
}

export interface LevantamentoEmpresa {
  empresa: { id: string; nome: string };
  meses: MesLevantado[];
  reajustes: ReajusteBanco[];
}

export interface DependenciasAcerto {
  motor: RepositorioFechamento;
  legado: {
    fechamentosLegado(empresaId: string, de: MesAno, ate: MesAno): Promise<FechamentoLegado[]>;
  };
}

export interface OpcoesAcerto {
  /** Último mês olhado; padrão: o mais recente que o legado fechou */
  ate?: MesAno;
  /** Banco que recebe o acerto quando a empresa tem mais de um banco por solução */
  bancoEscolhido?: string;
  /** Meses com fechamento gravado no novo (chaveMes) */
  fechadosNoNovo?: Set<string>;
}

export async function levantarEmpresa(
  deps: DependenciasAcerto,
  empresa: { id: string; nome: string },
  opcoes: OpcoesAcerto = {}
): Promise<LevantamentoEmpresa> {
  const ate = opcoes.ate ?? { mes: 12, ano: 2099 };
  const legado = (await deps.legado.fechamentosLegado(empresa.id, INICIO_DA_COMPARACAO, ate)).sort(
    (a, b) => indice(a.mes) - indice(b.mes)
  );

  const motor = comCache(aberto(deps.motor));
  const cadastros = await motor.bancos(empresa.id);
  const nomes = new Map(cadastros.map((b) => [b.bancoId, b.nome]));
  const padrao = new Set(cadastros.filter((b) => b.padrao).map((b) => b.bancoId));

  // 1. A diferença de cada mês e o reajuste que a acerta
  const meses: MesLevantado[] = [];
  const reajustes: ReajusteBanco[] = [];
  for (const f of legado) {
    const resultado = await calcularEmpresaMes(motor, empresa.id, f.mes);
    const novo = medidasDoNovo(bancosComparados(resultado.bancos, padrao));
    const medidasLegado = medidasDoLegado(f.snapshot);
    const acerto = acertoDoMes(medidasLegado, novo.total, novo.unidades);
    const semBanco = resultado.bancos.length === 0;

    const vigentes = cadastros.filter((b) => b.ativo && estaVigente(b, f.mes));
    let bancoId = semBanco ? null : bancoDoAcerto(vigentes);
    if (!semBanco && !bancoId && opcoes.bancoEscolhido) {
      bancoId = vigentes.some((b) => b.bancoId === opcoes.bancoEscolhido)
        ? opcoes.bancoEscolhido
        : null;
    }
    if (bancoId) reajustes.push(...reajustesDoAcerto(acerto, bancoId, f.mes));

    meses.push({
      mes: f.mes,
      unidades: novo.unidades,
      legado: medidasLegado,
      novo: novo.total,
      acerto,
      bancoId,
      bancoNome: bancoId ? (nomes.get(bancoId) ?? null) : null,
      semBanco,
      fechadoNoNovo: opcoes.fechadosNoNovo?.has(chaveMes(f.mes)) ?? false,
      residual: [],
    });
  }

  // 2. O banco com os reajustes propostos: o que ainda não bate com o legado
  const simulado = comCache(comReajustesExtras(aberto(deps.motor), reajustes));
  for (const m of meses) {
    if (m.semBanco) continue;
    const resultado = await calcularEmpresaMes(simulado, empresa.id, m.mes);
    const novo = medidasDoNovo(bancosComparados(resultado.bancos, padrao)).total;
    for (const u of m.unidades) {
      for (const medida of ['saldo', 'repasse'] as const) {
        const l = Math.round(m.legado[u][medida]);
        const n = Math.round(novo[u][medida]);
        if (l !== n) m.residual.push({ unidade: u, medida, legado: l, novo: n });
      }
    }
  }

  return { empresa, meses, reajustes };
}

// ---------------------------------------------------------------------------
// SQL dos reajustes
// ---------------------------------------------------------------------------

export const MOTIVO_ACERTO =
  'Acerto do banco novo com o saldo enviado pelo legado (levantamento de 22/12/2026)';
/** Começo da justificativa: marca os reajustes do acerto (o recálculo os procura por ela) */
export const PREFIXO_JUSTIFICATIVA = 'Acerto com o Book do legado';

const sqlTexto = (s: string) => `'${s.replace(/'/g, "''")}'`;
const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const mesAno = (m: { mes: number; ano: number }) => `${String(m.mes).padStart(2, '0')}/${m.ano}`;

function justificativa(r: ReajusteBanco): string {
  const partes = [r.minutos ? hhmm(r.minutos) : '', r.tickets ? `${r.tickets} tickets` : '']
    .filter(Boolean)
    .join(' e ');
  const sentido = r.tipo === 'entrada' ? 'a mais' : 'a menos';
  return `${PREFIXO_JUSTIFICATIVA} de ${mesAno(r)}: o banco novo contou ${partes} ${sentido} que o legado.`;
}

/**
 * Um BEGIN/COMMIT com os reajustes do acerto (origem manual). O gatilho que marca o Book
 * para retificar fica desligado na transação: os Books de 10 e 11/2026 são do legado e não
 * são reenviados; os fechamentos do novo são refeitos depois, pelo recálculo.
 */
export function gerarSqlAcerto(
  itens: { empresa: { id: string; nome: string }; reajustes: ReajusteBanco[] }[]
): string {
  const comReajuste = itens.filter((i) => i.reajustes.length > 0);
  const total = comReajuste.reduce((s, i) => s + i.reajustes.length, 0);
  if (total === 0) throw new Error('Nenhum reajuste para gravar: confira o levantamento.');
  const bancos = [...new Set(comReajuste.flatMap((i) => i.reajustes.map((r) => r.bancoId)))];
  const gatilho = 'trg_bancos_horas_reajustes_retificacao';
  // Só os bancos deste lote: um lote novo (empresas liberadas depois) não esbarra no anterior
  const doLote = `justificativa LIKE ${sqlTexto(`${PREFIXO_JUSTIFICATIVA}%`)} AND banco_id = ANY (ARRAY[${bancos.map(sqlTexto).join(', ')}]::uuid[])`;

  const valores = comReajuste.flatMap((i) => [
    `  -- ${i.empresa.nome.replace(/'/g, "''")}`,
    ...i.reajustes.map(
      (r, n) =>
        `  (${sqlTexto(r.bancoId)}, ${r.mes}, ${r.ano}, ${sqlTexto(r.tipo)}, ${r.minutos}, ${r.tickets}, 'manual', ${sqlTexto(justificativa(r))})` +
        (n === i.reajustes.length - 1 && i === comReajuste.at(-1) ? ';' : ',')
    ),
  ]);

  return [
    '-- =====================================================================',
    '-- Acerto do banco novo com o saldo enviado pelo legado',
    '-- (gerado por scripts/recalculo-fechamentos/gerar-sql-acerto-legado.ts — não editar à mão).',
    '--',
    `-- Empresas: ${comReajuste.length}; reajustes: ${total}. Depois de rodar, refaça os`,
    '-- fechamentos de 10 e 11/2026 com executar-acerto-recalculo.ts.',
    '-- =====================================================================',
    '',
    'BEGIN;',
    '',
    `SELECT set_config('app.origem', 'carga', true), set_config('app.motivo', ${sqlTexto(MOTIVO_ACERTO)}, true);`,
    '',
    'DO $conferencia$',
    'BEGIN',
    `  IF EXISTS (SELECT 1 FROM bancos_horas_reajustes WHERE ${doLote}) THEN`,
    "    RAISE EXCEPTION 'Os reajustes do acerto já foram gravados. Nada foi feito.';",
    '  END IF;',
    `  IF (SELECT count(*) FROM bancos_horas WHERE ativo AND id = ANY (ARRAY[${bancos.map(sqlTexto).join(', ')}]::uuid[])) <> ${bancos.length} THEN`,
    "    RAISE EXCEPTION 'Algum banco do acerto não existe mais ou está inativo. Gere o levantamento de novo.';",
    '  END IF;',
    'END',
    '$conferencia$;',
    '',
    `ALTER TABLE public.bancos_horas_reajustes DISABLE TRIGGER ${gatilho};`,
    '',
    'INSERT INTO bancos_horas_reajustes (banco_id, mes, ano, tipo, minutos, tickets, origem, justificativa) VALUES',
    ...valores,
    '',
    `ALTER TABLE public.bancos_horas_reajustes ENABLE TRIGGER ${gatilho};`,
    '',
    'COMMIT;',
    '',
    `-- Esperado: ${total} reajustes`,
    'SELECT count(*) AS reajustes_do_acerto FROM bancos_horas_reajustes',
    ` WHERE ${doLote};`,
    '',
  ].join('\n');
}
