/**
 * Serviço para gerenciamento de Books
 * Responsável por buscar, criar, atualizar e deletar books
 */

import type {
  BookData,
  BookListItem,
  BooksFiltros,
  BooksStats,
  BookGeracaoConfig,
  BooksGeracaoLoteResult,
  BookGeracaoResult,
} from '@/types/books';
import { supabase } from '@/integrations/supabase/client';
import { MESES_LABELS } from '@/types/books';
import { booksDataCollectorService } from './booksDataCollectorService';
import { bancoHorasQuarentenaService } from './bancoHorasQuarentenaService';
import { bancoHorasService } from './bancoHorasService';
import { geracaoBookLiberada } from './geracaoBookLiberada';
import type { ConsumoBancoBook } from './bookConsumoBancosService';
import { buscarParametrosLegadoPorEmpresa } from './empresaParametrosLegado';

/**
 * Empresas que recebem book: ativas, com AMS e book de qualidade (Fase 7, C4b: de `empresas`).
 * A vigência e a apuração do banco antigo vêm do cadastro antigo (parâmetros do legado, P1).
 */
async function buscarEmpresasComBook() {
  const { data: empresas, error } = await supabase
    .from('empresas')
    .select('id, nome_completo, nome_abreviado, status, tem_ams, tipo_book')
    .eq('status', 'ativo')
    .eq('tem_ams', true)
    .eq('tipo_book', 'qualidade')
    .order('nome_abreviado');
  if (error) throw error;
  if (!empresas || empresas.length === 0) return [];

  const legado = await buscarParametrosLegadoPorEmpresa(
    'dia_inicio_apuracao, dia_fim_apuracao, inicio_vigencia'
  );
  return empresas.map((empresa) => {
    const parametros = legado.get(empresa.id) ?? {};
    return {
      ...empresa,
      dia_inicio_apuracao: (parametros.dia_inicio_apuracao ?? null) as number | null,
      dia_fim_apuracao: (parametros.dia_fim_apuracao ?? null) as number | null,
      inicio_vigencia: (parametros.inicio_vigencia ?? null) as string | null,
    };
  });
}

class BooksService {
  /**
   * Lista books com filtros
   * IMPORTANTE: Lista apenas empresas que atendem aos critérios:
   * - Status: ativo
   * - tem_ams: true
   * - tipo_book: 'qualidade'
   */
  /**
   * Empresas que recebem book (mesmo critério de listarBooks: ativas, com AMS e book de qualidade).
   * Usada para escolher empresas na geração automática de books.
   */
  async listarEmpresasBook(): Promise<{ id: string; nome: string }[]> {
    const { data, error } = await supabase
      .from('empresas')
      .select('id, nome_abreviado, nome_completo')
      .eq('status', 'ativo')
      .eq('tem_ams', true)
      .eq('tipo_book', 'qualidade')
      .order('nome_abreviado');

    if (error) throw error;
    return (data || []).map((e) => ({ id: e.id, nome: e.nome_abreviado || e.nome_completo }));
  }

  /**
   * @param opcoes.propagarErro lança o erro em vez de devolver a lista de exemplo
   *   (a geração automática de books não pode processar empresas fictícias)
   */
  async listarBooks(
    filtros: BooksFiltros,
    opcoes?: { propagarErro?: boolean }
  ): Promise<BookListItem[]> {
    try {
      // PASSO 1: Buscar empresas que atendem aos critérios
      let empresas: Awaited<ReturnType<typeof buscarEmpresasComBook>>;
      try {
        empresas = await buscarEmpresasComBook();
      } catch (empresasError) {
        console.error('Erro ao buscar empresas:', (empresasError as any)?.message);
        throw empresasError;
      }

      if (!empresas || empresas.length === 0) {
        console.log(
          'Nenhuma empresa encontrada com os critérios: ativo + tem_ams + tipo_book qualidade'
        );
        return [];
      }

      // PASSO 1.5: Filtrar empresas cuja vigência já havia iniciado no mês de referência
      // O mês de referência é filtros.mes/filtros.ano (o book de Maio/2026 tem referência Abril/2026)
      // A empresa só aparece se inicio_vigencia <= último dia do mês de referência
      const empresasFiltradas = empresas.filter((empresa) => {
        if (!empresa.inicio_vigencia) return true; // Sem vigência definida = sempre visível

        const [anoVigencia, mesVigencia] = empresa.inicio_vigencia.split('-').map(Number);

        // Empresa aparece se o mês de referência >= mês de início da vigência
        if (filtros.ano > anoVigencia) return true;
        if (filtros.ano === anoVigencia && filtros.mes >= mesVigencia) return true;

        return false;
      });

      console.log(
        `📊 Empresas encontradas: ${empresas.length} total, ${empresasFiltradas.length} com vigência válida para ${String(filtros.mes).padStart(2, '0')}/${filtros.ano}`
      );

      // PASSO 2: Buscar books existentes para o período
      const { data: booksExistentes, error: booksError } = await (supabase as any)
        .from('books')
        .select(
          'id, empresa_id, mes, ano, status, created_at, updated_at, pdf_url, versao_atual, enviado_em, enviado_por, destinatarios_envio'
        )
        .eq('mes', filtros.mes)
        .eq('ano', filtros.ano);

      if (booksError) {
        console.error('Erro ao buscar books:', booksError);
        // Continua mesmo com erro - mostra empresas sem books
      }

      // PASSO 3: Criar mapa de books por empresa_id
      const booksMap = new Map<string, any>();
      (booksExistentes || []).forEach((book) => {
        booksMap.set(book.empresa_id, book);
      });

      // PASSO 4: Montar lista combinando empresas com books (se existirem)
      let books: BookListItem[] = empresasFiltradas.map((empresa) => {
        const book = booksMap.get(empresa.id);

        return {
          id: book?.id || `temp-${empresa.id}`, // ID temporário se não tem book
          empresa_id: empresa.id,
          empresa_nome: empresa.nome_completo,
          empresa_nome_abreviado: empresa.nome_abreviado,
          mes: filtros.mes,
          ano: filtros.ano,
          status: book?.status || 'pendente',
          data_geracao: book?.created_at,
          data_atualizacao: book?.updated_at,
          pdf_url: book?.pdf_url,
          tem_dados:
            book?.status === 'gerado' ||
            book?.status === 'enviado' ||
            book?.status === 'desatualizado',
          versao_atual: book?.versao_atual || 1,
          enviado_em: book?.enviado_em,
          enviado_por: book?.enviado_por,
          destinatarios_envio: book?.destinatarios_envio,
          dia_inicio_apuracao: (empresa as any).dia_inicio_apuracao ?? 1,
          dia_fim_apuracao: (empresa as any).dia_fim_apuracao ?? 0,
        };
      });

      // PASSO 5: Aplicar filtros adicionais
      if (filtros.status && filtros.status.length > 0) {
        books = books.filter((b) => filtros.status!.includes(b.status));
      }

      if (filtros.busca) {
        const busca = filtros.busca.toLowerCase();
        books = books.filter(
          (b) =>
            b.empresa_nome.toLowerCase().includes(busca) ||
            (b.empresa_nome_abreviado && b.empresa_nome_abreviado.toLowerCase().includes(busca))
        );
      }

      if (filtros.apenas_com_dados) {
        books = books.filter((b) => b.tem_dados);
      }

      console.log(
        `📊 Books listados: ${books.length} empresas (${booksExistentes?.length || 0} com books gerados)`
      );

      return books;
    } catch (error) {
      console.error('Erro ao listar books:', error);

      if (opcoes?.propagarErro) throw error;

      // Fallback para dados mockados em caso de erro
      const mockBooks: BookListItem[] = [
        {
          id: '1',
          empresa_id: 'emp1',
          empresa_nome: 'ABBOTT',
          mes: filtros.mes,
          ano: filtros.ano,
          status: 'gerado',
          data_geracao: '2026-02-10T10:00:00Z',
          tem_dados: true,
          pdf_url: '/books/abbott_02_2026.pdf',
        },
        {
          id: '2',
          empresa_id: 'emp2',
          empresa_nome: 'ABBVIE',
          mes: filtros.mes,
          ano: filtros.ano,
          status: 'gerado',
          data_geracao: '2026-02-10T10:05:00Z',
          tem_dados: true,
          pdf_url: '/books/abbvie_02_2026.pdf',
        },
        {
          id: '3',
          empresa_id: 'emp3',
          empresa_nome: 'AGFA',
          mes: filtros.mes,
          ano: filtros.ano,
          status: 'pendente',
          tem_dados: false,
        },
      ];

      return mockBooks;
    }
  }

  /**
   * Busca dados completos de um book por ID
   */
  async buscarBookPorId(bookId: string): Promise<BookData | null> {
    console.log('🔍 booksService.buscarBookPorId - Iniciando busca:', bookId);

    try {
      console.log('📡 booksService - Fazendo query no Supabase...');
      const { data, error } = await (supabase as any)
        .from('books')
        .select(
          `
          id,
          empresa_id,
          mes,
          ano,
          status,
          created_at,
          updated_at,
          pdf_url,
          pdf_gerado_em,
          erro_detalhes,
          dados_capa,
          dados_volumetria,
          dados_sla,
          dados_backlog,
          dados_consumo,
          dados_pesquisa,
          dados_consumo_segmentado,
          dados_requerimentos_em_desenvolvimento,
          dados_requerimentos_faturados,
          empresas_clientes:empresas (
            nome_completo,
            nome_abreviado
          )
        `
        )
        .eq('id', bookId)
        .single();

      if (error) {
        console.error('❌ booksService - Erro do Supabase:', error);
        throw error;
      }

      if (!data) {
        console.warn('⚠️ booksService - Nenhum dado retornado');
        return null;
      }

      console.log('✅ booksService - Dados recebidos do Supabase:', {
        id: data.id,
        empresa: data.empresas_clientes?.nome_completo,
        mes: data.mes,
        ano: data.ano,
      });

      // Log para debug
      console.log('📊 Dados da empresa:', {
        nome_completo: data.empresas_clientes?.nome_completo,
        nome_abreviado: data.empresas_clientes?.nome_abreviado,
      });

      // Transformar dados do Supabase para o formato esperado
      const mesNome = MESES_LABELS[data.mes];
      const periodo = `${mesNome} ${data.ano}`;

      console.log('📊 Dados do backlog do banco:', {
        dados_backlog: data.dados_backlog,
        tem_backlog_por_causa: !!data.dados_backlog?.backlog_por_causa,
        backlog_por_causa_length: data.dados_backlog?.backlog_por_causa?.length || 0,
      });

      const bookData: BookData = {
        id: data.id,
        empresa_id: data.empresa_id,
        empresa_nome: data.empresas_clientes?.nome_completo || 'Empresa Desconhecida',
        mes: data.mes,
        ano: data.ano,
        status: data.status,
        data_geracao: data.created_at,
        data_atualizacao: data.updated_at,
        pdf_url: data.pdf_url,
        pdf_gerado_em: data.pdf_gerado_em,
        erro_detalhes: data.erro_detalhes,

        // Dados congelados (snapshot)
        // SEMPRE usar nome_abreviado da empresa, mesmo se já existe no snapshot
        capa: {
          ...(data.dados_capa || {}),
          empresa_nome: data.empresas_clientes?.nome_completo || '',
          empresa_nome_abreviado: data.empresas_clientes?.nome_abreviado || undefined,
          periodo,
          mes: data.mes,
          ano: data.ano,
          data_geracao:
            data.dados_capa?.data_geracao || new Date(data.created_at).toLocaleDateString('pt-BR'),
        },
        volumetria: data.dados_volumetria || this.getVolumetriaVazia(),
        sla: data.dados_sla || this.getSLAVazio(),
        backlog: {
          ...(data.dados_backlog || this.getBacklogVazio()),
          // Garantir que backlog_por_causa sempre seja um array
          backlog_por_causa:
            data.dados_backlog?.backlog_por_causa || this.getBacklogVazio().backlog_por_causa,
        },
        consumo: data.dados_consumo || this.getConsumoVazio(),
        pesquisa: data.dados_pesquisa || this.getPesquisaVazia(),
        consumo_segmentado: data.dados_consumo_segmentado || undefined,
        requerimentos_em_desenvolvimento: data.dados_requerimentos_em_desenvolvimento || undefined,
        requerimentos_faturados: data.dados_requerimentos_faturados || undefined,
      };

      return bookData;
    } catch (error) {
      console.error('Erro ao buscar book:', error);

      // Fallback para dados mockados
      // Fallback para dados mockados

      const mockBook: BookData = {
        id: bookId,
        empresa_id: 'emp1',
        empresa_nome: 'ABBOTT',
        mes: 2,
        ano: 2026,
        status: 'gerado',
        data_geracao: '2026-02-10T10:00:00Z',

        capa: {
          empresa_nome: 'ABBOTT',
          periodo: 'Fevereiro 2026',
          mes: 2,
          ano: 2026,
          data_geracao: '10/02/2026',
        },

        volumetria: this.getVolumetriaVazia(),
        sla: this.getSLAVazio(),
        backlog: this.getBacklogVazio(),
        consumo: this.getConsumoVazio(),
        pesquisa: this.getPesquisaVazia(),
      };

      return mockBook;
    }
  }

  /**
   * Busca estatísticas agregadas
   */
  async buscarEstatisticas(filtros: BooksFiltros): Promise<BooksStats> {
    try {
      const { mes, ano } = filtros;

      console.log('🔍 [buscarEstatisticas] Iniciando busca:', { mes, ano });

      // PASSO 1: Buscar todas as empresas que devem ter books
      // (MESMA lógica exata do método listarBooks para garantir consistência)
      let empresas: Awaited<ReturnType<typeof buscarEmpresasComBook>>;
      try {
        empresas = await buscarEmpresasComBook();
      } catch (empresasError) {
        console.error(
          '❌ [buscarEstatisticas] Erro ao buscar empresas:',
          (empresasError as any)?.message
        );
        throw empresasError;
      }

      // Filtrar empresas cuja vigência já havia iniciado no mês de referência
      const empresasFiltradas = (empresas || []).filter((empresa) => {
        if (!empresa.inicio_vigencia) return true;
        const [anoVigencia, mesVigencia] = empresa.inicio_vigencia.split('-').map(Number);
        if (ano > anoVigencia) return true;
        if (ano === anoVigencia && mes >= mesVigencia) return true;
        return false;
      });

      const totalEmpresas = empresasFiltradas.length;
      console.log(
        '📊 [buscarEstatisticas] Total de empresas:',
        totalEmpresas,
        `(filtradas por vigência <= ${String(mes).padStart(2, '0')}/${ano})`
      );

      // PASSO 2: Buscar books existentes para o período
      const { data: books, error: booksError } = await (supabase as any)
        .from('books')
        .select('id, status, created_at, updated_at, empresa_id')
        .eq('mes', mes)
        .eq('ano', ano);

      if (booksError) {
        console.error('❌ [buscarEstatisticas] Erro ao buscar books:', booksError);
        throw booksError;
      }

      console.log('📊 [buscarEstatisticas] Books encontrados:', books?.length || 0);

      // PASSO 3: Calcular estatísticas
      // Status que indicam que o book já foi gerado/enviado com sucesso
      const statusConcluidos: string[] = ['gerado', 'enviado'];

      // Criar set de IDs de empresas válidas para filtrar books relevantes
      const empresasValidas = new Set(empresasFiltradas.map((e) => e.id));

      // Filtrar apenas books de empresas que estão no universo válido
      const booksRelevantes = books?.filter((b) => empresasValidas.has(b.empresa_id)) || [];

      // Empresas únicas que têm books gerados/enviados (dentro do universo válido)
      const empresasComBooksGerados = new Set(
        booksRelevantes.filter((b) => statusConcluidos.includes(b.status)).map((b) => b.empresa_id)
      );

      const booksGerados = empresasComBooksGerados.size;

      // Books pendentes = empresas válidas que NÃO têm books gerados/enviados
      const booksPendentes = totalEmpresas - booksGerados;

      // Books atualizados = empresas únicas com books que têm updated_at diferente de created_at
      const empresasAtualizadas = new Set(
        booksRelevantes
          .filter((b) => {
            if (!b.created_at || !b.updated_at) return false;
            return new Date(b.updated_at).getTime() - new Date(b.created_at).getTime() > 1000;
          })
          .map((b) => b.empresa_id)
      );
      const booksAtualizados = empresasAtualizadas.size;

      const resultado = {
        total_empresas: totalEmpresas,
        books_gerados: booksGerados,
        books_pendentes: booksPendentes,
        books_atualizados: booksAtualizados,
        total_horas: '0h00min', // Deprecated - manter por compatibilidade
        valor_total: 0, // Deprecated - manter por compatibilidade
        valores_selecionados: 0, // Deprecated - manter por compatibilidade
      };

      console.log('✅ [buscarEstatisticas] Estatísticas calculadas:', resultado);

      return resultado;
    } catch (error) {
      console.error('❌ [buscarEstatisticas] Erro geral:', error);

      return {
        total_empresas: 0,
        books_gerados: 0,
        books_pendentes: 0,
        books_atualizados: 0,
        total_horas: '0h00min',
        valor_total: 0,
        valores_selecionados: 0,
      };
    }
  }

  /**
   * Calcula estatísticas de empresas selecionadas
   */
  async calcularEstatisticasSelecao(
    empresaIds: string[],
    mes: number,
    ano: number
  ): Promise<{ total_horas: string; valor_total: number }> {
    try {
      if (empresaIds.length === 0) {
        return { total_horas: '0h00min', valor_total: 0 };
      }

      // TODO: Implementar cálculo real baseado em dados de chamados/horas
      // Por enquanto, retorna valores proporcionais mockados

      const { count: totalEmpresas } = await supabase
        .from('empresas')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'ativo');

      const proporcao = empresaIds.length / (totalEmpresas || 1);

      return {
        total_horas: `${Math.round(455 * proporcao)}h20min`,
        valor_total: Math.round(26554.92 * proporcao),
      };
    } catch (error) {
      console.error('Erro ao calcular estatísticas de seleção:', error);
      return { total_horas: '0h00min', valor_total: 0 };
    }
  }

  /**
   * Gera books em lote
   */
  async gerarBooksLote(config: BookGeracaoConfig): Promise<BooksGeracaoLoteResult> {
    try {
      const resultados: BookGeracaoResult[] = [];

      for (const empresaId of config.empresa_ids) {
        try {
          // Buscar empresa
          const { data: empresa } = await supabase
            .from('empresas')
            .select('nome_completo, nome_abreviado')
            .eq('id', empresaId)
            .single();

          if (!empresa) {
            resultados.push({
              sucesso: false,
              empresa_id: empresaId,
              empresa_nome: 'Empresa não encontrada',
              erro: 'Empresa não encontrada',
            });
            continue;
          }

          // Empresa liberada (Fase 5): o mês sai pelo modelo novo, um bloco por banco
          const noModeloNovo = await geracaoBookLiberada.noModeloNovo(empresaId, {
            mes: config.mes,
            ano: config.ano,
          });

          // Verificar se já existe book para este período
          const { data: bookExistente } = await (supabase as any)
            .from('books')
            .select('id, status')
            .eq('empresa_id', empresaId)
            .eq('mes', config.mes)
            .eq('ano', config.ano)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          let bookId: string;

          if (bookExistente && !config.forcar_atualizacao) {
            // Book já existe, não regenerar
            resultados.push({
              sucesso: true,
              book_id: bookExistente.id,
              empresa_id: empresaId,
              empresa_nome: empresa.nome_completo,
            });
            continue;
          }

          // Se forçando atualização (retificação), reabrir período do banco de horas
          // para que a coleta de dados use valores em tempo real (não o snapshot antigo)
          if (config.forcar_atualizacao) {
            // 1. Reabrir período (deleta o fechamento/snapshot antigo)
            // Não-crítico: se falhar, calcularMes() usará dados em tempo real de qualquer forma.
            // Empresa liberada: o legado não fecha o mês dela, não há o que reabrir.
            if (!noModeloNovo) {
              try {
                await bancoHorasQuarentenaService.reabrirPeriodo(empresaId, config.mes, config.ano);
                console.log(
                  `🔓 Período ${config.mes}/${config.ano} reaberto para empresa ${empresaId} (retificação)`
                );
              } catch (reabrirError) {
                console.warn(
                  '⚠️ Erro ao reabrir período (não crítico, continuando):',
                  reabrirError
                );
              }
            }

            // 2. Recalcular banco de horas para atualizar banco_horas_calculos com dados frescos
            // CRÍTICO: Se falhar, o book seria gerado com valores antigos (requerimentos extemporâneos não refletidos)
            try {
              await bancoHorasService.calcularMes(empresaId, config.mes, config.ano);
              console.log(
                `🔄 Banco de horas recalculado para empresa ${empresaId} - ${config.mes}/${config.ano}`
              );
            } catch (calcError: any) {
              console.error(
                `❌ Erro ao recalcular banco de horas na retificação para ${empresa.nome_abreviado}:`,
                calcError
              );
              resultados.push({
                sucesso: false,
                empresa_id: empresaId,
                empresa_nome: empresa.nome_completo,
                erro: `Banco de horas não pôde ser recalculado na retificação: ${calcError.message || 'Erro desconhecido'}`,
              });
              continue;
            }
          } else {
            // SEMPRE recalcular o banco de horas antes de gerar o book.
            // Garante que o snapshot captura os dados mais recentes de apontamentos,
            // reajustes e requerimentos — mesmo que já exista um cálculo anterior.
            try {
              await bancoHorasService.calcularMes(empresaId, config.mes, config.ano);
              console.log(
                `🔄 Banco de horas recalculado para empresa ${empresa.nome_abreviado} - ${config.mes}/${config.ano}`
              );
            } catch (calcError: any) {
              console.error(
                `❌ Erro ao calcular banco de horas para ${empresa.nome_abreviado}:`,
                calcError
              );
              resultados.push({
                sucesso: false,
                empresa_id: empresaId,
                empresa_nome: empresa.nome_completo,
                erro: `Banco de horas não pôde ser calculado: ${calcError.message || 'Erro desconhecido'}`,
              });
              continue;
            }
          }

          // Empresa liberada: fecha o mês no modelo novo e monta o consumo de cada banco antes
          // de gravar o Book. Só a retificação (Book desatualizado) reabre o mês (D-11).
          let consumoBancos: ConsumoBancoBook[] | null = null;
          if (noModeloNovo) {
            try {
              consumoBancos = await geracaoBookLiberada.preparar(
                empresaId,
                { mes: config.mes, ano: config.ano },
                !!config.forcar_atualizacao && bookExistente?.status === 'desatualizado'
              );
            } catch (fechamentoError: any) {
              console.error('❌ Erro ao fechar o mês no modelo novo:', fechamentoError?.message);
              resultados.push({
                sucesso: false,
                empresa_id: empresaId,
                empresa_nome: empresa.nome_completo,
                erro: `O mês não pôde ser fechado nos bancos de horas: ${fechamentoError?.message || 'Erro desconhecido'}`,
              });
              continue;
            }
          }

          // Gerar dados do book (snapshot)
          const dadosBook = await this.coletarDadosBook(empresaId, config.mes, config.ano);

          if (bookExistente) {
            // Se forçando atualização e o book está enviado, primeiro desbloquear
            // O trigger bloquear_atualizacao_book_enviado impede alterações de dados
            // em books com status 'enviado'. Precisamos mudar o status primeiro.
            if (config.forcar_atualizacao) {
              const { error: statusError } = await (supabase as any)
                .from('books')
                .update({ status: 'desatualizado', updated_at: new Date().toISOString() })
                .eq('id', bookExistente.id);

              if (statusError) {
                console.warn('⚠️ Erro ao desbloquear book para atualização:', statusError.message);
              }
            }

            // Atualizar book existente (agora com status desbloqueado)
            const { data: bookAtualizado, error } = await (supabase as any)
              .from('books')
              .update({
                status: 'gerado',
                dados_capa: dadosBook.capa,
                dados_volumetria: dadosBook.volumetria,
                dados_sla: dadosBook.sla,
                dados_backlog: dadosBook.backlog,
                dados_consumo: dadosBook.consumo,
                dados_pesquisa: dadosBook.pesquisa,
                dados_consumo_segmentado: dadosBook.consumo_segmentado || null,
                dados_requerimentos_em_desenvolvimento:
                  dadosBook.requerimentos_em_desenvolvimento || null,
                dados_requerimentos_faturados: dadosBook.requerimentos_faturados || null,
                updated_at: new Date().toISOString(),
              })
              .eq('id', bookExistente.id)
              .select()
              .single();

            if (error) throw error;
            bookId = bookAtualizado.id;
          } else {
            // Criar novo book
            const { data: novoBook, error } = await (supabase as any)
              .from('books')
              .insert({
                empresa_id: empresaId,
                mes: config.mes,
                ano: config.ano,
                status: 'gerado',
                dados_capa: dadosBook.capa,
                dados_volumetria: dadosBook.volumetria,
                dados_sla: dadosBook.sla,
                dados_backlog: dadosBook.backlog,
                dados_consumo: dadosBook.consumo,
                dados_pesquisa: dadosBook.pesquisa,
                dados_consumo_segmentado: dadosBook.consumo_segmentado || null,
                dados_requerimentos_em_desenvolvimento:
                  dadosBook.requerimentos_em_desenvolvimento || null,
                dados_requerimentos_faturados: dadosBook.requerimentos_faturados || null,
              })
              .select()
              .single();

            if (error) throw error;
            bookId = novoBook.id;
          }

          if (consumoBancos) {
            await geracaoBookLiberada.gravar(bookId, consumoBancos);
          }

          resultados.push({
            sucesso: true,
            book_id: bookId,
            empresa_id: empresaId,
            empresa_nome: empresa.nome_completo,
          });

          // Fechar período do banco de horas (snapshot para proteção contra extemporâneos).
          // Empresa liberada: o mês já foi fechado no modelo novo.
          if (!noModeloNovo) {
            try {
              const {
                data: { user },
              } = await supabase.auth.getUser();
              await bancoHorasQuarentenaService.fecharPeriodo(
                empresaId,
                config.mes,
                config.ano,
                user?.id
              );
              console.log(
                `🔒 Período ${config.mes}/${config.ano} fechado para empresa ${empresaId}`
              );
            } catch (fechamentoError) {
              // Não falhar a geração do book se o fechamento falhar
              console.warn(
                '⚠️ Erro ao fechar período do banco de horas (não crítico):',
                fechamentoError
              );
            }
          }
        } catch (error: any) {
          console.error(`Erro ao gerar book para empresa ${empresaId}:`, error);
          resultados.push({
            sucesso: false,
            empresa_id: empresaId,
            empresa_nome: 'Erro ao processar',
            erro: error.message,
          });
        }
      }

      return {
        total: resultados.length,
        sucesso: resultados.filter((r) => r.sucesso).length,
        falhas: resultados.filter((r) => !r.sucesso).length,
        resultados,
      };
    } catch (error) {
      console.error('Erro ao gerar books:', error);
      throw new Error('Não foi possível gerar os books');
    }
  }

  /**
   * Coleta dados para gerar book (snapshot)
   */
  private async coletarDadosBook(empresaId: string, mes: number, ano: number) {
    try {
      // Usar serviço de coleta de dados reais
      const dados = await booksDataCollectorService.coletarDadosCompletos(empresaId, mes, ano);

      return dados;
    } catch (error) {
      console.error('❌ Erro CRÍTICO ao coletar dados reais do book:', error);
      console.error('❌ Detalhes:', {
        empresaId,
        mes,
        ano,
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : undefined,
      });

      // Propagar o erro em vez de usar fallback silencioso
      // O fallback mascarava bugs e gerava books com dados zerados
      throw error;
    }
  }

  /**
   * Deleta um book
   */
  async deletarBook(bookId: string): Promise<void> {
    try {
      const { error } = await (supabase as any).from('books').delete().eq('id', bookId);

      if (error) throw error;
    } catch (error) {
      console.error('Erro ao deletar book:', error);
      throw new Error('Não foi possível deletar o book');
    }
  }

  /**
   * Faz upload do PDF para o Supabase Storage
   */
  async uploadPDF(bookId: string, pdfBlob: Blob, nomeArquivo: string): Promise<string> {
    try {
      // Upload para o bucket 'books-pdfs'
      const { data, error } = await supabase.storage
        .from('books-pdfs')
        .upload(nomeArquivo, pdfBlob, {
          contentType: 'application/pdf',
          upsert: true, // Sobrescreve se já existir
        });

      if (error) throw error;

      // Obter URL pública do arquivo
      const { data: urlData } = supabase.storage.from('books-pdfs').getPublicUrl(nomeArquivo);

      const pdfUrl = urlData.publicUrl;

      // Atualizar registro do book com a URL do PDF
      const { error: updateError } = await (supabase as any)
        .from('books')
        .update({
          pdf_url: pdfUrl,
          pdf_gerado_em: new Date().toISOString(),
        })
        .eq('id', bookId);

      if (updateError) throw updateError;

      return pdfUrl;
    } catch (error) {
      console.error('Erro ao fazer upload do PDF:', error);
      throw new Error('Não foi possível fazer upload do PDF');
    }
  }

  /**
   * Baixa PDF de um book
   */
  async baixarPDF(bookId: string): Promise<Blob> {
    try {
      // Buscar URL do PDF
      const { data: book } = await (supabase as any)
        .from('books')
        .select('pdf_url')
        .eq('id', bookId)
        .single();

      if (!book?.pdf_url) {
        throw new Error('PDF não encontrado');
      }

      // Fazer download do PDF
      const response = await fetch(book.pdf_url);
      if (!response.ok) {
        throw new Error('Erro ao baixar PDF');
      }

      return await response.blob();
    } catch (error) {
      console.error('Erro ao baixar PDF:', error);
      throw new Error('Não foi possível baixar o PDF');
    }
  }

  /**
   * Exporta múltiplos books em ZIP
   */
  async exportarBooksZip(bookIds: string[]): Promise<Blob> {
    try {
      // TODO: Implementar exportação em lote
      throw new Error('Exportação em lote não implementada ainda');
    } catch (error) {
      console.error('Erro ao exportar books:', error);
      throw new Error('Não foi possível exportar os books');
    }
  }

  // ============================================================================
  // MÉTODOS AUXILIARES - Dados vazios/mockados
  // ============================================================================

  private getVolumetriaVazia() {
    return {
      abertos_mes: { solicitacao: 6, incidente: 1 },
      fechados_mes: { solicitacao: 6, incidente: 2 },
      sla_medio: 94.2,
      total_backlog: 15,
      chamados_semestre: [
        { mes: 'ABRIL', abertos: 3, fechados: 3 },
        { mes: 'MAIO', abertos: 3, fechados: 4 },
        { mes: 'JUNHO', abertos: 7, fechados: 5 },
        { mes: 'JULHO', abertos: 2, fechados: 2 },
        { mes: 'AGOSTO', abertos: 4, fechados: 1 },
        { mes: 'SETEMBRO', abertos: 7, fechados: 8 },
      ],
      chamados_por_grupo: [
        { grupo: 'IMPORTAÇÃO', total: 14, abertos: 7, fechados: 7, percentual: 50 },
      ],
      taxa_resolucao: 50,
      backlog_por_causa: [
        {
          origem: 'Parametrização',
          incidente: 0,
          solicitacao: 8,
          total: 8,
          abertos: 5,
          fechados: 3,
        },
        {
          origem: 'Desenvolvimento Standard (Produto)',
          incidente: 0,
          solicitacao: 3,
          total: 3,
          abertos: 2,
          fechados: 1,
        },
        {
          origem: 'Desenvolvimento Específico',
          incidente: 0,
          solicitacao: 1,
          total: 1,
          abertos: 1,
          fechados: 0,
        },
        {
          origem: 'Correção Standard',
          incidente: 2,
          solicitacao: 0,
          total: 2,
          abertos: 0,
          fechados: 2,
        },
      ],
    };
  }

  private getSLAVazio() {
    // Gerar últimos 6 meses dinamicamente baseado na data atual
    const MESES_NOMES = [
      'JANEIRO',
      'FEVEREIRO',
      'MARÇO',
      'ABRIL',
      'MAIO',
      'JUNHO',
      'JULHO',
      'AGOSTO',
      'SETEMBRO',
      'OUTUBRO',
      'NOVEMBRO',
      'DEZEMBRO',
    ];
    const agora = new Date();
    const mesAtual = agora.getMonth() + 1; // 1-12

    const historico: { mes: string; percentual: number; status: 'no_prazo' | 'vencido' }[] = [];
    for (let i = 5; i >= 0; i--) {
      let mes = mesAtual - i;
      while (mes <= 0) {
        mes += 12;
      }
      historico.push({
        mes: MESES_NOMES[mes - 1],
        percentual: 0,
        status: 'no_prazo' as const,
      });
    }

    return {
      sla_percentual: 0,
      meta_percentual: 85,
      status: 'no_prazo' as const,
      fechados: 0,
      incidentes: 0,
      violados: 0,
      sla_historico: historico,
      chamados_violados: [],
    };
  }

  private getBacklogVazio() {
    return {
      total: 15,
      incidente: 2,
      solicitacao: 13,
      aging_chamados: [
        { faixa: 'ACIMA DE 60 DIAS', solicitacao: 8, incidente: 0, total: 8 },
        { faixa: '05 A 15 DIAS', solicitacao: 3, incidente: 0, total: 3 },
        { faixa: '15 A 30 DIAS', solicitacao: 2, incidente: 0, total: 2 },
        { faixa: '30 A 60 DIAS', solicitacao: 1, incidente: 0, total: 1 },
      ],
      distribuicao_por_grupo: [{ grupo: 'IMPORTAÇÃO', total: 15, percentual: 100 }],
      backlog_por_causa: [
        { origem: 'Parametrização', incidente: 0, solicitacao: 8, total: 8 },
        { origem: 'Desenvolvimento Standard (Produto)', incidente: 0, solicitacao: 3, total: 3 },
        { origem: 'Correção Standard', incidente: 2, solicitacao: 0, total: 2 },
        { origem: 'Desenvolvimento Específico', incidente: 0, solicitacao: 1, total: 1 },
        { origem: 'Dúvida / Consultoria', incidente: 0, solicitacao: 1, total: 1 },
      ],
    };
  }

  private getConsumoVazio() {
    return {
      horas_consumo: '26:10:12',
      baseline_apl: '40:00:00',
      incidente: '--',
      solicitacao: '26:10:12',
      percentual_consumido: 100,
      percentual_incidente: 0,
      percentual_solicitacao: 100,
      historico_consumo: [
        { mes: 'ABR', horas: '23:15', valor_numerico: 23.25 },
        { mes: 'MAI', horas: '08:25', valor_numerico: 8.42 },
        { mes: 'JUN', horas: '14:10', valor_numerico: 14.17 },
        { mes: 'JUL', horas: '03:00', valor_numerico: 3.0 },
        { mes: 'AGO', horas: '16:30', valor_numerico: 16.5 },
        { mes: 'SET', horas: '26:10', valor_numerico: 26.17 },
      ],
      distribuicao_causa: [
        { causa: 'Parametrização', quantidade: 8, percentual: 53 },
        { causa: 'Desenvolvimento Standard', quantidade: 3, percentual: 20 },
        { causa: 'Correção Standard', quantidade: 2, percentual: 13 },
        { causa: 'Outros', quantidade: 2, percentual: 13 },
      ],
      requerimentos_descontados: [],
      total_geral: 15,
    };
  }

  private getPesquisaVazia() {
    return {
      pesquisas_respondidas: 0,
      pesquisas_nao_respondidas: 7,
      pesquisas_enviadas: 7,
      resumo_pesquisas: [],
      percentual_aderencia: 0,
      nivel_satisfacao: {
        insatisfeito: 0,
        neutro: 0,
        satisfeito: 0,
      },
      sem_avaliacoes: true,
    };
  }
}

export const booksService = new BooksService();
