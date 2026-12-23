/**
 * Validação SQL Server x Supabase das pesquisas (etapa "validacao" do sync).
 *
 * O AMSpesquisa pode ter mais de uma linha para o mesmo chamado (o Aranda grava a
 * pesquisa de novo), mas o sync guarda uma só por nro_caso. Por isso o SQL Server
 * conta chamados distintos; o total de linhas vem junto, só informativo.
 */

import type sql from 'mssql';
import type { SupabaseClient } from '@supabase/supabase-js';

const TABELA = process.env.SQL_TABLE || 'AMSpesquisa';

export const SQL_PESQUISAS = `
  SELECT
    COUNT(DISTINCT NULLIF(LTRIM(RTRIM(Nro_Caso)), '')) AS chamados,
    COUNT(*) AS linhas,
    SUM(CASE WHEN [Data_Ultima_Modificacao (Year)] IS NULL THEN 1 ELSE 0 END) AS sem_data_modificacao
  FROM ${TABELA}
  WHERE (Grupo NOT LIKE 'AMS SAP%' OR Grupo IS NULL)
    AND [Data_Fechamento (Date-Hour-Minute-Second)] >= '2026-01-01 00:00:00'
    AND LOWER(LTRIM(RTRIM(Cliente))) != 'user - ams - teste'
`;

export interface ValidacaoPesquisas {
  /** Chamados distintos no SQL Server (o que a tela compara) */
  sql_server: number;
  /** Linhas do AMSpesquisa com os mesmos filtros, só informativo */
  sql_server_linhas: number;
  supabase: number;
  diferenca: number;
  sem_data_modificacao: number;
  status: string;
  nota: string | null;
}

export async function validarPesquisas(
  pool: sql.ConnectionPool,
  supabase: SupabaseClient
): Promise<ValidacaoPesquisas> {
  const { recordset } = await pool.request().query(SQL_PESQUISAS);
  const chamadosSql = Number(recordset?.[0]?.chamados ?? 0);
  const linhasSql = Number(recordset?.[0]?.linhas ?? 0);
  const semDataModificacao = Number(recordset?.[0]?.sem_data_modificacao ?? 0);

  const { count, error } = await supabase
    .from('pesquisas_satisfacao')
    .select('*', { count: 'exact', head: true })
    .eq('origem', 'sql_server');
  if (error) throw error;

  const totalSupabase = count || 0;
  const diferenca = chamadosSql - totalSupabase;

  return {
    sql_server: chamadosSql,
    sql_server_linhas: linhasSql,
    supabase: totalSupabase,
    diferenca,
    sem_data_modificacao: semDataModificacao,
    status:
      diferenca === 0
        ? '✅ OK'
        : diferenca > 0
          ? `⚠️ Faltam ${diferenca} registros`
          : `🔄 Supabase tem ${Math.abs(diferenca)} a mais`,
    nota:
      semDataModificacao > 0
        ? `⚠️ ${semDataModificacao} registros no SQL Server sem Data_Ultima_Modificacao (não são capturados pelo sync incremental)`
        : null,
  };
}
