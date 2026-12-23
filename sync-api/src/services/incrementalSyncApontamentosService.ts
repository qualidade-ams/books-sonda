/**
 * Serviço de Sincronização Incremental de Apontamentos
 * 
 * Implementa sincronização inteligente baseada em Data_Ult_Modificacao_Geral
 * com suporte a UPSERT seguro e comparação de timestamps.
 * 
 * Regras:
 * 1. Busca maior Data_Ult_Modificacao_Geral do Supabase
 * 2. Busca TODOS os registros do SQL Server >= (maior_data - 1 dia de folga)
 * 3. Para cada registro:
 *    - Se não existe → INSERT
 *    - Se existe e data SQL > data Supabase → UPDATE
 *    - Se existe e data SQL <= data Supabase → SKIP (não sobrescrever)
 * 
 * MELHORIAS APLICADAS:
 * - Folga de 1 dia garante que nenhum registro seja perdido
 * - Busca TODOS os registros modificados (sem limite de 500)
 * - Filtro SQL usa CAST e >= para comparação correta
 * - Lógica de comparação de timestamps evita sobrescrever dados mais recentes
 */

import sql from 'mssql';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { removerApontamentosDeChamadosCancelados } from './apontamentosChamadosCanceladosService';

// Carregar variáveis de ambiente
dotenv.config();

// Validar variáveis de ambiente
if (!process.env.SUPABASE_URL) {
  throw new Error('SUPABASE_URL não está definida no arquivo .env');
}

if (!process.env.SUPABASE_SERVICE_KEY) {
  throw new Error('SUPABASE_SERVICE_KEY não está definida no arquivo .env');
}

// Cliente Supabase
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// Interface dos dados de apontamentos
interface DadosApontamentoSqlServer {
  Nro_Chamado: string;
  Tipo_Chamado: string;
  Org_Us_Final: string;
  categoria: string;
  Causa_Raiz: string;
  Solicitante: string;
  Us_Final_Afetado: string;
  Data_Abertura: Date | null;
  Data_Sistema: Date | null;
  Data_Atividade: Date | null;
  Data_Fechamento: Date | null;
  Data_Ult_Modificacao: Date | null;
  Data_Ult_Modificacao_Geral: Date | null; // ✅ Campo principal para sincronização incremental
  Data_Ult_Modificacao_tarefa: Date | null;
  Ativi_Interna: string;
  Caso_Estado: string;
  Caso_Grupo: string;
  Nro_Tarefa: string;
  Descricao_Tarefa: string;
  Tempo_Gasto_Segundos: number | null;
  Tempo_Gasto_Minutos: number | null;
  Tempo_Gasto_Horas: string;
  Item_Configuracao: string;
  Analista_Tarefa: string;
  Analista_Caso: string;
  Estado_Tarefa: string;
  Resumo_Tarefa: string;
  Grupo_Tarefa: string;
  Problema: string;
  Cod_Resolucao: string;
  LOG: Date | null;
}

/**
 * Formata data para ISO string preservando o horário local
 * @param date Data a ser formatada
 * @returns String no formato ISO ou null
 */
function formatarDataSemTimezone(date: Date | string | null | undefined): string | null {
  if (!date) return null;
  
  try {
    const dataObj = date instanceof Date ? date : new Date(date);
    
    if (isNaN(dataObj.getTime())) {
      console.error('❌ Data inválida:', date);
      return null;
    }
    
    const year = dataObj.getFullYear();
    const month = String(dataObj.getMonth() + 1).padStart(2, '0');
    const day = String(dataObj.getDate()).padStart(2, '0');
    const hours = String(dataObj.getHours()).padStart(2, '0');
    const minutes = String(dataObj.getMinutes()).padStart(2, '0');
    const seconds = String(dataObj.getSeconds()).padStart(2, '0');
    
    return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
  } catch (erro) {
    console.error('❌ Erro ao formatar data:', erro);
    return null;
  }
}

/**
 * Gerar ID único para registro de apontamento
 */
function gerarIdUnicoApontamento(registro: DadosApontamentoSqlServer): string {
  if (!registro.Nro_Chamado || registro.Nro_Chamado.trim() === '') {
    throw new Error(`Nro_Chamado é obrigatório. Registro: ${JSON.stringify(registro)}`);
  }
  
  if (!registro.Nro_Tarefa || registro.Nro_Tarefa.trim() === '') {
    throw new Error(`Nro_Tarefa é obrigatório. Registro: ${JSON.stringify(registro)}`);
  }
  
  const partes = [
    'AMSapontamento',
    registro.Nro_Chamado.trim(),
    registro.Nro_Tarefa.trim()
  ].filter(Boolean);
  
  return partes.join('|');
}

/**
 * Busca a maior Data_Ult_Modificacao_Geral já sincronizada no Supabase
 */
async function buscarUltimaDataSincronizada(): Promise<Date> {
  console.log('📅 [SYNC] Buscando última data de sincronização no Supabase...');
  
  const { data, error } = await supabase
    .from('apontamentos_aranda')
    .select('data_ult_modificacao_geral')
    .eq('origem', 'sql_server')
    .not('data_ult_modificacao_geral', 'is', null)
    .order('data_ult_modificacao_geral', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('❌ [SYNC] Erro ao buscar última data:', error);
    throw error;
  }

  if (!data || !data.data_ult_modificacao_geral) {
    // Se não houver registros, começar de 28/02/2024
    const dataInicial = new Date('2024-02-28T00:00:00.000Z');
    console.log('⚠️ [SYNC] Nenhum registro encontrado. Usando data inicial:', dataInicial.toISOString());
    return dataInicial;
  }

  const ultimaData = new Date(data.data_ult_modificacao_geral);
  console.log('✅ [SYNC] Última data sincronizada encontrada:', ultimaData.toISOString());
  console.log('🔍 [DEBUG] Tipo da última data:', typeof ultimaData);
  console.log('🔍 [DEBUG] Valor raw do Supabase:', data.data_ult_modificacao_geral);
  
  return ultimaData;
}

/**
 * Calcula data de início da sincronização com 1 dia de folga
 * IMPORTANTE: Subtrai 1 dia para garantir que nenhum registro seja perdido
 * devido a diferenças de timezone ou atualizações simultâneas
 */
function calcularDataInicioComFolga(ultimaData: Date): Date {
  const dataComFolga = new Date(ultimaData);
  dataComFolga.setDate(dataComFolga.getDate() - 1); // Subtrair 1 dia de folga
  
  console.log('📅 [SYNC] ========================================');
  console.log('📅 [SYNC] CÁLCULO DE DATA DE INÍCIO:');
  console.log(`📅 [SYNC] Última sincronização real: ${ultimaData.toISOString()}`);
  console.log(`📅 [SYNC] Data de início (com folga): ${dataComFolga.toISOString()}`);
  console.log('📅 [SYNC] ⚠️ Folga de 1 dia garante que nenhum registro seja perdido');
  console.log('📅 [SYNC] ========================================');
  
  return dataComFolga;
}

const COLUNAS_APONTAMENTO = `
      Nro_Chamado,
      Tipo_Chamado,
      Org_Us_Final,
      categoria,
      Causa_Raiz,
      Solicitante,
      Us_Final_Afetado,
      [Data_Abertura (Date-Hour-Minute-Second)] as Data_Abertura,
      [Data_Sistema (Date-Hour-Minute-Second)] as Data_Sistema,
      [Data_Atividade (Date-Hour-Minute-Second)] as Data_Atividade,
      [Data_Fechamento (Date-Hour-Minute-Second)] as Data_Fechamento,
      [Data_Ult_Modificacao (Date-Hour-Minute-Second)] as Data_Ult_Modificacao,
      Data_Ult_Modificacao_Geral,
      [Data_Ult_Modificacao_tarefa (Date-Hour-Minute-Second)] as Data_Ult_Modificacao_tarefa,
      Ativi_Interna,
      Caso_Estado,
      Caso_Grupo,
      Nro_Tarefa,
      Descricao_Tarefa,
      Tempo_Gasto_Segundos,
      Tempo_Gasto_Minutos,
      Tempo_Gasto_Horas,
      Item_Configuracao,
      Analista_Tarefa,
      Analista_Caso,
      Estado_Tarefa,
      Resumo_Tarefa,
      Grupo_Tarefa,
      Problema,
      Cod_Resolucao,
      LOG`;

// Reconciliação por chave: janela de atividade conferida e tamanho do lote de busca
const DIAS_RECONCILIACAO = 60;
const LOTE_CHAVES_RECONCILIACAO = 100;

/**
 * Tarefas com atividade nos últimos DIAS_RECONCILIACAO dias que estão no SQL Server
 * e não no Supabase.
 *
 * Cobre a tarefa que entra no AMSapontamento depois que a janela incremental já
 * passou pela sua Data_Ult_Modificacao_Geral (ex.: criada em 27/10 com atividade
 * em 29/10, aparece na origem com a data de modificação de 27/10).
 */
async function buscarTarefasFaltantes(pool: sql.ConnectionPool): Promise<DadosApontamentoSqlServer[]> {
  const corte = new Date(Date.now() - DIAS_RECONCILIACAO * 24 * 60 * 60 * 1000);

  const chavesSql = await pool.request()
    .input('dataReconciliacao', sql.DateTime, corte)
    .query(`
      SELECT Nro_Chamado, Nro_Tarefa
      FROM AMSapontamento
      WHERE [Data_Atividade (Date-Hour-Minute-Second)] >= @dataReconciliacao
        AND Nro_Chamado IS NOT NULL
        AND Nro_Tarefa IS NOT NULL
        AND (Caso_Grupo NOT LIKE 'AMS SAP%' OR Caso_Grupo IS NULL)
    `);

  // Folga de 2 dias no Supabase: data_atividade é gravada sem fuso
  const corteSupabase = new Date(corte.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const idsSupabase = new Set<string>();
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await supabase
      .from('apontamentos_aranda')
      .select('id_externo')
      .gte('data_atividade', corteSupabase)
      .order('id')
      .range(inicio, inicio + 999);
    if (error) throw error;
    (data || []).forEach((r: { id_externo: string }) => idsSupabase.add(r.id_externo));
    if (!data || data.length < 1000) break;
  }

  const faltantes = (chavesSql.recordset as { Nro_Chamado: string; Nro_Tarefa: string }[])
    .map((r) => ({ chamado: r.Nro_Chamado.trim(), tarefa: r.Nro_Tarefa.trim() }))
    .filter((c) => !idsSupabase.has(`AMSapontamento|${c.chamado}|${c.tarefa}`));

  const registros: DadosApontamentoSqlServer[] = [];
  for (let i = 0; i < faltantes.length; i += LOTE_CHAVES_RECONCILIACAO) {
    const lote = faltantes.slice(i, i + LOTE_CHAVES_RECONCILIACAO);
    const req = pool.request();
    const condicoes = lote.map((c, j) => {
      req.input(`chamado${j}`, sql.VarChar, c.chamado);
      req.input(`tarefa${j}`, sql.VarChar, c.tarefa);
      return `(Nro_Chamado = @chamado${j} AND Nro_Tarefa = @tarefa${j})`;
    });
    const result = await req.query(`
      SELECT
        ${COLUNAS_APONTAMENTO}
      FROM AMSapontamento
      WHERE ${condicoes.join(' OR ')}
    `);
    registros.push(...(result.recordset as DadosApontamentoSqlServer[]));
  }

  return registros;
}

/**
 * Busca registros do SQL Server modificados após a data especificada
 * IMPORTANTE: Busca TODOS os registros modificados (sem limite)
 */
async function buscarRegistrosModificados(
  pool: sql.ConnectionPool,
  dataInicio: Date,
  limite: number = 0 // 0 = sem limite, busca todos
): Promise<DadosApontamentoSqlServer[]> {
  console.log(`📊 [SYNC] Buscando TODOS os registros modificados após ${dataInicio.toISOString()}...`);
  
  // ✅ CORREÇÃO CRÍTICA: Buscar TODOS os registros (sem TOP/limite)
  // Se limite = 0, busca todos; caso contrário, usa o limite especificado
  const topClause = limite > 0 ? `TOP ${limite}` : '';
  
  const query = `
    SELECT ${topClause}
      ${COLUNAS_APONTAMENTO}
    FROM AMSapontamento
    WHERE CAST(Data_Ult_Modificacao_Geral AS DATETIME) >= @dataInicio
      AND Data_Ult_Modificacao_Geral IS NOT NULL
      AND (Caso_Grupo NOT LIKE 'AMS SAP%' OR Caso_Grupo IS NULL)
    ORDER BY CAST(Data_Ult_Modificacao_Geral AS DATETIME) ASC
  `;

  console.log(`🔍 [DEBUG] Executando query principal ${limite > 0 ? `com limite de ${limite}` : 'SEM LIMITE (todos os registros)'}...`);
  
  const result = await pool.request()
    .input('dataInicio', sql.DateTime, dataInicio)
    .query(query);

  console.log(`✅ [SYNC] ${result.recordset.length} registros encontrados no SQL Server`);
  console.log(`📅 [SYNC] Filtro aplicado: CAST(Data_Ult_Modificacao_Geral AS DATETIME) >= ${dataInicio.toISOString()}`);
  
  // Log dos primeiros 3 e últimos 3 registros para debug
  if (result.recordset.length > 0) {
    console.log('📋 [SYNC] Primeiros 3 registros encontrados:');
    result.recordset.slice(0, 3).forEach((reg: any, idx: number) => {
      console.log(`   ${idx + 1}. ${reg.Nro_Chamado}/${reg.Nro_Tarefa} - Data: ${reg.Data_Ult_Modificacao_Geral}`);
    });
    
    if (result.recordset.length > 3) {
      console.log('📋 [SYNC] Últimos 3 registros encontrados:');
      result.recordset.slice(-3).forEach((reg: any, idx: number) => {
        console.log(`   ${result.recordset.length - 2 + idx}. ${reg.Nro_Chamado}/${reg.Nro_Tarefa} - Data: ${reg.Data_Ult_Modificacao_Geral}`);
      });
    }
  }
  
  return result.recordset as DadosApontamentoSqlServer[];
}

/**
 * Verifica se registro existe no Supabase e retorna data de modificação
 */
async function buscarRegistroExistente(idExterno: string): Promise<{
  existe: boolean;
  dataModificacao: Date | null;
}> {
  const { data, error } = await supabase
    .from('apontamentos_aranda')
    .select('data_ult_modificacao_geral')
    .eq('id_externo', idExterno)
    .maybeSingle();

  if (error) {
    console.error('❌ [SYNC] Erro ao buscar registro existente:', error);
    throw error;
  }

  if (!data) {
    return { existe: false, dataModificacao: null };
  }

  const dataModificacao = data.data_ult_modificacao_geral 
    ? new Date(data.data_ult_modificacao_geral)
    : null;

  return { existe: true, dataModificacao };
}

/**
 * Compara datas considerando timezone UTC
 * Retorna true se dataSqlServer > dataSupabase
 */
function deveAtualizar(dataSqlServer: Date | null, dataSupabase: Date | null): boolean {
  // Se não houver data no SQL Server, não atualizar
  if (!dataSqlServer) {
    return false;
  }

  // Se não houver data no Supabase, atualizar
  if (!dataSupabase) {
    return true;
  }

  // Comparar timestamps em UTC
  const timestampSqlServer = dataSqlServer.getTime();
  const timestampSupabase = dataSupabase.getTime();

  return timestampSqlServer > timestampSupabase;
}

/**
 * Prepara dados do apontamento para inserção/atualização
 */
function prepararDadosApontamento(registro: DadosApontamentoSqlServer) {
  return {
    origem: 'sql_server' as const,
    nro_chamado: registro.Nro_Chamado || null,
    tipo_chamado: registro.Tipo_Chamado || null,
    org_us_final: registro.Org_Us_Final || null,
    categoria: registro.categoria || null,
    causa_raiz: registro.Causa_Raiz || null,
    solicitante: registro.Solicitante || null,
    us_final_afetado: registro.Us_Final_Afetado || null,
    data_abertura: formatarDataSemTimezone(registro.Data_Abertura),
    data_sistema: formatarDataSemTimezone(registro.Data_Sistema),
    data_atividade: formatarDataSemTimezone(registro.Data_Atividade),
    data_fechamento: formatarDataSemTimezone(registro.Data_Fechamento),
    data_ult_modificacao: formatarDataSemTimezone(registro.Data_Ult_Modificacao),
    data_ult_modificacao_geral: formatarDataSemTimezone(registro.Data_Ult_Modificacao_Geral),
    data_ult_modificacao_tarefa: formatarDataSemTimezone(registro.Data_Ult_Modificacao_tarefa),
    ativi_interna: registro.Ativi_Interna || null,
    caso_estado: registro.Caso_Estado || null,
    caso_grupo: registro.Caso_Grupo || null,
    nro_tarefa: registro.Nro_Tarefa || null,
    descricao_tarefa: registro.Descricao_Tarefa || null,
    tempo_gasto_segundos: registro.Tempo_Gasto_Segundos || null,
    tempo_gasto_minutos: registro.Tempo_Gasto_Minutos || null,
    tempo_gasto_horas: registro.Tempo_Gasto_Horas || null,
    item_configuracao: registro.Item_Configuracao || null,
    analista_tarefa: registro.Analista_Tarefa || null,
    analista_caso: registro.Analista_Caso || null,
    estado_tarefa: registro.Estado_Tarefa || null,
    resumo_tarefa: registro.Resumo_Tarefa || null,
    grupo_tarefa: registro.Grupo_Tarefa || null,
    problema: registro.Problema || null,
    cod_resolucao: registro.Cod_Resolucao || null,
    log: formatarDataSemTimezone(registro.LOG)
  };
}

/**
 * Insere novo registro no Supabase
 */
async function inserirRegistro(idExterno: string, dados: any): Promise<void> {
  const { error } = await supabase
    .from('apontamentos_aranda')
    .insert({
      id_externo: idExterno,
      ...dados,
      autor_id: null,
      autor_nome: 'SQL Server Sync (Incremental)'
    });

  if (error) {
    console.error('❌ [SYNC] Erro ao inserir registro:', error);
    throw error;
  }
}

/**
 * Atualiza registro existente no Supabase
 */
async function atualizarRegistro(idExterno: string, dados: any): Promise<void> {
  const { error } = await supabase
    .from('apontamentos_aranda')
    .update(dados)
    .eq('id_externo', idExterno);

  if (error) {
    console.error('❌ [SYNC] Erro ao atualizar registro:', error);
    throw error;
  }
}

/**
 * Processa um único registro (INSERT ou UPDATE)
 */
async function processarRegistro(
  registro: DadosApontamentoSqlServer,
  index: number,
  total: number
): Promise<'inserido' | 'atualizado' | 'ignorado' | 'erro'> {
  try {
    // Validar campos obrigatórios
    if (!registro.Nro_Chamado || registro.Nro_Chamado.trim() === '') {
      console.error(`❌ [SYNC] Registro ${index + 1}/${total}: Nro_Chamado inválido`);
      return 'erro';
    }

    if (!registro.Nro_Tarefa || registro.Nro_Tarefa.trim() === '') {
      console.error(`❌ [SYNC] Registro ${index + 1}/${total}: Nro_Tarefa inválido`);
      return 'erro';
    }

    // Gerar ID único
    const idExterno = gerarIdUnicoApontamento(registro);

    // Verificar se registro existe
    const { existe, dataModificacao } = await buscarRegistroExistente(idExterno);

    // Preparar dados
    const dados = prepararDadosApontamento(registro);

    if (!existe) {
      // ✅ INSERT: Registro não existe
      await inserirRegistro(idExterno, dados);
      console.log(`✅ [SYNC] Registro ${index + 1}/${total}: INSERIDO (${registro.Nro_Chamado}/${registro.Nro_Tarefa})`);
      return 'inserido';
    }

    // Verificar se deve atualizar
    if (deveAtualizar(registro.Data_Ult_Modificacao_Geral, dataModificacao)) {
      // ✅ UPDATE: Data SQL Server > Data Supabase
      await atualizarRegistro(idExterno, dados);
      console.log(`🔄 [SYNC] Registro ${index + 1}/${total}: ATUALIZADO (${registro.Nro_Chamado}/${registro.Nro_Tarefa})`);
      console.log(`   SQL: ${registro.Data_Ult_Modificacao_Geral?.toISOString()} > Supabase: ${dataModificacao?.toISOString()}`);
      return 'atualizado';
    }

    // ⏭️ SKIP: Data SQL Server <= Data Supabase (não sobrescrever)
    console.log(`⏭️ [SYNC] Registro ${index + 1}/${total}: IGNORADO (${registro.Nro_Chamado}/${registro.Nro_Tarefa})`);
    console.log(`   SQL: ${registro.Data_Ult_Modificacao_Geral?.toISOString()} <= Supabase: ${dataModificacao?.toISOString()}`);
    return 'ignorado';

  } catch (erro) {
    console.error(`💥 [SYNC] Erro ao processar registro ${index + 1}/${total}:`, erro);
    return 'erro';
  }
}

/**
 * Sincroniza tarefas eliminadas usando a tabela AMSTarefas_Eliminadas do SQL Server.
 * 
 * Busca TODOS os registros de tarefas eliminadas na origem, verifica quais ainda existem
 * na tabela apontamentos_aranda do Supabase, e executa hard-delete dos encontrados.
 * 
 * Substitui a antiga reconciliação por comparação (reconciliarDelecoesporChamado),
 * usando a fonte oficial de deleções do Aranda.
 * 
 * @param pool Conexão com o SQL Server
 * @returns Resultado da sincronização de deleções
 */
async function sincronizarTarefasEliminadas(
  pool: sql.ConnectionPool
): Promise<{
  total_eliminadas_sql: number;
  total_deletados: number;
  erros: number;
  detalhes: string[];
  ids_externos_deletados: string[];
}> {
  const resultado = {
    total_eliminadas_sql: 0,
    total_deletados: 0,
    erros: 0,
    detalhes: [] as string[],
    ids_externos_deletados: [] as string[]
  };

  try {
    console.log('🔍 [TAREFAS-ELIMINADAS] Buscando tarefas eliminadas no SQL Server (AMSTarefas_Eliminadas)...');

    // 1. Buscar todos os registros de tarefas eliminadas no SQL Server
    // Nota: AMSTarefas_Eliminadas não possui coluna Caso_Grupo.
    // O filtro AMS SAP já é aplicado na tabela apontamentos_aranda (dados nunca são inseridos para AMS SAP).
    const querySql = `
      SELECT Nro_Chamado, Nro_Tarefa
      FROM AMSTarefas_Eliminadas
      WHERE Nro_Chamado IS NOT NULL
        AND Nro_Tarefa IS NOT NULL
    `;

    const resultSql = await pool.request().query(querySql);
    resultado.total_eliminadas_sql = resultSql.recordset.length;

    if (resultSql.recordset.length === 0) {
      console.log('⏭️ [TAREFAS-ELIMINADAS] Nenhuma tarefa eliminada encontrada no SQL Server');
      return resultado;
    }

    console.log(`📊 [TAREFAS-ELIMINADAS] ${resultSql.recordset.length} tarefas eliminadas encontradas no SQL Server`);

    // 2. Montar id_externo para cada registro eliminado
    // Nota: AMSTarefas_Eliminadas armazena Nro_Tarefa SEM prefixo "TK-",
    // mas na apontamentos_aranda o id_externo usa o formato com "TK-"
    const idsExternosEliminados: string[] = [];
    for (const row of resultSql.recordset) {
      if (row.Nro_Chamado && row.Nro_Tarefa) {
        const nroTarefa = row.Nro_Tarefa.trim();
        const nroTarefaFormatado = nroTarefa.startsWith('TK-') ? nroTarefa : `TK-${nroTarefa}`;
        const idExterno = `AMSapontamento|${row.Nro_Chamado.trim()}|${nroTarefaFormatado}`;
        idsExternosEliminados.push(idExterno);
      }
    }

    if (idsExternosEliminados.length === 0) {
      console.log('⏭️ [TAREFAS-ELIMINADAS] Nenhum id_externo válido para verificar');
      return resultado;
    }

    // 3. Processar em lotes de 50 (id_externo são strings longas, lotes maiores estouram headers HTTP)
    const BATCH_SIZE = 50;
    
    for (let batchStart = 0; batchStart < idsExternosEliminados.length; batchStart += BATCH_SIZE) {
      const batch = idsExternosEliminados.slice(batchStart, batchStart + BATCH_SIZE);

      try {
        // Buscar quais desses id_externo existem no Supabase
        const { data: registrosExistentes, error: errBusca } = await supabase
          .from('apontamentos_aranda')
          .select('id, id_externo')
          .in('id_externo', batch);

        if (errBusca) {
          console.error(`❌ [TAREFAS-ELIMINADAS] Erro ao buscar batch ${batchStart}:`, errBusca);
          resultado.erros++;
          resultado.detalhes.push(`Erro ao buscar batch ${batchStart}: ${errBusca.message}`);
          continue;
        }

        if (!registrosExistentes || registrosExistentes.length === 0) {
          continue; // Nenhum deste lote existe no Supabase, já foram deletados anteriormente
        }

        // 4. Hard-delete dos registros encontrados em lotes de 100
        const idsParaDeletar = registrosExistentes.map(r => r.id);
        const idsExternosDeletados = registrosExistentes.map(r => r.id_externo);

        const DELETE_BATCH = 100;
        for (let i = 0; i < idsParaDeletar.length; i += DELETE_BATCH) {
          const deleteBatch = idsParaDeletar.slice(i, i + DELETE_BATCH);

          const { error: errDelete } = await supabase
            .from('apontamentos_aranda')
            .delete()
            .in('id', deleteBatch);

          if (errDelete) {
            console.error('❌ [TAREFAS-ELIMINADAS] Erro ao deletar registros:', errDelete);
            resultado.erros++;
            resultado.detalhes.push(`Erro ao deletar: ${errDelete.message}`);
          } else {
            resultado.total_deletados += deleteBatch.length;
            console.log(`🗑️ [TAREFAS-ELIMINADAS] ${deleteBatch.length} registros removidos do Supabase`);
          }
        }

        // Coletar ids_externos deletados para atualizar ajustes retroativos
        resultado.ids_externos_deletados.push(...idsExternosDeletados);

      } catch (erro) {
        console.error(`❌ [TAREFAS-ELIMINADAS] Erro no batch ${batchStart}:`, erro);
        resultado.erros++;
        resultado.detalhes.push(`Erro no batch ${batchStart}: ${erro instanceof Error ? erro.message : 'Erro desconhecido'}`);
      }
    }

    if (resultado.total_deletados > 0) {
      resultado.detalhes.push(`${resultado.total_deletados} tarefas removidas do Supabase (eliminadas na origem)`);
    }

    console.log(`✅ [TAREFAS-ELIMINADAS] Concluída: ${resultado.total_eliminadas_sql} tarefas verificadas, ${resultado.total_deletados} removidas do Supabase, ${resultado.erros} erros`);

    return resultado;

  } catch (erro) {
    console.error('💥 [TAREFAS-ELIMINADAS] Erro crítico:', erro);
    resultado.erros++;
    resultado.detalhes.push(`Erro crítico: ${erro instanceof Error ? erro.message : 'Erro desconhecido'}`);
    return resultado;
  }
}

/**
 * Atualiza ajustes retroativos pendentes após apontamentos serem atualizados.
 * 
 * Quando um apontamento é atualizado (ex: data_atividade mudou de mês),
 * verifica se ele ainda pertence ao mês de referência do ajuste retroativo.
 * Se a data_atividade agora aponta para outro mês, remove do ajuste e recalcula.
 * 
 * @param idsExternosAtualizados Array de id_externo que foram atualizados neste sync
 */
async function atualizarAjustesRetroativosAposAtualizacao(
  idsExternosAtualizados: string[]
): Promise<{ ajustes_atualizados: number; ajustes_deletados: number }> {
  const resultado = { ajustes_atualizados: 0, ajustes_deletados: 0 };

  if (idsExternosAtualizados.length === 0) {
    return resultado;
  }

  console.log(`🔄 [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Verificando ajustes pendentes afetados por ${idsExternosAtualizados.length} apontamentos atualizados...`);

  try {
    // Buscar todos os ajustes retroativos pendentes
    const { data: ajustesPendentes, error: errBusca } = await supabase
      .from('banco_horas_ajustes_retroativos')
      .select('id, mes_referencia, ano_referencia, detalhes_mudanca, diferenca_minutos, valor_anterior, valor_novo, diferenca')
      .eq('status', 'pendente');

    if (errBusca) {
      console.error('❌ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Erro ao buscar ajustes pendentes:', errBusca);
      return resultado;
    }

    if (!ajustesPendentes || ajustesPendentes.length === 0) {
      console.log('ℹ️ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Nenhum ajuste pendente encontrado');
      return resultado;
    }

    const setAtualizados = new Set(idsExternosAtualizados);

    // Para cada ajuste, verificar se algum apontamento atualizado está nele
    for (const ajuste of ajustesPendentes) {
      const detalhes = ajuste.detalhes_mudanca as any;
      if (!detalhes || !detalhes.novos || !Array.isArray(detalhes.novos)) {
        continue;
      }

      const novosOriginais: any[] = detalhes.novos;

      // Encontrar apontamentos que foram atualizados neste ajuste
      const idsExternosNoAjuste = novosOriginais
        .filter((apt: any) => apt.id_externo && setAtualizados.has(apt.id_externo))
        .map((apt: any) => apt.id_externo);

      if (idsExternosNoAjuste.length === 0) {
        continue;
      }

      // Buscar os dados atuais desses apontamentos no Supabase
      const { data: apontamentosAtuais, error: errApt } = await supabase
        .from('apontamentos_aranda')
        .select('id_externo, data_atividade, tempo_gasto_minutos, nro_chamado, nro_tarefa, caso_estado, analista_tarefa')
        .in('id_externo', idsExternosNoAjuste);

      if (errApt || !apontamentosAtuais) {
        console.error(`❌ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Erro ao buscar apontamentos atuais:`, errApt);
        continue;
      }

      // Verificar quais apontamentos não pertencem mais ao mês de referência do ajuste
      const mesRef = ajuste.mes_referencia;
      const anoRef = ajuste.ano_referencia;
      const idsExternosForaDoMes: string[] = [];

      for (const apt of apontamentosAtuais) {
        if (!apt.data_atividade) {
          // Sem data_atividade → considerar fora do mês
          idsExternosForaDoMes.push(apt.id_externo);
          continue;
        }

        const dataAtividade = new Date(apt.data_atividade);
        const mesAtividade = dataAtividade.getMonth() + 1; // 1-12
        const anoAtividade = dataAtividade.getFullYear();

        if (mesAtividade !== mesRef || anoAtividade !== anoRef) {
          idsExternosForaDoMes.push(apt.id_externo);
          console.log(`📅 [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Apontamento ${apt.id_externo} mudou de ${mesRef}/${anoRef} para ${mesAtividade}/${anoAtividade}`);
        }
      }

      if (idsExternosForaDoMes.length === 0) {
        // Todos os apontamentos atualizados ainda pertencem ao mês → atualizar dados no JSONB
        const setForaDoMes = new Set(idsExternosForaDoMes);
        const novosAtualizados = novosOriginais.map((apt: any) => {
          if (!apt.id_externo || !setAtualizados.has(apt.id_externo)) return apt;
          // Atualizar com dados mais recentes
          const atualizado = apontamentosAtuais.find(a => a.id_externo === apt.id_externo);
          if (atualizado) {
            return {
              ...apt,
              data_atividade: atualizado.data_atividade,
              tempo_gasto_minutos: atualizado.tempo_gasto_minutos,
              caso_estado: atualizado.caso_estado,
              analista_tarefa: atualizado.analista_tarefa
            };
          }
          return apt;
        });

        // Recalcular minutos com dados atualizados
        const minutosRecalculados = novosAtualizados.reduce(
          (acc: number, apt: any) => acc + (apt.tempo_gasto_minutos || 0), 0
        );

        const valorAnterior = ajuste.valor_anterior || '00:00';
        const partesAnterior = valorAnterior.split(':');
        const minutosAnterior = (parseInt(partesAnterior[0]) || 0) * 60 + (parseInt(partesAnterior[1]) || 0);
        const novoTotalMinutos = minutosAnterior + minutosRecalculados;
        const hNovo = Math.floor(novoTotalMinutos / 60);
        const mNovo = novoTotalMinutos % 60;
        const valorNovo = `${String(hNovo).padStart(2, '0')}:${String(mNovo).padStart(2, '0')}`;

        const hDif = Math.floor(minutosRecalculados / 60);
        const mDif = minutosRecalculados % 60;
        const diferenca = `+${String(hDif).padStart(2, '0')}:${String(mDif).padStart(2, '0')}`;

        const { error: errUpdate } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .update({
            detalhes_mudanca: { ...detalhes, novos: novosAtualizados },
            diferenca_minutos: minutosRecalculados,
            valor_novo: valorNovo,
            diferenca: diferenca,
            updated_at: new Date().toISOString()
          })
          .eq('id', ajuste.id);

        if (!errUpdate) {
          resultado.ajustes_atualizados++;
          console.log(`✅ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Ajuste ${ajuste.id} dados atualizados`);
        }
        continue;
      }

      // Remover apontamentos que mudaram de mês
      const setForaDoMes = new Set(idsExternosForaDoMes);
      const novosRestantes = novosOriginais.filter(
        (apt: any) => !setForaDoMes.has(apt.id_externo)
      );

      console.log(`🗑️ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Ajuste ${ajuste.id}: ${idsExternosForaDoMes.length} apontamento(s) mudaram de mês`);

      if (novosRestantes.length === 0) {
        // Todos os apontamentos saíram do mês → deletar o ajuste
        const { error: errDelete } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .delete()
          .eq('id', ajuste.id);

        if (!errDelete) {
          resultado.ajustes_deletados++;
          console.log(`✅ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Ajuste ${ajuste.id} deletado (todos apontamentos mudaram de mês)`);
        }
      } else {
        // Recalcular com apontamentos restantes (atualizar dados dos que ficaram)
        const novosAtualizados = novosRestantes.map((apt: any) => {
          if (!apt.id_externo || !setAtualizados.has(apt.id_externo)) return apt;
          const atualizado = apontamentosAtuais.find(a => a.id_externo === apt.id_externo);
          if (atualizado) {
            return {
              ...apt,
              data_atividade: atualizado.data_atividade,
              tempo_gasto_minutos: atualizado.tempo_gasto_minutos,
              caso_estado: atualizado.caso_estado,
              analista_tarefa: atualizado.analista_tarefa
            };
          }
          return apt;
        });

        const minutosRestantes = novosAtualizados.reduce(
          (acc: number, apt: any) => acc + (apt.tempo_gasto_minutos || 0), 0
        );

        const valorAnterior = ajuste.valor_anterior || '00:00';
        const partesAnterior = valorAnterior.split(':');
        const minutosAnterior = (parseInt(partesAnterior[0]) || 0) * 60 + (parseInt(partesAnterior[1]) || 0);
        const novoTotalMinutos = minutosAnterior + minutosRestantes;
        const hNovo = Math.floor(novoTotalMinutos / 60);
        const mNovo = novoTotalMinutos % 60;
        const valorNovo = `${String(hNovo).padStart(2, '0')}:${String(mNovo).padStart(2, '0')}`;

        const hDif = Math.floor(minutosRestantes / 60);
        const mDif = minutosRestantes % 60;
        const diferenca = `+${String(hDif).padStart(2, '0')}:${String(mDif).padStart(2, '0')}`;

        const { error: errUpdate } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .update({
            detalhes_mudanca: { ...detalhes, novos: novosAtualizados },
            diferenca_minutos: minutosRestantes,
            valor_novo: valorNovo,
            diferenca: diferenca,
            updated_at: new Date().toISOString()
          })
          .eq('id', ajuste.id);

        if (!errUpdate) {
          resultado.ajustes_atualizados++;
          console.log(`✅ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Ajuste ${ajuste.id} recalculado: ${novosAtualizados.length} apontamentos restantes, diferença: ${diferenca}`);
        }
      }
    }

    console.log(`✅ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Concluído: ${resultado.ajustes_atualizados} ajustes atualizados, ${resultado.ajustes_deletados} ajustes deletados`);
    return resultado;

  } catch (erro) {
    console.error('❌ [AJUSTES RETROATIVOS - ATUALIZAÇÃO] Erro:', erro);
    return resultado;
  }
}

/**
 * Atualiza ajustes retroativos pendentes após deleção de apontamentos.
 * 
 * Para cada ajuste retroativo com status 'pendente', verifica se algum dos
 * apontamentos em detalhes_mudanca.novos foi deletado. Se sim:
 * - Remove os apontamentos deletados da lista de novos
 * - Se a lista ficar vazia, deleta o ajuste retroativo
 * - Se ainda restarem apontamentos, recalcula diferenca_minutos e valor_novo
 * 
 * @param idsExternosDeletados Array de id_externo que foram removidos de apontamentos_aranda
 */
async function atualizarAjustesRetroativosAposDeleção(
  idsExternosDeletados: string[]
): Promise<{ ajustes_atualizados: number; ajustes_deletados: number }> {
  const resultado = { ajustes_atualizados: 0, ajustes_deletados: 0 };

  if (idsExternosDeletados.length === 0) {
    return resultado;
  }

  console.log(`🔄 [AJUSTES RETROATIVOS] Verificando ajustes pendentes afetados por ${idsExternosDeletados.length} apontamentos deletados...`);

  try {
    // Buscar todos os ajustes retroativos pendentes
    const { data: ajustesPendentes, error: errBusca } = await supabase
      .from('banco_horas_ajustes_retroativos')
      .select('id, detalhes_mudanca, diferenca_minutos, valor_anterior, valor_novo, diferenca')
      .eq('status', 'pendente');

    if (errBusca) {
      console.error('❌ [AJUSTES RETROATIVOS] Erro ao buscar ajustes pendentes:', errBusca);
      return resultado;
    }

    if (!ajustesPendentes || ajustesPendentes.length === 0) {
      console.log('ℹ️ [AJUSTES RETROATIVOS] Nenhum ajuste pendente encontrado');
      return resultado;
    }

    const setDeletados = new Set(idsExternosDeletados);

    for (const ajuste of ajustesPendentes) {
      const detalhes = ajuste.detalhes_mudanca as any;
      if (!detalhes || !detalhes.novos || !Array.isArray(detalhes.novos)) {
        continue;
      }

      // Verificar se algum apontamento do ajuste foi deletado
      const novosOriginais: any[] = detalhes.novos;
      const novosRestantes = novosOriginais.filter(
        (apt: any) => !setDeletados.has(apt.id_externo)
      );

      // Se nenhum apontamento foi deletado deste ajuste, pular
      if (novosRestantes.length === novosOriginais.length) {
        continue;
      }

      const removidos = novosOriginais.length - novosRestantes.length;
      console.log(`🗑️ [AJUSTES RETROATIVOS] Ajuste ${ajuste.id}: ${removidos} apontamento(s) deletado(s) da lista`);

      if (novosRestantes.length === 0) {
        // Todos os apontamentos foram deletados → deletar o ajuste retroativo
        const { error: errDelete } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .delete()
          .eq('id', ajuste.id);

        if (errDelete) {
          console.error(`❌ [AJUSTES RETROATIVOS] Erro ao deletar ajuste ${ajuste.id}:`, errDelete);
        } else {
          resultado.ajustes_deletados++;
          console.log(`✅ [AJUSTES RETROATIVOS] Ajuste ${ajuste.id} deletado (todos apontamentos foram removidos na origem)`);
        }
      } else {
        // Alguns apontamentos restam → recalcular diferença
        const minutosRestantes = novosRestantes.reduce(
          (acc: number, apt: any) => acc + (apt.tempo_gasto_minutos || 0), 0
        );

        // Recalcular valor_novo baseado em valor_anterior + minutosRestantes
        const valorAnterior = ajuste.valor_anterior || '00:00';
        const partesAnterior = valorAnterior.split(':');
        const minutosAnterior = (parseInt(partesAnterior[0]) || 0) * 60 + (parseInt(partesAnterior[1]) || 0);
        const novoTotalMinutos = minutosAnterior + minutosRestantes;
        const hNovo = Math.floor(novoTotalMinutos / 60);
        const mNovo = novoTotalMinutos % 60;
        const valorNovo = `${String(hNovo).padStart(2, '0')}:${String(mNovo).padStart(2, '0')}`;

        // Recalcular diferenca
        const sinal = '+';
        const hDif = Math.floor(minutosRestantes / 60);
        const mDif = minutosRestantes % 60;
        const diferenca = `${sinal}${String(hDif).padStart(2, '0')}:${String(mDif).padStart(2, '0')}`;

        // Atualizar o ajuste com os dados recalculados
        const { error: errUpdate } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .update({
            detalhes_mudanca: {
              ...detalhes,
              novos: novosRestantes
            },
            diferenca_minutos: minutosRestantes,
            valor_novo: valorNovo,
            diferenca: diferenca,
            updated_at: new Date().toISOString()
          })
          .eq('id', ajuste.id);

        if (errUpdate) {
          console.error(`❌ [AJUSTES RETROATIVOS] Erro ao atualizar ajuste ${ajuste.id}:`, errUpdate);
        } else {
          resultado.ajustes_atualizados++;
          console.log(`✅ [AJUSTES RETROATIVOS] Ajuste ${ajuste.id} recalculado: ${novosRestantes.length} apontamentos restantes, diferença: ${diferenca}`);
        }
      }
    }

    console.log(`✅ [AJUSTES RETROATIVOS] Concluído: ${resultado.ajustes_atualizados} ajustes atualizados, ${resultado.ajustes_deletados} ajustes deletados`);
    return resultado;

  } catch (erro) {
    console.error('❌ [AJUSTES RETROATIVOS] Erro ao atualizar ajustes retroativos:', erro);
    return resultado;
  }
}

/**
 * Verificação de consistência: valida TODOS os ajustes retroativos pendentes.
 * 
 * Para cada ajuste pendente, busca os dados atuais dos apontamentos na `apontamentos_aranda`
 * e verifica se a `data_atividade` atual ainda pertence ao `mes_referencia/ano_referencia`.
 * 
 * Isso corrige race conditions onde:
 * - A detecção de extemporâneos gravou dados antigos no JSONB
 * - O sync atualizou `apontamentos_aranda` mas o registro foi "ignorado" em syncs subsequentes
 * 
 * @returns Contagem de ajustes corrigidos e deletados
 */
async function verificarConsistenciaAjustesRetroativos(): Promise<{
  ajustes_atualizados: number;
  ajustes_deletados: number;
}> {
  const resultado = { ajustes_atualizados: 0, ajustes_deletados: 0 };

  try {
    // Buscar todos os ajustes retroativos pendentes do tipo 'apontamento_horas'
    const { data: ajustesPendentes, error: errBusca } = await supabase
      .from('banco_horas_ajustes_retroativos')
      .select('id, mes_referencia, ano_referencia, detalhes_mudanca, diferenca_minutos, valor_anterior')
      .eq('status', 'pendente')
      .eq('tipo_dado', 'apontamento_horas');

    if (errBusca || !ajustesPendentes || ajustesPendentes.length === 0) {
      return resultado;
    }

    for (const ajuste of ajustesPendentes) {
      const detalhes = ajuste.detalhes_mudanca as any;
      if (!detalhes?.novos || !Array.isArray(detalhes.novos) || detalhes.novos.length === 0) {
        continue;
      }

      const novosOriginais: any[] = detalhes.novos;
      const idsExternos = novosOriginais
        .map((apt: any) => apt.id_externo)
        .filter(Boolean);

      if (idsExternos.length === 0) continue;

      // Buscar dados atuais desses apontamentos
      const { data: apontamentosAtuais, error: errApt } = await supabase
        .from('apontamentos_aranda')
        .select('id_externo, data_atividade, tempo_gasto_minutos, caso_estado, analista_tarefa')
        .in('id_externo', idsExternos);

      if (errApt || !apontamentosAtuais) continue;

      const mesRef = ajuste.mes_referencia;
      const anoRef = ajuste.ano_referencia;
      const idsForaDoMes: string[] = [];
      const idsExistentes = new Set(apontamentosAtuais.map(a => a.id_externo));

      for (const apt of apontamentosAtuais) {
        if (!apt.data_atividade) {
          idsForaDoMes.push(apt.id_externo);
          continue;
        }

        const dataAtividade = new Date(apt.data_atividade);
        const mesAtividade = dataAtividade.getMonth() + 1;
        const anoAtividade = dataAtividade.getFullYear();

        if (mesAtividade !== mesRef || anoAtividade !== anoRef) {
          idsForaDoMes.push(apt.id_externo);
        }
      }

      // Apontamentos que foram deletados da tabela apontamentos_aranda
      const idsDeletados = idsExternos.filter(id => !idsExistentes.has(id));
      const idsParaRemover = [...idsForaDoMes, ...idsDeletados];

      if (idsParaRemover.length === 0) {
        // Verificar se os dados no JSONB estão atualizados
        let precisaAtualizar = false;
        const novosAtualizados = novosOriginais.map((apt: any) => {
          if (!apt.id_externo) return apt;
          const atualizado = apontamentosAtuais.find(a => a.id_externo === apt.id_externo);
          if (atualizado && atualizado.data_atividade !== apt.data_atividade) {
            precisaAtualizar = true;
            return {
              ...apt,
              data_atividade: atualizado.data_atividade,
              tempo_gasto_minutos: atualizado.tempo_gasto_minutos,
              caso_estado: atualizado.caso_estado,
              analista_tarefa: atualizado.analista_tarefa
            };
          }
          return apt;
        });

        if (precisaAtualizar) {
          const minutosRecalculados = novosAtualizados.reduce(
            (acc: number, apt: any) => acc + (apt.tempo_gasto_minutos || 0), 0
          );
          const valorAnterior = ajuste.valor_anterior || '00:00';
          const partesAnterior = valorAnterior.split(':');
          const minutosAnterior = (parseInt(partesAnterior[0]) || 0) * 60 + (parseInt(partesAnterior[1]) || 0);
          const novoTotalMinutos = minutosAnterior + minutosRecalculados;
          const hNovo = Math.floor(novoTotalMinutos / 60);
          const mNovo = novoTotalMinutos % 60;
          const valorNovo = `${String(hNovo).padStart(2, '0')}:${String(mNovo).padStart(2, '0')}`;
          const hDif = Math.floor(minutosRecalculados / 60);
          const mDif = minutosRecalculados % 60;
          const diferenca = `+${String(hDif).padStart(2, '0')}:${String(mDif).padStart(2, '0')}`;

          await supabase
            .from('banco_horas_ajustes_retroativos')
            .update({
              detalhes_mudanca: { ...detalhes, novos: novosAtualizados },
              diferenca_minutos: minutosRecalculados,
              valor_novo: valorNovo,
              diferenca: diferenca,
              updated_at: new Date().toISOString()
            })
            .eq('id', ajuste.id);

          resultado.ajustes_atualizados++;
          console.log(`✅ [CONSISTÊNCIA] Ajuste ${ajuste.id} dados atualizados`);
        }
        continue;
      }

      // Filtrar apontamentos que ainda pertencem ao mês
      const setRemover = new Set(idsParaRemover);
      const novosRestantes = novosOriginais.filter(
        (apt: any) => apt.id_externo && !setRemover.has(apt.id_externo)
      );

      if (novosRestantes.length === 0) {
        // Todos os apontamentos saíram — deletar o ajuste
        const { error: errDelete } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .delete()
          .eq('id', ajuste.id);

        if (!errDelete) {
          resultado.ajustes_deletados++;
          console.log(`✅ [CONSISTÊNCIA] Ajuste ${ajuste.id} deletado (todos apontamentos fora do mês ${mesRef}/${anoRef})`);
        }
      } else {
        // Recalcular com restantes
        const minutosRestantes = novosRestantes.reduce(
          (acc: number, apt: any) => acc + (apt.tempo_gasto_minutos || 0), 0
        );
        const valorAnterior = ajuste.valor_anterior || '00:00';
        const partesAnterior = valorAnterior.split(':');
        const minutosAnterior = (parseInt(partesAnterior[0]) || 0) * 60 + (parseInt(partesAnterior[1]) || 0);
        const novoTotalMinutos = minutosAnterior + minutosRestantes;
        const hNovo = Math.floor(novoTotalMinutos / 60);
        const mNovo = novoTotalMinutos % 60;
        const valorNovo = `${String(hNovo).padStart(2, '0')}:${String(mNovo).padStart(2, '0')}`;
        const hDif = Math.floor(minutosRestantes / 60);
        const mDif = minutosRestantes % 60;
        const diferenca = `+${String(hDif).padStart(2, '0')}:${String(mDif).padStart(2, '0')}`;

        const { error: errUpdate } = await supabase
          .from('banco_horas_ajustes_retroativos')
          .update({
            detalhes_mudanca: { ...detalhes, novos: novosRestantes },
            diferenca_minutos: minutosRestantes,
            valor_novo: valorNovo,
            diferenca: diferenca,
            updated_at: new Date().toISOString()
          })
          .eq('id', ajuste.id);

        if (!errUpdate) {
          resultado.ajustes_atualizados++;
          console.log(`✅ [CONSISTÊNCIA] Ajuste ${ajuste.id} recalculado: ${idsParaRemover.length} removidos, ${novosRestantes.length} restantes`);
        }
      }
    }

    if (resultado.ajustes_atualizados > 0 || resultado.ajustes_deletados > 0) {
      console.log(`✅ [CONSISTÊNCIA] Concluído: ${resultado.ajustes_atualizados} atualizados, ${resultado.ajustes_deletados} deletados`);
    } else {
      console.log('✅ [CONSISTÊNCIA] Todos os ajustes pendentes estão consistentes');
    }

    return resultado;
  } catch (erro) {
    console.error('❌ [CONSISTÊNCIA] Erro na verificação:', erro);
    return resultado;
  }
}

/**
 * Tarefas de chamados cancelados que saíram do AMSapontamento (não passam por
 * AMSTarefas_Eliminadas). Soma em `deletados`, registra nas mensagens e devolve
 * os id_externo apagados, para a atualização dos ajustes retroativos.
 */
async function removerTarefasDeChamadosCancelados(
  pool: sql.ConnectionPool,
  resultado: { deletados: number; mensagens: string[] }
): Promise<string[]> {
  try {
    const r = await removerApontamentosDeChamadosCancelados(pool, supabase);
    resultado.deletados += r.total_deletados;
    if (r.total_deletados > 0) {
      resultado.mensagens.push(`🗑️ ${r.total_deletados} tarefa(s) de chamado(s) cancelado(s) removida(s) do Supabase`);
    }
    if (r.erros > 0) {
      resultado.mensagens.push(`⚠️ Chamados cancelados: ${r.erros} erro(s) ao apagar tarefas`);
    }
    resultado.mensagens.push(...r.detalhes);
    return r.ids_externos_deletados;
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : 'Erro desconhecido';
    console.error('❌ [SYNC] Erro ao remover tarefas de chamados cancelados:', motivo);
    resultado.mensagens.push(`⚠️ Remoção de tarefas de chamados cancelados falhou: ${motivo}`);
    return [];
  }
}

/**
 * Função principal de sincronização incremental
 * Busca TODOS os registros modificados (sem limite)
 */
export async function sincronizarApontamentosIncremental(
  pool: sql.ConnectionPool
): Promise<{
  sucesso: boolean;
  total_processados: number;
  inseridos: number;
  atualizados: number;
  ignorados: number;
  erros: number;
  deletados: number;
  mensagens: string[];
}> {
  const resultado = {
    sucesso: false,
    total_processados: 0,
    inseridos: 0,
    atualizados: 0,
    ignorados: 0,
    erros: 0,
    deletados: 0,
    mensagens: [] as string[]
  };

  try {
    console.log('🚀 [SYNC] Iniciando sincronização incremental de apontamentos...');
    resultado.mensagens.push('Iniciando sincronização incremental baseada em Data_Ult_Modificacao_Geral');

    // 1. Buscar última data sincronizada
    const ultimaData = await buscarUltimaDataSincronizada();
    console.log(`📅 [SYNC] Última sincronização: ${ultimaData.toISOString()}`);
    resultado.mensagens.push(`✅ Última sincronização: ${ultimaData.toISOString()}`);

    // 2. Calcular data de início com folga de 1 dia
    const dataInicio = calcularDataInicioComFolga(ultimaData);
    console.log(`📅 [SYNC] Data de início (com folga de 1 dia): ${dataInicio.toISOString()}`);
    console.log(`⚠️ [SYNC] Folga de 1 dia garante que nenhum registro seja perdido`);
    resultado.mensagens.push(`🔍 Buscando desde: ${dataInicio.toISOString()} (folga de 1 dia para segurança)`);
    console.log(`📅 [SYNC] Buscando registros com Data_Ult_Modificacao_Geral >= ${dataInicio.toISOString()}`);

    // 3. Buscar TODOS os registros modificados do SQL Server (sem limite)
    const registros = await buscarRegistrosModificados(pool, dataInicio, 0); // 0 = sem limite
    resultado.mensagens.push(`${registros.length} registros encontrados no SQL Server`);

    // 3.1. Reconciliação por chave: tarefas da origem que a janela incremental não alcança
    try {
      const chaves = new Set(registros.map((r) => `${r.Nro_Chamado?.trim()}|${r.Nro_Tarefa?.trim()}`));
      const faltantes = (await buscarTarefasFaltantes(pool)).filter(
        (r) => !chaves.has(`${r.Nro_Chamado?.trim()}|${r.Nro_Tarefa?.trim()}`)
      );
      if (faltantes.length > 0) {
        registros.push(...faltantes);
        resultado.mensagens.push(
          `🔎 Reconciliação: ${faltantes.length} tarefa(s) faltando no Supabase (atividade nos últimos ${DIAS_RECONCILIACAO} dias)`
        );
      }
    } catch (erro) {
      console.error('❌ [SYNC] Erro na reconciliação por chave:', erro instanceof Error ? erro.message : erro);
      resultado.mensagens.push(
        `⚠️ Reconciliação por chave falhou: ${erro instanceof Error ? erro.message : 'Erro desconhecido'}`
      );
    }
    resultado.total_processados = registros.length;

    if (registros.length === 0) {
      console.log('✅ [SYNC] Nenhum registro novo ou modificado encontrado');
      resultado.sucesso = true;
      resultado.mensagens.push('Nenhum registro novo ou modificado para sincronizar');
      
      // Mesmo sem registros novos, verificar tarefas eliminadas
      console.log('🔍 [SYNC] Iniciando sincronização de tarefas eliminadas (AMSTarefas_Eliminadas)...');
      resultado.mensagens.push('🔍 Verificando tarefas eliminadas na origem (AMSTarefas_Eliminadas)');
      
      const resultadoEliminadas = await sincronizarTarefasEliminadas(pool);
      resultado.deletados = resultadoEliminadas.total_deletados;
      
      if (resultadoEliminadas.total_eliminadas_sql > 0) {
        resultado.mensagens.push(`📊 ${resultadoEliminadas.total_eliminadas_sql} tarefas na lista de eliminadas do SQL Server`);
      }
      if (resultadoEliminadas.total_deletados > 0) {
        resultado.mensagens.push(`🗑️ ${resultadoEliminadas.total_deletados} tarefas removidas do Supabase (eliminadas na origem)`);
      }
      if (resultadoEliminadas.erros > 0) {
        resultado.mensagens.push(`⚠️ Tarefas eliminadas: ${resultadoEliminadas.erros} erros durante verificação`);
      }

      const idsDeletados = [
        ...resultadoEliminadas.ids_externos_deletados,
        ...(await removerTarefasDeChamadosCancelados(pool, resultado)),
      ];

      // Atualizar ajustes retroativos se houve deleções
      if (idsDeletados.length > 0) {
        const resultadoAjustes = await atualizarAjustesRetroativosAposDeleção(idsDeletados);
        if (resultadoAjustes.ajustes_atualizados > 0) {
          resultado.mensagens.push(`🔄 Ajustes retroativos: ${resultadoAjustes.ajustes_atualizados} recalculados`);
        }
        if (resultadoAjustes.ajustes_deletados > 0) {
          resultado.mensagens.push(`🗑️ Ajustes retroativos: ${resultadoAjustes.ajustes_deletados} removidos`);
        }
      }
      
      return resultado;
    }

    // 4. Processar cada registro
    console.log(`🔄 [SYNC] Processando ${registros.length} registros...`);
    const idsExternosAtualizados: string[] = [];
    
    for (let i = 0; i < registros.length; i++) {
      const registro = registros[i];
      
      // Log de progresso a cada 50 registros
      if (i % 50 === 0 && i > 0) {
        console.log(`📊 [SYNC] Progresso: ${i}/${registros.length} registros processados`);
      }

      const resultadoProcessamento = await processarRegistro(registro, i, registros.length);

      switch (resultadoProcessamento) {
        case 'inserido':
          resultado.inseridos++;
          break;
        case 'atualizado':
          resultado.atualizados++;
          // Coletar id_externo dos atualizados para verificar ajustes retroativos
          if (registro.Nro_Chamado && registro.Nro_Tarefa) {
            idsExternosAtualizados.push(`AMSapontamento|${registro.Nro_Chamado.trim()}|${registro.Nro_Tarefa.trim()}`);
          }
          break;
        case 'ignorado':
          resultado.ignorados++;
          break;
        case 'erro':
          resultado.erros++;
          break;
      }

      // Parar se houver muitos erros consecutivos
      if (resultado.erros >= 10) {
        console.log('🛑 [SYNC] Muitos erros detectados, parando sincronização...');
        resultado.mensagens.push('Sincronização interrompida devido a múltiplos erros');
        break;
      }
    }

    // 5. Sincronizar tarefas eliminadas (AMSTarefas_Eliminadas)
    console.log('🔍 [SYNC] Iniciando sincronização de tarefas eliminadas (AMSTarefas_Eliminadas)...');
    resultado.mensagens.push('🔍 Verificando tarefas eliminadas na origem (AMSTarefas_Eliminadas)');
    
    const resultadoEliminadas = await sincronizarTarefasEliminadas(pool);
    resultado.deletados = resultadoEliminadas.total_deletados;
    
    if (resultadoEliminadas.total_eliminadas_sql > 0) {
      resultado.mensagens.push(`📊 ${resultadoEliminadas.total_eliminadas_sql} tarefas na lista de eliminadas do SQL Server`);
    }
    if (resultadoEliminadas.total_deletados > 0) {
      resultado.mensagens.push(`🗑️ ${resultadoEliminadas.total_deletados} tarefas removidas do Supabase (eliminadas na origem)`);
    }
    if (resultadoEliminadas.erros > 0) {
      resultado.mensagens.push(`⚠️ Tarefas eliminadas: ${resultadoEliminadas.erros} erros durante verificação`);
    }
    if (resultadoEliminadas.detalhes.length > 0) {
      resultado.mensagens.push(...resultadoEliminadas.detalhes.slice(0, 10));
    }

    // 5.1. Tarefas de chamados cancelados (não aparecem em AMSTarefas_Eliminadas)
    const idsDeletados = [
      ...resultadoEliminadas.ids_externos_deletados,
      ...(await removerTarefasDeChamadosCancelados(pool, resultado)),
    ];

    // 6. Atualizar ajustes retroativos afetados pelas deleções
    if (idsDeletados.length > 0) {
      console.log(`🔄 [SYNC] Atualizando ajustes retroativos afetados por ${idsDeletados.length} apontamentos deletados...`);
      const resultadoAjustes = await atualizarAjustesRetroativosAposDeleção(idsDeletados);
      
      if (resultadoAjustes.ajustes_atualizados > 0) {
        resultado.mensagens.push(`🔄 Ajustes retroativos: ${resultadoAjustes.ajustes_atualizados} recalculados`);
      }
      if (resultadoAjustes.ajustes_deletados > 0) {
        resultado.mensagens.push(`🗑️ Ajustes retroativos: ${resultadoAjustes.ajustes_deletados} removidos (todos apontamentos excluídos na origem)`);
      }
    }

    // 6.5. Atualizar ajustes retroativos afetados por apontamentos que mudaram de mês
    if (idsExternosAtualizados.length > 0) {
      console.log(`🔄 [SYNC] Verificando ajustes retroativos afetados por ${idsExternosAtualizados.length} apontamentos atualizados...`);
      const resultadoAjustesAtualizacao = await atualizarAjustesRetroativosAposAtualizacao(idsExternosAtualizados);
      
      if (resultadoAjustesAtualizacao.ajustes_atualizados > 0) {
        resultado.mensagens.push(`🔄 Ajustes retroativos (atualização): ${resultadoAjustesAtualizacao.ajustes_atualizados} recalculados`);
      }
      if (resultadoAjustesAtualizacao.ajustes_deletados > 0) {
        resultado.mensagens.push(`🗑️ Ajustes retroativos (atualização): ${resultadoAjustesAtualizacao.ajustes_deletados} removidos (apontamentos mudaram de mês)`);
      }
    }

    // 6.6. Verificação de consistência: validar TODOS os ajustes pendentes
    // Garante que nenhum ajuste fique com apontamentos que mudaram de mês,
    // mesmo que o registro não tenha sido "atualizado" neste sync
    console.log('🔍 [SYNC] Verificação de consistência dos ajustes retroativos pendentes...');
    const resultadoConsistencia = await verificarConsistenciaAjustesRetroativos();
    if (resultadoConsistencia.ajustes_atualizados > 0) {
      resultado.mensagens.push(`🔄 Consistência ajustes: ${resultadoConsistencia.ajustes_atualizados} corrigidos`);
    }
    if (resultadoConsistencia.ajustes_deletados > 0) {
      resultado.mensagens.push(`🗑️ Consistência ajustes: ${resultadoConsistencia.ajustes_deletados} removidos`);
    }

    // 7. Resultado final
    resultado.sucesso = resultado.erros === 0;
    const mensagemFinal = `Sincronização concluída: ${resultado.inseridos} inseridos, ${resultado.atualizados} atualizados, ${resultado.ignorados} ignorados, ${resultado.deletados} deletados, ${resultado.erros} erros`;
    resultado.mensagens.push(mensagemFinal);
    
    console.log('✅ [SYNC] ' + mensagemFinal);
    console.log('📊 [SYNC] Resultado detalhado:', resultado);

    return resultado;

  } catch (erro) {
    console.error('💥 [SYNC] Erro crítico na sincronização incremental:', erro);
    resultado.sucesso = false;
    resultado.mensagens.push(`Erro crítico: ${erro instanceof Error ? erro.message : 'Erro desconhecido'}`);
    return resultado;
  }
}
