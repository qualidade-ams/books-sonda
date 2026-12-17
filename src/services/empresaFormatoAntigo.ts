/**
 * Colunas de `empresas` no formato do cadastro antigo (`empresas_clientes`), para os módulos
 * religados na Fase 7 continuarem recebendo os mesmos nomes de campo.
 *
 * Os três campos renomeados no modelo novo voltam com o nome antigo por alias do PostgREST
 * (`antigo:novo`). Filtros e ordenação usam o nome NOVO (`vigencia_inicio`, `book_anexo`).
 * Os parâmetros de banco do legado não existem em `empresas` (P1) e não estão aqui.
 */
// Texto literal (não join): o supabase-js lê a lista para tipar o resultado
export const COLUNAS_EMPRESA_FORMATO_ANTIGO =
  'id, nome_completo, nome_abreviado, status, descricao_status, data_status, email_gestor, email_comercial, email_tm, tem_ams, em_projeto, tipo_book, book_personalizado, anexo:book_anexo, template_padrao, link_sharepoint, empresa_consolidadora_id, meta_sla_percentual, quantidade_minima_chamados_sla, tipo_cobranca, observacao, vigencia_inicial:vigencia_inicio, vigencia_final:vigencia_fim, created_at, updated_at' as const;
