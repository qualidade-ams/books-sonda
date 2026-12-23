/**
 * Remove do Supabase os apontamentos de chamados cancelados no Aranda.
 *
 * Quando um chamado é cancelado, o Aranda tira as tarefas dele do AMSapontamento,
 * mas não as grava em AMSTarefas_Eliminadas, e por isso a etapa de tarefas
 * eliminadas não as alcança. Esta etapa fecha essa lacuna:
 *   1. lê os chamados "Cancelled" em AMSticketsabertos;
 *   2. busca as tarefas deles em apontamentos_aranda (origem sql_server);
 *   3. mantém as que ainda estão no AMSapontamento;
 *   4. mantém as que já estão em fechamento ou retroativo do banco de horas
 *      (avisa no detalhe, para correção manual);
 *   5. apaga o resto.
 */
import sql from 'mssql';
import type { SupabaseClient } from '@supabase/supabase-js';

export const SQL_CHAMADOS_CANCELADOS = `
  SELECT DISTINCT LTRIM(RTRIM(Nro_Solicitacao)) AS Nro_Chamado
  FROM AMSticketsabertos
  WHERE Status = 'Cancelled'
    AND Nro_Solicitacao IS NOT NULL
`;

const LOTE = 100;

interface TarefaSupabase {
  id: string;
  id_externo: string;
  nro_chamado: string;
  nro_tarefa: string;
}

export interface ResultadoChamadosCancelados {
  total_chamados_cancelados: number;
  total_deletados: number;
  preservados: number;
  erros: number;
  detalhes: string[];
  ids_externos_deletados: string[];
}

const limpar = (v: unknown) => (v == null ? '' : String(v).trim());
const chave = (chamado: unknown, tarefa: unknown) => `${limpar(chamado)}|${limpar(tarefa)}`;

function emLotes<T>(itens: T[], tamanho = LOTE): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}

async function buscarTarefasNoSupabase(supabase: SupabaseClient, chamados: string[]): Promise<TarefaSupabase[]> {
  const tarefas: TarefaSupabase[] = [];
  for (const lote of emLotes(chamados)) {
    const { data, error } = await supabase
      .from('apontamentos_aranda')
      .select('id, id_externo, nro_chamado, nro_tarefa')
      .eq('origem', 'sql_server')
      .in('nro_chamado', lote);
    if (error) throw new Error(`Erro ao buscar tarefas dos chamados cancelados: ${error.message}`);
    tarefas.push(...((data as TarefaSupabase[]) ?? []));
  }
  return tarefas;
}

async function buscarChavesAindaNoAranda(pool: sql.ConnectionPool, chamados: string[]): Promise<Set<string>> {
  const chaves = new Set<string>();
  for (const lote of emLotes(chamados)) {
    const req = pool.request();
    lote.forEach((c, i) => req.input(`chamado${i}`, sql.VarChar, c));
    const parametros = lote.map((_, i) => `@chamado${i}`).join(', ');
    const r = await req.query(`
      SELECT Nro_Chamado, Nro_Tarefa
      FROM AMSapontamento
      WHERE LTRIM(RTRIM(Nro_Chamado)) IN (${parametros})
    `);
    for (const row of r.recordset) chaves.add(chave(row.Nro_Chamado, row.Nro_Tarefa));
  }
  return chaves;
}

async function buscarIdsEmUso(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const emUso = new Set<string>();
  for (const tabela of ['bancos_horas_fechamento_itens', 'bancos_horas_retroativos_itens']) {
    for (const lote of emLotes(ids)) {
      const { data, error } = await supabase
        .from(tabela)
        .select('item_id')
        .eq('tipo', 'apontamento')
        .in('item_id', lote);
      if (error) throw new Error(`Erro ao conferir ${tabela}: ${error.message}`);
      for (const row of (data as { item_id: string }[]) ?? []) emUso.add(row.item_id);
    }
  }
  return emUso;
}

export async function removerApontamentosDeChamadosCancelados(
  pool: sql.ConnectionPool,
  supabase: SupabaseClient
): Promise<ResultadoChamadosCancelados> {
  const resultado: ResultadoChamadosCancelados = {
    total_chamados_cancelados: 0,
    total_deletados: 0,
    preservados: 0,
    erros: 0,
    detalhes: [],
    ids_externos_deletados: [],
  };

  const cancelados = (await pool.request().query(SQL_CHAMADOS_CANCELADOS)).recordset
    .map((r: any) => limpar(r.Nro_Chamado))
    .filter(Boolean);
  resultado.total_chamados_cancelados = cancelados.length;
  if (cancelados.length === 0) return resultado;

  const tarefas = await buscarTarefasNoSupabase(supabase, cancelados);
  if (tarefas.length === 0) return resultado;

  const aindaNoAranda = await buscarChavesAindaNoAranda(pool, [...new Set(tarefas.map((t) => limpar(t.nro_chamado)))]);
  const sumiram = tarefas.filter((t) => !aindaNoAranda.has(chave(t.nro_chamado, t.nro_tarefa)));
  if (sumiram.length === 0) return resultado;

  const emUso = await buscarIdsEmUso(supabase, sumiram.map((t) => t.id));
  const preservadas = sumiram.filter((t) => emUso.has(t.id));
  const apagar = sumiram.filter((t) => !emUso.has(t.id));

  resultado.preservados = preservadas.length;
  if (preservadas.length > 0) {
    resultado.detalhes.push(
      `⚠️ ${preservadas.length} tarefa(s) de chamado cancelado mantida(s) por já estar(em) em fechamento ou retroativo: ` +
        preservadas.map((t) => t.id_externo).join(', ')
    );
  }

  for (const lote of emLotes(apagar)) {
    const { error } = await supabase
      .from('apontamentos_aranda')
      .delete()
      .eq('origem', 'sql_server')
      .in('id', lote.map((t) => t.id));
    if (error) {
      console.error('❌ [CHAMADOS-CANCELADOS] Erro ao apagar tarefas:', error.message);
      resultado.erros++;
      continue;
    }
    resultado.total_deletados += lote.length;
    resultado.ids_externos_deletados.push(...lote.map((t) => t.id_externo));
  }

  return resultado;
}
