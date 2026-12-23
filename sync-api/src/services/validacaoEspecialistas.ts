/**
 * Validação SQL Server x Supabase dos especialistas (etapa "validacao" do sync).
 *
 * Compara só os ATIVOS: o sync não apaga quem sai do Aranda, só inativa, então os
 * inativos se acumulam no Supabase e a contagem total nunca bate.
 *
 * No SQL Server conta uma vez por chave do sync (e-mail em minúsculas; sem e-mail,
 * o nome + '|sem_email'), já que linhas repetidas viram um só especialista no Supabase.
 * A chave fica ativa se qualquer linha dela estiver ativa, como no sync.
 */

import type sql from 'mssql';
import type { SupabaseClient } from '@supabase/supabase-js';

export const SQL_ESPECIALISTAS_ATIVOS = `
  SELECT
    COUNT(DISTINCT CASE
      WHEN NULLIF(LTRIM(RTRIM(user_email)), '') IS NOT NULL THEN LOWER(LTRIM(RTRIM(user_email)))
      ELSE LOWER(LTRIM(RTRIM(user_name))) + '|sem_email'
    END) AS ativos,
    (SELECT COUNT(*) FROM AMSespecialistas) AS total
  FROM AMSespecialistas
  WHERE user_active = 1
    AND NULLIF(LTRIM(RTRIM(user_name)), '') IS NOT NULL
`;

export interface ValidacaoEspecialistas {
  /** Ativos distintos no SQL Server (o que a tela compara) */
  sql_server: number;
  /** Todas as linhas da AMSespecialistas, só informativo */
  sql_server_total: number;
  supabase: number;
  diferenca: number;
  status: string;
}

export async function validarEspecialistas(
  pool: sql.ConnectionPool,
  supabase: SupabaseClient
): Promise<ValidacaoEspecialistas> {
  const { recordset } = await pool.request().query(SQL_ESPECIALISTAS_ATIVOS);
  const ativosSql = Number(recordset?.[0]?.ativos ?? 0);
  const totalSql = Number(recordset?.[0]?.total ?? 0);

  const { count, error } = await supabase
    .from('especialistas')
    .select('*', { count: 'exact', head: true })
    .eq('origem', 'sql_server')
    .eq('status', 'ativo');
  if (error) throw error;

  const ativosSupabase = count || 0;
  const diferenca = ativosSql - ativosSupabase;

  return {
    sql_server: ativosSql,
    sql_server_total: totalSql,
    supabase: ativosSupabase,
    diferenca,
    status:
      diferenca === 0
        ? '✅ OK'
        : diferenca > 0
          ? `⚠️ Faltam ${diferenca} registros`
          : `🔄 Supabase tem ${Math.abs(diferenca)} a mais`,
  };
}
