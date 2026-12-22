/**
 * Recálculo dos fechamentos do modelo novo depois da carga retroativa de Produto/Módulo dos
 * requerimentos (scripts/carga_requerimentos_produto_modulo.sql, 21/12/2026).
 *
 * A carga gravou em requerimentos_bancos o banco de 411 requerimentos já enviados. Os meses
 * já fechados não se recalculam sozinhos: o fechamento guarda a divisão por banco de quando
 * foi feito, e o repasse dele abre o mês seguinte. Aqui, para cada empresa:
 *
 *   1. calcula a cadeia de meses fechados duas vezes, como a retificação: sem a carga (os
 *      requerimentos dela voltam a não ter banco gravado) e com a carga. O mês seguinte parte
 *      do repasse do anterior recalculado, em memória, sem gravar nada;
 *   2. o mês da transição é refeito como na liberação (liberacao.ts): o total continua o do
 *      último Book do legado e a diferença fica no Banco padrão;
 *   3. a empresa entra no SQL só se, sem a carga, o cálculo bate com o que está gravado
 *      (nada além da carga mudou) e, com a carga, algo muda.
 *
 * Só lê. A gravação sai num SQL para revisar e rodar no SQL Editor (gerarSql).
 */

import type { MesAno } from '@/services/bancosHoras/calculo';
import {
  montarFechamento,
  type PayloadFechamento,
  type RepositorioFechamento,
} from '@/services/bancosHoras/fechamento';
import { montarTransicao, type RepositorioLiberacao } from '@/services/bancosHoras/liberacao';
import type { ResultadoBancoMes, ResultadoUnidade } from '@/services/bancosHoras/motorBancosHoras';
import type { RepositorioSombra } from '@/services/bancosHoras/sombra';

export interface MesARefazer {
  mes: MesAno;
  /** O mês fechado na liberação da empresa (motivo "transicao") */
  transicao: boolean;
  /** Ids das versões vigentes quando o cálculo rodou: o SQL confere que não mudaram */
  vigentes: string[];
}

export interface DependenciasRecalculo {
  motor: RepositorioFechamento;
  legado: RepositorioLiberacao & Pick<RepositorioSombra, 'fechamentosLegado'>;
}

export type Unidade = 'horas' | 'tickets';

export interface Diferenca {
  mes: MesAno;
  bancoId: string;
  banco: string;
  unidade: Unidade | null;
  campo: string;
  de: number | string | null;
  para: number | string | null;
}

/**
 * incluida_divergente: divergente que o usuário aprovou incluir. O recálculo leva, além da
 * carga, o que mudou desde o fechamento (incluirDivergentes)
 */
export type Situacao = 'incluida' | 'incluida_divergente' | 'sem_efeito' | 'divergente' | 'erro';

const VAI_PARA_O_SQL: Situacao[] = ['incluida', 'incluida_divergente'];

export interface AvaliacaoEmpresa {
  empresaId: string;
  nome: string;
  situacao: Situacao;
  meses: MesARefazer[];
  /** Fechamentos com a carga, na ordem dos meses (vazio em erro) */
  payloads: PayloadFechamento[];
  /** Gravado → com a carga */
  efeito: Diferenca[];
  /** Gravado → sem a carga: o que mudou desde o fechamento por outro motivo */
  divergencias: Diferenca[];
  erro?: string;
}

const indice = (m: MesAno) => m.ano * 12 + (m.mes - 1);
const chave = (bancoId: string, m: MesAno) => `${bancoId}|${m.ano}-${m.mes}`;
const mesTexto = (m: MesAno) => `${String(m.mes).padStart(2, '0')}/${m.ano}`;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

type Linha = Record<string, any>;

const unidadeDoPayload = (
  u: Linha | null | undefined,
  valorExcedente: number,
  taxa: number | null
): ResultadoUnidade | null =>
  u
    ? {
        baseline: u.baseline,
        repasseAnterior: u.repasse_anterior,
        saldoAUtilizar: u.saldo_a_utilizar,
        consumo: u.consumo,
        requerimentos: u.requerimentos,
        reajustes: u.reajustes,
        consumoTotal: u.consumo_total,
        saldo: u.saldo,
        consumidoDeOutros: u.consumido_outros,
        cedidoAOutros: u.cedido_outros,
        saldoFinal: u.saldo_final,
        repasse: u.repasse,
        excedente: u.excedente,
        valorExcedente,
        taxa,
      }
    : null;

/** O fechamento no formato em que o motor lê um mês fechado (repositorioSupabase.fechamentos) */
export function resultadoDoPayload(p: PayloadFechamento): ResultadoBancoMes[] {
  const mes = { mes: p.mes, ano: p.ano };
  return (p.bancos as Linha[]).map((b) => ({
    bancoId: b.banco_id,
    nome: b.nome_banco,
    mes,
    fechado: true,
    fimPeriodo: b.fim_periodo,
    transicaoPeriodo: b.transicao_periodo,
    percentualRepasse: b.percentual_repasse,
    horas: unidadeDoPayload(b.horas, b.valor_excedente_horas ?? 0, b.taxa_hora ?? null),
    tickets: unidadeDoPayload(b.tickets, b.valor_excedente_tickets ?? 0, b.taxa_ticket ?? null),
    valorAFaturar: b.valor_a_faturar,
    observacoes: b.observacoes ?? [],
    alertas: b.alertas ?? [],
  }));
}

/**
 * Cenário do cálculo. Sem opção, o banco como está hoje.
 *   semCarga         os requerimentos da carga sem banco gravado (como antes dela)
 *   reajustesNoBanco reajuste → banco em que ele estava (antes de mudar de banco)
 *   semReajustes     reajustes gravados depois dos fechamentos (como se não existissem)
 */
export interface OpcoesCenario {
  semCarga?: Set<string>;
  reajustesNoBanco?: Map<string, string>;
  semReajustes?: Set<string>;
}

/**
 * O repositório do motor com os meses já recalculados no lugar dos gravados e o cenário
 * pedido (opcoes). bancosDaEmpresa: para achar o reajuste que hoje está noutro banco.
 */
function repositorioDoRecalculo(
  motor: RepositorioFechamento,
  recalculados: ResultadoBancoMes[],
  opcoes: OpcoesCenario,
  bancosDaEmpresa: string[]
): RepositorioFechamento {
  const { semCarga, reajustesNoBanco, semReajustes } = opcoes;
  const existe = (r: { id?: string }) => !semReajustes || !r.id || !semReajustes.has(r.id);
  return {
    ...motor,
    async reajustes(bancoIds, de, ate) {
      if (!reajustesNoBanco || reajustesNoBanco.size === 0) {
        return (await motor.reajustes(bancoIds, de, ate)).filter(existe);
      }
      const todos = await motor.reajustes([...new Set([...bancoIds, ...bancosDaEmpresa])], de, ate);
      return todos
        .map((r) => {
          const antes = r.id ? reajustesNoBanco.get(r.id) : undefined;
          return antes ? { ...r, bancoId: antes } : r;
        })
        .filter((r) => bancoIds.includes(r.bancoId) && existe(r));
    },
    async fechamentos(bancoIds, de, ate) {
      const trocados = new Set(recalculados.map((r) => chave(r.bancoId, r.mes)));
      const gravados = (await motor.fechamentos(bancoIds, de, ate)).filter(
        (f) => !trocados.has(chave(f.bancoId, f.mes))
      );
      const novos = recalculados.filter(
        (r) =>
          bancoIds.includes(r.bancoId) &&
          indice(r.mes) >= indice(de) &&
          indice(r.mes) <= indice(ate)
      );
      return [...gravados, ...novos];
    },
    async requerimentos(empresaId, mes) {
      const linhas = await motor.requerimentos(empresaId, mes);
      if (!semCarga) return linhas;
      return linhas.map((r) =>
        semCarga.has(r.requerimentoId) ? { ...r, bancoAjustadoId: null } : r
      );
    },
  };
}

/** Refaz os meses na ordem, cada um partindo do anterior já refeito */
export async function recalcularCadeia(
  deps: DependenciasRecalculo,
  empresaId: string,
  meses: MesARefazer[],
  opcoes: OpcoesCenario = {}
): Promise<PayloadFechamento[]> {
  const recalculados: ResultadoBancoMes[] = [];
  const payloads: PayloadFechamento[] = [];
  const bancosDaEmpresa = opcoes.reajustesNoBanco?.size
    ? (await deps.motor.bancos(empresaId)).map((b) => b.bancoId)
    : [];
  for (const m of [...meses].sort((a, b) => indice(a.mes) - indice(b.mes))) {
    const repo = repositorioDoRecalculo(deps.motor, recalculados, opcoes, bancosDaEmpresa);
    let payload: PayloadFechamento | null;
    if (m.transicao) {
      // O legado pode ter fechado meses depois da liberação: a transição é o mês dela
      const [doMes] = await deps.legado.fechamentosLegado(empresaId, m.mes, m.mes);
      const legadoDoMes: RepositorioLiberacao = {
        ultimoFechamentoLegado: async () => doMes ?? null,
        itensDoLegado: (apontamentos, tickets) => deps.legado.itensDoLegado(apontamentos, tickets),
      };
      payload = await montarTransicao(repo, legadoDoMes, empresaId);
      if (!payload) {
        throw new Error(`Sem fechamento do legado para refazer a transição de ${mesTexto(m.mes)}.`);
      }
      if (payload.mes !== m.mes.mes || payload.ano !== m.mes.ano) {
        throw new Error(
          `O último mês do legado é ${mesTexto({ mes: payload.mes, ano: payload.ano })}, ` +
            `não o mês da transição (${mesTexto(m.mes)}).`
        );
      }
    } else {
      payload = await montarFechamento(repo, empresaId, m.mes, 'retificacao');
      if (!payload) throw new Error(`O mês ${mesTexto(m.mes)} não pôde ser recalculado.`);
    }
    payloads.push(payload);
    recalculados.push(...resultadoDoPayload(payload));
  }
  return payloads;
}

// ---------------------------------------------------------------------------
// Comparação
// ---------------------------------------------------------------------------

const CAMPOS: (keyof ResultadoUnidade)[] = [
  'baseline',
  'repasseAnterior',
  'consumo',
  'requerimentos',
  'reajustes',
  'consumidoDeOutros',
  'cedidoAOutros',
  'saldoFinal',
  'repasse',
  'excedente',
];

/** Minutos e tickets: abaixo de meio minuto é arredondamento */
const iguais = (a: number | null | undefined, b: number | null | undefined) =>
  Math.round(Number(a ?? 0)) === Math.round(Number(b ?? 0));

export function diferencas(
  mes: MesAno,
  de: ResultadoBancoMes[],
  para: ResultadoBancoMes[]
): Diferenca[] {
  const lista: Diferenca[] = [];
  const ids = [...new Set([...de, ...para].map((b) => b.bancoId))];
  for (const id of ids) {
    const a = de.find((b) => b.bancoId === id);
    const b = para.find((x) => x.bancoId === id);
    const banco = (a ?? b)!.nome;
    if (!a || !b) {
      lista.push({
        mes,
        bancoId: id,
        banco,
        unidade: null,
        campo: 'banco',
        de: a ? 'gravado' : 'ausente',
        para: b ? 'gravado' : 'ausente',
      });
      continue;
    }
    for (const unidade of ['horas', 'tickets'] as Unidade[]) {
      const ua = a[unidade];
      const ub = b[unidade];
      if (!ua && !ub) continue;
      if (!ua || !ub) {
        lista.push({
          mes,
          bancoId: id,
          banco,
          unidade,
          campo: 'unidade',
          de: ua ? 'sim' : 'não',
          para: ub ? 'sim' : 'não',
        });
        continue;
      }
      for (const campo of CAMPOS) {
        if (!iguais(ua[campo] as number, ub[campo] as number)) {
          lista.push({
            mes,
            bancoId: id,
            banco,
            unidade,
            campo,
            de: Math.round(Number(ua[campo] ?? 0)),
            para: Math.round(Number(ub[campo] ?? 0)),
          });
        }
      }
    }
  }
  return lista;
}

/**
 * Calcula a empresa e decide se ela entra no SQL. antes: o cenário de quando os meses foram
 * fechados (um Set são os requerimentos da carga, que antes não tinham banco gravado)
 */
export async function avaliarEmpresa(
  deps: DependenciasRecalculo,
  empresa: { id: string; nome: string },
  meses: MesARefazer[],
  antes: Set<string> | OpcoesCenario
): Promise<AvaliacaoEmpresa> {
  const cenarioAntes: OpcoesCenario = antes instanceof Set ? { semCarga: antes } : antes;
  const ordenados = [...meses].sort((a, b) => indice(a.mes) - indice(b.mes));
  const base = {
    empresaId: empresa.id,
    nome: empresa.nome,
    meses: ordenados,
    payloads: [] as PayloadFechamento[],
    efeito: [] as Diferenca[],
    divergencias: [] as Diferenca[],
  };
  try {
    const bancoIds = (await deps.motor.bancos(empresa.id)).map((b) => b.bancoId);
    const semCarga = await recalcularCadeia(deps, empresa.id, ordenados, cenarioAntes);
    const comCarga = await recalcularCadeia(deps, empresa.id, ordenados);

    const efeito: Diferenca[] = [];
    const divergencias: Diferenca[] = [];
    for (const [i, m] of ordenados.entries()) {
      const gravados = await deps.motor.fechamentos(bancoIds, m.mes, m.mes);
      divergencias.push(...diferencas(m.mes, gravados, resultadoDoPayload(semCarga[i])));
      efeito.push(...diferencas(m.mes, gravados, resultadoDoPayload(comCarga[i])));
    }

    const situacao: Situacao =
      divergencias.length > 0 ? 'divergente' : efeito.length > 0 ? 'incluida' : 'sem_efeito';
    return { ...base, situacao, payloads: comCarga, efeito, divergencias };
  } catch (e) {
    return { ...base, situacao: 'erro', erro: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Inclui no SQL as divergentes aprovadas pelo nome (o recálculo completo delas leva também o
 * que mudou desde o fechamento). Devolve os nomes que não são de nenhuma divergente.
 */
export function incluirDivergentes(
  avaliacoes: AvaliacaoEmpresa[],
  nomes: string[]
): { avaliacoes: AvaliacaoEmpresa[]; naoEncontradas: string[] } {
  const aprovadas = new Set(nomes);
  const divergentes = new Set(
    avaliacoes.filter((a) => a.situacao === 'divergente').map((a) => a.nome)
  );
  return {
    avaliacoes: avaliacoes.map((a) =>
      // Sem nada a mudar em relação ao gravado (já regravada antes), não volta para o SQL
      a.situacao === 'divergente' && aprovadas.has(a.nome) && a.efeito.length > 0
        ? { ...a, situacao: 'incluida_divergente' as const }
        : a
    ),
    naoEncontradas: nomes.filter((n) => !divergentes.has(n)),
  };
}

// ---------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------

export const MOTIVO_RECALCULO =
  'Recálculo dos fechamentos após a carga retroativa de produto/módulo dos requerimentos (21/12/2026)';

const texto = (s: string) => `'${s.replace(/'/g, "''")}'`;
const DELIMITADOR = '$fechamento$';

function jsonDoPayload(p: PayloadFechamento): string {
  const json = JSON.stringify(p);
  if (json.includes(DELIMITADOR)) throw new Error('O fechamento contém o delimitador do SQL.');
  return `${DELIMITADOR}${json}${DELIMITADOR}::jsonb`;
}

/**
 * Um BEGIN/COMMIT com todas as empresas incluídas: primeiro confere que as versões vigentes
 * ainda são as do cálculo, depois grava cada mês na ordem. A transição só é aceita com a
 * marca da liberação (app.liberacao), ligada só em volta dela.
 */
export function gerarSql(
  avaliacoes: AvaliacaoEmpresa[],
  opcoes: { motivo?: string; titulo?: string; script?: string } = {}
): string {
  const {
    motivo = MOTIVO_RECALCULO,
    titulo = 'Recálculo dos fechamentos depois da carga retroativa de Produto/Módulo',
    script = 'executar.ts',
  } = opcoes;
  const incluidas = avaliacoes.filter((a) => VAI_PARA_O_SQL.includes(a.situacao));
  const cabecalho = [
    '-- =====================================================================',
    `-- ${titulo}`,
    `-- (gerado por scripts/recalculo-fechamentos/${script} — não editar à mão).`,
    '--',
    '-- Grava uma nova versão dos meses fechados de cada empresa abaixo; a anterior',
    '-- fica no histórico. Não gera Book nem envia e-mail. Se alguma versão vigente',
    '-- mudou depois do cálculo, nada é gravado: gere o SQL de novo.',
    `-- Empresas: ${incluidas.length}`,
    '-- =====================================================================',
    '',
  ];
  if (incluidas.length === 0) {
    return [...cabecalho, '-- Nenhuma empresa a recalcular.', ''].join('\n');
  }

  const conferencias: string[] = [];
  const gravacoes: string[] = [];
  const conferidos: string[] = [];
  for (const a of incluidas) {
    for (const [i, m] of a.meses.entries()) {
      const ids = m.vigentes.map(texto).join(', ');
      conferidos.push(...m.vigentes);
      conferencias.push(
        `  -- ${a.nome} — ${mesTexto(m.mes)}`,
        `  SELECT array_agg(f.id) INTO v_ids FROM bancos_horas_fechamentos f JOIN bancos_horas b ON b.id = f.banco_id`,
        `   WHERE b.empresa_id = ${texto(a.empresaId)} AND f.ano = ${m.mes.ano} AND f.mes = ${m.mes.mes} AND f.vigente;`,
        `  IF v_ids IS NULL OR NOT (v_ids @> ARRAY[${ids}]::uuid[] AND v_ids <@ ARRAY[${ids}]::uuid[]) THEN`,
        `    RAISE EXCEPTION ${texto(`${a.nome} ${mesTexto(m.mes)}: o fechamento mudou depois do cálculo. Gere o SQL de novo.`)};`,
        '  END IF;'
      );
      const p = a.payloads[i];
      gravacoes.push(
        `-- ${a.nome} — ${mesTexto(m.mes)} (${m.transicao ? 'transição' : 'retificação'})`
      );
      if (m.transicao)
        gravacoes.push(`SELECT set_config('app.liberacao', ${texto(a.empresaId)}, true);`);
      gravacoes.push(`SELECT bancos_horas_registrar_fechamento(${jsonDoPayload(p)});`);
      if (m.transicao) gravacoes.push(`SELECT set_config('app.liberacao', '', true);`);
      gravacoes.push('');
    }
  }

  const empresasMeses = incluidas
    .flatMap((a) => a.meses.map((m) => `(${texto(a.empresaId)}::uuid, ${m.mes.ano}, ${m.mes.mes})`))
    .join(',\n         ');
  const esperados = incluidas.reduce(
    (s, a) => s + a.payloads.reduce((t, p) => t + p.bancos.length, 0),
    0
  );

  return [
    ...cabecalho,
    'BEGIN;',
    '',
    `SELECT set_config('app.origem', 'carga', true), set_config('app.motivo', ${texto(motivo)}, true);`,
    '',
    'DO $conferencia$',
    'DECLARE',
    '  v_ids UUID[];',
    'BEGIN',
    ...conferencias,
    'END',
    '$conferencia$;',
    '',
    ...gravacoes,
    'COMMIT;',
    '',
    `-- Esperado: ${esperados} fechamentos novos (um por banco e mês)`,
    'SELECT count(*) AS fechamentos_regravados',
    '  FROM bancos_horas_fechamentos f JOIN bancos_horas b ON b.id = f.banco_id',
    ' WHERE f.vigente',
    '   AND (b.empresa_id, f.ano, f.mes) IN (VALUES',
    `         ${empresasMeses})`,
    `   AND f.id <> ALL (ARRAY[${conferidos.map(texto).join(', ')}]::uuid[]);`,
    '',
  ].join('\n');
}

const hhmm = (minutos: number) => {
  const sinal = minutos < 0 ? '-' : '';
  const m = Math.abs(Math.round(minutos));
  return `${sinal}${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

const celula = (v: unknown) => String(v ?? '').replace(/[;\r\n]+/g, ',');

const valor = (d: Diferenca, v: Diferenca['de']) =>
  typeof v === 'number' && d.unidade === 'horas' ? hhmm(v) : v;

/** CSV (;) para abrir no Excel: uma linha por diferença, e uma por empresa sem diferença */
export function gerarRelatorio(avaliacoes: AvaliacaoEmpresa[]): string {
  const linhas = [
    ['empresa', 'situacao', 'tipo', 'mes', 'banco', 'unidade', 'campo', 'gravado', 'recalculado'],
  ];
  for (const a of avaliacoes) {
    const doTipo = (tipo: string, lista: Diferenca[]) =>
      lista.map((d) => [
        a.nome,
        a.situacao,
        tipo,
        mesTexto(d.mes),
        d.banco,
        d.unidade ?? '',
        d.campo,
        valor(d, d.de),
        valor(d, d.para),
      ]);
    const detalhe =
      a.situacao === 'divergente'
        ? doTipo('mudou sem a carga (fora)', a.divergencias)
        : a.situacao === 'incluida_divergente'
          ? [
              ...doTipo('mudou sem a carga', a.divergencias),
              ...doTipo('recalculado (gravado → novo)', a.efeito),
            ]
          : doTipo('efeito da carga', a.efeito);
    if (detalhe.length > 0) linhas.push(...detalhe);
    else linhas.push([a.nome, a.situacao, a.erro ?? '', '', '', '', '', '', '']);
  }
  return linhas.map((l) => l.map(celula).join(';')).join('\r\n') + '\r\n';
}
