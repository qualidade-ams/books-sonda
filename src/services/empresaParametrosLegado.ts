/**
 * Parâmetros de banco do legado (Fase 7, P1).
 *
 * Tipo de contrato, apuração, baseline e a vigência do banco antigo só existem em
 * `empresas_clientes`, congelada desde a Fase 6. A identidade da empresa (nome, status, AMS,
 * tipo de book, e-mails, SLA) vem de `empresas`; estes campos continuam vindo da tabela antiga
 * até a Fase 8. Pedir aqui só colunas que não existem em `empresas`.
 */
import { supabase } from '@/integrations/supabase/client';

type Parametros = Record<string, any>;

/** Parâmetros de uma empresa; `{}` se ela não estiver no cadastro antigo */
export async function buscarParametrosLegado(
  empresaId: string,
  colunas: string
): Promise<Parametros> {
  const { data, error } = await (supabase as any)
    .from('empresas_clientes')
    .select(colunas)
    .eq('id', empresaId)
    .maybeSingle();
  if (error) throw error;
  return data ?? {};
}

/** Parâmetros de todas as empresas, por id (a tabela antiga tem poucas centenas de linhas) */
export async function buscarParametrosLegadoPorEmpresa(
  colunas: string
): Promise<Map<string, Parametros>> {
  const { data, error } = await (supabase as any)
    .from('empresas_clientes')
    .select(`id, ${colunas}`);
  if (error) throw error;
  return new Map((data ?? []).map((linha: Parametros) => [linha.id, linha]));
}
