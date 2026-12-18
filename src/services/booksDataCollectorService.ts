/**
 * Serviço para coleta de dados reais para geração de Books
 * Busca dados de requerimentos (chamados) e calcula KPIs
 */

import { supabase } from '@/integrations/supabase/client';
import type {
  BookCapaData,
  BookVolumetriaData,
  BookSLAData,
  BookBacklogData,
  BookConsumoData,
  BookPesquisaData,
  BookConsumoSegmentadoData,
  RequerimentoEmDesenvolvimentoData,
  ChamadosSemestreData,
} from '@/types/books';
import { MESES_LABELS, MESES_ABREVIADOS } from '@/types/books';
import type { Requerimento } from '@/types/requerimentos';
import { buscarParametrosLegado } from './empresaParametrosLegado';
import {
  buscarRequerimentosFaturadosParaBook,
  contratoEmTickets,
} from './requerimentosBookService';

/**
 * Calcula o período de apuração (mês) de uma empresa, respeitando a periodicidade
 * customizada (dia_inicio_apuracao/dia_fim_apuracao), ex.: Samarco 16 a 15 do mês seguinte.
 * Compartilhado entre os cards de volumetria do mês e o gráfico de semestre, para que
 * ambos usem exatamente a mesma janela de datas.
 */
export function calcularPeriodoApuracao(
  mes: number,
  ano: number,
  diaInicioApuracao: number = 1,
  diaFimApuracao: number = 0
): { dataInicio: Date; dataFim: Date; proximoPeriodoInicio: Date } {
  if (diaInicioApuracao > 1) {
    const mesSeguinte = mes === 12 ? 1 : mes + 1;
    const anoSeguinte = mes === 12 ? ano + 1 : ano;

    const dataInicio = new Date(ano, mes - 1, diaInicioApuracao);
    const diaFimReal = diaFimApuracao > 0 ? diaFimApuracao : diaInicioApuracao - 1;
    const dataFim = new Date(anoSeguinte, mesSeguinte - 1, diaFimReal, 23, 59, 59);
    const proximoPeriodoInicio = new Date(anoSeguinte, mesSeguinte - 1, diaFimReal + 1);

    return { dataInicio, dataFim, proximoPeriodoInicio };
  }

  const dataInicio = new Date(ano, mes - 1, 1);
  const dataFim = new Date(ano, mes, 0, 23, 59, 59);
  const proximoPeriodoInicio = new Date(ano, mes, 1);

  return { dataInicio, dataFim, proximoPeriodoInicio };
}

class BooksDataCollectorService {
  /**
   * Coleta todos os dados necessários para gerar um book
   */
  async coletarDadosCompletos(
    empresaId: string,
    mes: number,
    ano: number
  ): Promise<{
    capa: BookCapaData;
    volumetria: BookVolumetriaData;
    sla: BookSLAData;
    backlog: BookBacklogData;
    consumo: BookConsumoData;
    pesquisa: BookPesquisaData;
    consumo_segmentado?: BookConsumoSegmentadoData[];
    requerimentos_em_desenvolvimento?: RequerimentoEmDesenvolvimentoData[];
    requerimentos_faturados?: RequerimentoEmDesenvolvimentoData[];
  }> {
    console.log('🚀 INICIANDO COLETA DE DADOS DO BOOK:', { empresaId, mes, ano });

    try {
      // Buscar informações da empresa (Fase 7, C4b): identidade e SLA de `empresas`;
      // contrato, baseline e apuração do banco antigo do cadastro antigo (P1)
      const [{ data: identidade, error: empresaError }, parametrosLegado] = await Promise.all([
        supabase
          .from('empresas')
          .select(
            'nome_completo, nome_abreviado, meta_sla_percentual, quantidade_minima_chamados_sla'
          )
          .eq('id', empresaId)
          .single(),
        buscarParametrosLegado(
          empresaId,
          'tipo_contrato, baseline_horas_mensal, baseline_tickets_mensal, dia_inicio_apuracao, dia_fim_apuracao'
        ),
      ]);

      if (empresaError) {
        console.error('❌ Erro ao buscar empresa:', empresaError.message);
        throw empresaError;
      }

      const legado = parametrosLegado as {
        tipo_contrato?: string | null;
        baseline_horas_mensal?: unknown;
        baseline_tickets_mensal?: number | null;
        dia_inicio_apuracao?: number | null;
        dia_fim_apuracao?: number | null;
      };
      const empresa = identidade ? { ...identidade, ...legado } : null;
      if (!empresa) {
        console.error('❌ Empresa não encontrada:', empresaId);
        throw new Error('Empresa não encontrada');
      }

      // ✅ Buscar baseline do histórico (baseline_historico) usando RPC get_baseline_vigente
      // Isso garante que o baseline correto da época seja usado, não o campo legado da tabela empresas_clientes
      let baselineHoras = 0;

      // Determinar tipo de contrato antes de buscar baseline
      const tipoContrato =
        empresa.tipo_contrato === 'horas' ||
        empresa.tipo_contrato === 'tickets' ||
        empresa.tipo_contrato === 'ambos'
          ? (empresa.tipo_contrato as 'horas' | 'tickets' | 'ambos')
          : null;

      try {
        const dataReferencia = `${ano}-${String(mes).padStart(2, '0')}-01`;

        console.log('🔍 [booksDataCollector] Buscando baseline vigente:', {
          empresaId,
          mes,
          ano,
          dataReferencia,
          tipoContrato,
        });

        // Para tipo tickets ou ambos: usar baseline de TICKETS (contagem)
        // Para tipo horas: usar baseline de HORAS (tempo)
        if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
          // Buscar baseline de tickets
          // @ts-ignore
          const { data: baselineVigente, error: baselineError } = await (supabase as any).rpc(
            'get_baseline_vigente',
            {
              p_empresa_id: empresaId,
              p_data: dataReferencia,
            }
          );

          if (!baselineError && baselineVigente && baselineVigente.length > 0) {
            const baseline = baselineVigente[0];
            if (baseline.baseline_tickets !== null && baseline.baseline_tickets !== undefined) {
              baselineHoras = Number(baseline.baseline_tickets);
            }
          }

          // Fallback: usar campo legado baseline_tickets_mensal
          if (baselineHoras === 0 && empresa.baseline_tickets_mensal) {
            baselineHoras = Number(empresa.baseline_tickets_mensal) || 0;
          }

          console.log('📊 [booksDataCollector] Baseline TICKETS para cálculo:', {
            baselineTickets: baselineHoras,
          });
        } else {
          // Buscar baseline de horas
          // @ts-ignore
          const { data: baselineVigente, error: baselineError } = await (supabase as any).rpc(
            'get_baseline_vigente',
            {
              p_empresa_id: empresaId,
              p_data: dataReferencia,
            }
          );

          if (!baselineError && baselineVigente && baselineVigente.length > 0) {
            const baseline = baselineVigente[0];
            if (baseline.baseline_horas !== null && baseline.baseline_horas !== undefined) {
              baselineHoras = Number(baseline.baseline_horas);
            }
          }

          // Fallback: usar campo legado baseline_horas_mensal
          if (baselineHoras === 0 && empresa.baseline_horas_mensal) {
            if (typeof empresa.baseline_horas_mensal === 'string') {
              const parts = empresa.baseline_horas_mensal.split(':');
              if (parts.length >= 2) {
                const hours = parseInt(parts[0]) || 0;
                const minutes = parseInt(parts[1]) || 0;
                baselineHoras = hours + minutes / 60;
              }
            } else if (typeof empresa.baseline_horas_mensal === 'object') {
              baselineHoras = (empresa.baseline_horas_mensal as any).hours || 0;
            }
          }

          console.log('📊 [booksDataCollector] Baseline HORAS para cálculo:', { baselineHoras });
        }
      } catch (error) {
        console.error('❌ [booksDataCollector] Erro ao buscar baseline vigente:', error);

        // Fallback baseado no tipo de contrato
        if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
          baselineHoras = Number(empresa.baseline_tickets_mensal) || 0;
        } else if (empresa.baseline_horas_mensal) {
          if (typeof empresa.baseline_horas_mensal === 'string') {
            const parts = empresa.baseline_horas_mensal.split(':');
            if (parts.length >= 2) {
              const hours = parseInt(parts[0]) || 0;
              const minutes = parseInt(parts[1]) || 0;
              baselineHoras = hours + minutes / 60;
            }
          } else if (typeof empresa.baseline_horas_mensal === 'object') {
            baselineHoras = (empresa.baseline_horas_mensal as any).hours || 0;
          }
        }
      }

      console.log('✅ Empresa encontrada:', {
        nome: empresa.nome_completo,
        abreviado: empresa.nome_abreviado,
        tipo_contrato: empresa.tipo_contrato,
      });

      // Buscar requerimentos do período
      const mesCobranca = `${String(mes).padStart(2, '0')}/${ano}`;
      const { data: requerimentos } = await supabase
        .from('requerimentos')
        .select('*')
        .eq('cliente_id', empresaId)
        .eq('mes_cobranca', mesCobranca);

      const requerimentosPeriodo = requerimentos || [];

      // Buscar requerimentos dos últimos 6 meses para histórico
      const requerimentosHistorico = await this.buscarRequerimentosHistorico(
        empresaId,
        mes,
        ano,
        6
      );

      // Buscar apontamentos baseado no tipo de contrato
      // (tipoContrato já declarado acima para buscar baseline)

      // Periodicidade customizada (ex: Samarco 15 a 14)
      const diaInicioApuracao = (empresa as any).dia_inicio_apuracao ?? 1;
      const diaFimApuracao = (empresa as any).dia_fim_apuracao ?? 0;

      const { apontamentosHoras, apontamentosTickets, ticketsAbertos, ticketsFechados } =
        await this.buscarApontamentosPorTipoContrato(
          empresa.nome_completo,
          empresa.nome_abreviado,
          mes,
          ano,
          tipoContrato,
          diaInicioApuracao,
          diaFimApuracao
        );

      // Gerar dados de cada seção
      const mesNome = MESES_LABELS[mes];
      const periodo = `${mesNome} ${ano}`;

      const dadosGerados = {
        capa: this.gerarDadosCapa(empresa.nome_completo, empresa.nome_abreviado, mes, ano, periodo),
        volumetria: await this.gerarDadosVolumetria(
          apontamentosHoras,
          apontamentosTickets,
          ticketsAbertos,
          ticketsFechados,
          tipoContrato,
          empresa.nome_completo,
          mes,
          ano,
          diaInicioApuracao,
          diaFimApuracao
        ),
        sla: await this.gerarDadosSLA(
          empresaId,
          empresa.nome_completo,
          mes,
          ano,
          requerimentosPeriodo,
          empresa.meta_sla_percentual || 85,
          empresa.quantidade_minima_chamados_sla || 0
        ),
        backlog: await this.gerarDadosBacklog(empresa.nome_completo, mes, ano),
        consumo: await this.gerarDadosConsumo(
          empresaId,
          empresa.nome_completo,
          empresa.nome_abreviado,
          mes,
          ano,
          tipoContrato,
          baselineHoras
        ),
        pesquisa: await this.gerarDadosPesquisa(empresaId, mes, ano),
        consumo_segmentado: await this.gerarDadosConsumoSegmentado(empresaId, mes, ano),
        requerimentos_em_desenvolvimento: await this.buscarRequerimentosEmDesenvolvimentoParaBook(
          empresaId,
          mes,
          ano
        ),
        requerimentos_faturados: await this.buscarRequerimentosFaturadosParaBook(
          empresaId,
          mes,
          ano
        ),
      };

      console.log('✅ DADOS DO BOOK GERADOS COM SUCESSO:', {
        empresa: empresa.nome_abreviado,
        volumetria: {
          abertos: dadosGerados.volumetria.abertos_mes,
          fechados: dadosGerados.volumetria.fechados_mes,
          sla: dadosGerados.volumetria.sla_medio,
          backlog: dadosGerados.volumetria.total_backlog,
        },
      });

      return dadosGerados;
    } catch (error) {
      console.error('Erro ao coletar dados do book:', error);
      throw error;
    }
  }

  /**
   * Gera dados da capa
   */
  private gerarDadosCapa(
    empresaNome: string,
    nomeAbreviado: string,
    mes: number,
    ano: number,
    periodo: string
  ): BookCapaData {
    return {
      empresa_nome: empresaNome,
      empresa_nome_abreviado: nomeAbreviado,
      periodo,
      mes,
      ano,
      data_geracao: new Date().toLocaleDateString('pt-BR'),
    };
  }

  /**
   * Busca apontamentos baseado no tipo de contrato da empresa
   * IMPORTANTE: Para os cards de volumetria, SEMPRE buscar de apontamentos_tickets_aranda
   */
  private async buscarApontamentosPorTipoContrato(
    empresaNomeCompleto: string,
    empresaNomeAbreviado: string,
    mes: number,
    ano: number,
    tipoContrato: 'horas' | 'tickets' | 'ambos' | null,
    diaInicioApuracao: number = 1,
    diaFimApuracao: number = 0
  ): Promise<{
    apontamentosHoras: any[];
    apontamentosTickets: any[];
    ticketsAbertos: any[];
    ticketsFechados: any[];
  }> {
    // Calcular datas de início e fim baseado na periodicidade
    const {
      dataInicio,
      dataFim,
      proximoPeriodoInicio: proximoMesInicio,
    } = calcularPeriodoApuracao(mes, ano, diaInicioApuracao, diaFimApuracao);

    if (diaInicioApuracao > 1) {
      console.log('📅 Periodicidade CUSTOMIZADA:', {
        empresa: empresaNomeAbreviado,
        diaInicioApuracao,
        diaFimApuracao: diaFimApuracao > 0 ? diaFimApuracao : diaInicioApuracao - 1,
        dataInicio: dataInicio.toISOString(),
        dataFim: dataFim.toISOString(),
      });
    }

    console.log('🔍 Buscando apontamentos:', {
      empresaCompleto: empresaNomeCompleto,
      empresaAbreviado: empresaNomeAbreviado,
      mes,
      ano,
      tipoContrato,
      periodicidade: diaInicioApuracao > 1 ? 'customizada' : 'padrão',
      dataInicio: dataInicio.toISOString(),
      dataFim: dataFim.toISOString(),
    });

    const apontamentosHoras: any[] = [];
    let apontamentosTickets: any[] = [];

    // SEMPRE buscar tickets para os cards de volumetria (independente do tipo_contrato)
    // ABERTOS: Buscar por data_abertura no mês com filtros específicos (exclui Cancelled)
    const { data: ticketsAbertos, error: ticketsAbertosError } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('*')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .gte('data_abertura', dataInicio.toISOString())
      .lte('data_abertura', dataFim.toISOString())
      .neq('cod_tipo', 'Problema')
      .neq('status', 'Cancelled')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    // FECHADOS: Buscar por data_fechamento no mês com filtros específicos (apenas status Closed)
    const { data: ticketsFechados, error: ticketsFechadosError } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('*')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .gte('data_fechamento', dataInicio.toISOString())
      .lt('data_fechamento', proximoMesInicio.toISOString())
      .neq('cod_tipo', 'Problema')
      .eq('status', 'Closed')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    if (ticketsAbertosError) {
      console.error(
        '❌ Erro ao buscar apontamentos_tickets_aranda (abertos):',
        ticketsAbertosError
      );
    }
    if (ticketsFechadosError) {
      console.error(
        '❌ Erro ao buscar apontamentos_tickets_aranda (fechados):',
        ticketsFechadosError
      );
    }

    // Tickets já vêm filtrados do banco de dados
    const ticketsAbertosFiltrados = ticketsAbertos || [];
    const ticketsFechadosFiltrados = ticketsFechados || [];

    console.log('🔍 DEBUG ABERTOS:', {
      totalTickets: ticketsAbertosFiltrados.length,
      empresaBuscada: empresaNomeCompleto,
      amostra: ticketsAbertosFiltrados.slice(0, 5).map((t) => ({
        nro: t.nro_solicitacao,
        organizacao: t.organizacao,
        cod_tipo: t.cod_tipo,
        data_abertura: t.data_abertura,
        nome_grupo: t.nome_grupo,
      })),
    });

    console.log('🔍 DEBUG FECHADOS:', {
      totalTickets: ticketsFechadosFiltrados.length,
      empresaBuscada: empresaNomeCompleto,
      amostra: ticketsFechadosFiltrados.slice(0, 5).map((t) => ({
        nro: t.nro_solicitacao,
        organizacao: t.organizacao,
        cod_tipo: t.cod_tipo,
        data_solucao: t.data_solucao,
        nome_grupo: t.nome_grupo,
      })),
    });

    console.log('✅ Apontamentos tickets encontrados:', {
      abertos: ticketsAbertosFiltrados.length,
      fechados: ticketsFechadosFiltrados.length,
      totalAbertosAntesFiltro: (ticketsAbertos || []).length,
      totalFechadosAntesFiltro: (ticketsFechados || []).length,
      esperado: {
        abertos: 13,
        fechados: 17,
      },
    });

    // Combinar todos os tickets únicos para outras métricas (gráficos, etc)
    const ticketsMap = new Map();
    [...ticketsAbertosFiltrados, ...ticketsFechadosFiltrados].forEach((a) => {
      const chave = a.nro_solicitacao;
      if (!ticketsMap.has(chave)) {
        ticketsMap.set(chave, a);
      }
    });

    const ticketsData = Array.from(ticketsMap.values());

    apontamentosTickets = ticketsData;

    return {
      apontamentosHoras,
      apontamentosTickets,
      ticketsAbertos: ticketsAbertosFiltrados,
      ticketsFechados: ticketsFechadosFiltrados,
    };
  }

  /**
   * Gera dados de volumetria baseado EXCLUSIVAMENTE em tickets
   * CRÍTICO: Cards de volumetria usam APENAS apontamentos_tickets_aranda
   */
  private async gerarDadosVolumetria(
    apontamentosHoras: any[],
    apontamentosTickets: any[],
    ticketsAbertos: any[],
    ticketsFechados: any[],
    tipoContrato: 'horas' | 'tickets' | 'ambos' | null,
    empresaNomeCompleto: string,
    mes: number,
    ano: number,
    diaInicioApuracao: number = 1,
    diaFimApuracao: number = 0
  ): Promise<BookVolumetriaData> {
    console.log('📊 Processando volumetria (APENAS TICKETS):', {
      tipoContrato,
      ticketsAbertos: ticketsAbertos.length,
      ticketsFechados: ticketsFechados.length,
      totalTicketsUnicos: apontamentosTickets.length,
    });

    // ABERTOS | MÊS: Usar tickets já filtrados por data_abertura
    const abertosIncidente = ticketsAbertos.filter((a) => a.cod_tipo === 'Incidente').length;

    const abertosSolicitacao = ticketsAbertos.filter(
      (a) => a.cod_tipo && a.cod_tipo !== 'Incidente'
    ).length;

    // Debug: Verificar tipos de chamados abertos
    const tiposAbertos = ticketsAbertos.reduce((acc: any, t: any) => {
      const tipo = t.cod_tipo || 'SEM_TIPO';
      acc[tipo] = (acc[tipo] || 0) + 1;
      return acc;
    }, {});

    console.log('🔍 DEBUG TIPOS ABERTOS:', {
      total: ticketsAbertos.length,
      tiposEncontrados: tiposAbertos,
      incidenteContado: abertosIncidente,
      solicitacaoContado: abertosSolicitacao,
      amostra: ticketsAbertos.slice(0, 5).map((t) => ({
        nro: t.nro_solicitacao,
        cod_tipo: t.cod_tipo,
        data_abertura: t.data_abertura,
      })),
    });

    // FECHADOS | MÊS: Usar tickets já filtrados por data_fechamento
    const fechadosIncidente = ticketsFechados.filter((a) => a.cod_tipo === 'Incidente').length;

    const fechadosSolicitacao = ticketsFechados.filter(
      (a) => a.cod_tipo && a.cod_tipo !== 'Incidente'
    ).length;

    console.log('📈 Dados calculados (CARDS - sempre de tickets):', {
      abertos: {
        solicitacao: abertosSolicitacao,
        incidente: abertosIncidente,
        total: abertosSolicitacao + abertosIncidente,
      },
      fechados: {
        solicitacao: fechadosSolicitacao,
        incidente: fechadosIncidente,
        total: fechadosSolicitacao + fechadosIncidente,
      },
    });

    // Calcular SLA médio (simplificado - % de chamados fechados vs abertos)
    const totalAbertos = abertosSolicitacao + abertosIncidente;
    const totalFechados = fechadosSolicitacao + fechadosIncidente;
    const slaMedio = totalAbertos > 0 ? (totalFechados / totalAbertos) * 100 : 0;

    console.log('✅ VOLUMETRIA FINAL (100% TICKETS):', {
      fonte: 'apontamentos_tickets_aranda',
      abertos: totalAbertos,
      fechados: totalFechados,
      backlog: apontamentosTickets.filter((a) => !a.data_solucao).length,
      slaMedio: Math.round(slaMedio * 10) / 10,
      esperado: {
        abertos: 13,
        fechados: 17,
      },
      diferenca: {
        abertos: totalAbertos - 13,
        fechados: totalFechados - 17,
      },
    });

    // Backlog = Chamados em aberto da empresa ATÉ o período do book (mesmo critério da aba Backlog)
    // IMPORTANTE: Filtra por data_abertura <= último dia do mês para alinhar com aba Backlog
    const ultimoDiaMes = new Date(ano, mes, 0).toISOString();
    console.log('📊 Buscando backlog total (chamados em aberto até o período)...', {
      dataLimite: ultimoDiaMes,
    });
    const { data: ticketsBacklogTotal, error: errorBacklog } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('nro_solicitacao')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .lte('data_abertura', ultimoDiaMes)
      .not('status', 'in', '("Closed","Resolved","Canceled","Cancelled")')
      .neq('cod_tipo', 'Problema')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    if (errorBacklog) {
      console.error('❌ Erro ao buscar backlog total:', errorBacklog);
    }

    const totalBacklog = (ticketsBacklogTotal || []).length;

    console.log('✅ Backlog total calculado:', {
      total: totalBacklog,
      criterio:
        'status NOT IN (Closed, Resolved, Canceled, Cancelled) AND data_abertura <= último dia do mês',
      dataLimite: ultimoDiaMes,
      alinhado_com: 'aba Backlog',
    });

    // Gerar dados do semestre (últimos 6 meses) - buscar dados reais
    const chamadosSemestre = await this.buscarChamadosSemestre(
      empresaNomeCompleto,
      mes,
      ano,
      diaInicioApuracao,
      diaFimApuracao
    );

    // Agrupar por grupo - passar os tickets abertos e fechados separadamente
    const chamadosPorGrupo = await this.agruparPorGrupo(ticketsAbertos, ticketsFechados);

    // Taxa de resolução - baseada apenas em tickets
    const taxaResolucao =
      apontamentosTickets.length > 0
        ? Math.round((totalFechados / apontamentosTickets.length) * 100)
        : 0;

    // Chamados por causa - passar abertos e fechados separadamente
    const chamadosPorCausa = await this.agruparChamadosPorCausa(ticketsAbertos, ticketsFechados);

    // Calcular SLA médio dos últimos 5 meses e variação vs mês anterior
    const slaMedioData = await this.calcularSLAMedioUltimos5Meses(empresaNomeCompleto, mes, ano);

    return {
      abertos_mes: {
        solicitacao: abertosSolicitacao,
        incidente: abertosIncidente,
      },
      fechados_mes: {
        solicitacao: fechadosSolicitacao,
        incidente: fechadosIncidente,
      },
      sla_medio: slaMedioData.sla_medio,
      sla_medio_variacao: slaMedioData.variacao_mes_anterior,
      total_backlog: totalBacklog,
      chamados_semestre: chamadosSemestre,
      chamados_por_grupo: chamadosPorGrupo,
      taxa_resolucao: taxaResolucao,
      backlog_por_causa: chamadosPorCausa,
    };
  }

  /**
   * Calcula SLA médio dos últimos 5 meses e variação vs mês anterior
   * SLA = (Incidentes - Violados) / Incidentes * 100
   */
  private async calcularSLAMedioUltimos5Meses(
    empresaNomeCompleto: string,
    mesAtual: number,
    anoAtual: number
  ): Promise<{ sla_medio: number; variacao_mes_anterior: number }> {
    console.log('📊 Calculando SLA médio dos últimos 5 meses...');

    const slasPorMes: number[] = [];

    // Calcular SLA para os últimos 5 meses
    for (let i = 4; i >= 0; i--) {
      let mes = mesAtual - i;
      let ano = anoAtual;

      while (mes <= 0) {
        mes += 12;
        ano -= 1;
      }

      const dataInicio = new Date(ano, mes - 1, 1);
      const proximoMesInicio = new Date(ano, mes, 1);

      // Buscar incidentes fechados do mês
      const { data: ticketsFechados } = await supabase
        .from('apontamentos_tickets_aranda')
        .select('*')
        .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
        .gte('data_fechamento', dataInicio.toISOString())
        .lt('data_fechamento', proximoMesInicio.toISOString())
        .eq('cod_tipo', 'Incidente')
        .eq('status', 'Closed')
        .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
        .eq('caso_pai', 'SIM')
        .not(
          'nome_grupo',
          'in',
          '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
        )
        .not('nome_grupo', 'like', 'AMS DX %')
        .not('nome_grupo', 'like', 'AMS PRJ %')
        .not('nome_grupo', 'like', 'AMS SAP %')
        .not('nome_grupo', 'like', 'BPO %')
        .not('nome_grupo', 'like', 'PROJETOS APL %');

      const totalIncidentes = (ticketsFechados || []).length;

      // Contar violados APENAS com cod_resolucao elegível
      const codResolucaoElegiveisMedia = [
        'AMS SAP',
        'AMS SAP (Banco=S |SLA=S)',
        'AMS SAP (Banco=S| SLA=S)',
        'Consultoria',
        'Consultoria (Banco=S |SLA=S)',
        'Consultoria (Banco=S| SLA=S)',
        'Consultoria - Banco de Dados',
        'Consultoria - Banco de Dados (Banco=S |SLA=S)',
        'Consultoria - Banco de Dados (Banco=S| SLA=S)',
        'Consultoria – Banco de Dados',
        'Consultoria – Banco de Dados (Banco=S |SLA=S)',
        'Consultoria – Banco de Dados (Banco=S| SLA=S)',
        'Consultoria - Nota Publicada',
        'Consultoria - Nota Publicada (Banco=S |SLA=S)',
        'Consultoria - Nota Publicada (Banco=S| SLA=S)',
        'Consultoria – Nota Publicada',
        'Consultoria – Nota Publicada (Banco=S |SLA=S)',
        'Consultoria – Nota Publicada (Banco=S| SLA=S)',
        'Consultoria - Solução Paliativa',
        'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
        'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
        'Consultoria – Solução Paliativa',
        'Consultoria – Solução Paliativa (Banco=S |SLA=S)',
        'Consultoria – Solução Paliativa (Banco=S| SLA=S)',
      ];
      const totalViolados = (ticketsFechados || []).filter(
        (t) =>
          t.tds_cumprido === 'TDS Vencido' && codResolucaoElegiveisMedia.includes(t.cod_resolucao)
      ).length;

      // Calcular SLA do mês
      const slaMes =
        totalIncidentes > 0
          ? Math.round(((totalIncidentes - totalViolados) / totalIncidentes) * 100)
          : 100;

      slasPorMes.push(slaMes);
    }

    // Calcular média dos 5 meses
    const slaMedio =
      slasPorMes.length > 0
        ? Math.round((slasPorMes.reduce((sum, sla) => sum + sla, 0) / slasPorMes.length) * 10) / 10
        : 0;

    // Calcular variação vs mês anterior (penúltimo mês vs último mês)
    let variacaoMesAnterior = 0;
    if (slasPorMes.length >= 2) {
      const slaMesAnterior = slasPorMes[slasPorMes.length - 2]; // Penúltimo
      const slaMesAtual = slasPorMes[slasPorMes.length - 1]; // Último
      variacaoMesAnterior = Math.round((slaMesAtual - slaMesAnterior) * 10) / 10;
    }

    console.log('✅ SLA médio calculado:', {
      slasPorMes,
      slaMedio,
      variacaoMesAnterior,
    });

    return {
      sla_medio: slaMedio,
      variacao_mes_anterior: variacaoMesAnterior,
    };
  }

  /**
   * Busca dados de chamados dos últimos 6 meses
   * Usa os mesmos filtros dos cards (APENAS apontamentos_tickets_aranda)
   * OTIMIZADO: Faz apenas 2 queries (abertos e fechados) para todos os 6 meses
   */
  private async buscarChamadosSemestre(
    empresaNomeCompleto: string,
    mesAtual: number,
    anoAtual: number,
    diaInicioApuracao: number = 1,
    diaFimApuracao: number = 0
  ): Promise<ChamadosSemestreData[]> {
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

    // Calcular data inicial (6 meses atrás) e data final (fim do mês atual)
    let mesInicial = mesAtual - 5;
    let anoInicial = anoAtual;

    while (mesInicial <= 0) {
      mesInicial += 12;
      anoInicial -= 1;
    }

    const { dataInicio } = calcularPeriodoApuracao(
      mesInicial,
      anoInicial,
      diaInicioApuracao,
      diaFimApuracao
    );
    const { dataFim } = calcularPeriodoApuracao(
      mesAtual,
      anoAtual,
      diaInicioApuracao,
      diaFimApuracao
    );

    console.log('📅 Buscando dados do semestre:', {
      empresa: empresaNomeCompleto,
      periodo: `${MESES_NOMES[mesInicial - 1]}/${anoInicial} até ${MESES_NOMES[mesAtual - 1]}/${anoAtual}`,
      dataInicio: dataInicio.toISOString(),
      dataFim: dataFim.toISOString(),
      mesInicial,
      anoInicial,
      mesAtual,
      anoAtual,
    });

    // Buscar TODOS os tickets ABERTOS dos últimos 6 meses (1 query) — exclui Cancelled
    const { data: ticketsAbertos, error: errorAbertos } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('nro_solicitacao, cod_tipo, data_abertura')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .gte('data_abertura', dataInicio.toISOString())
      .lte('data_abertura', dataFim.toISOString())
      .neq('cod_tipo', 'Problema')
      .neq('status', 'Cancelled')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    if (errorAbertos) {
      console.error('❌ Erro ao buscar tickets abertos do semestre:', errorAbertos);
    }

    console.log('🔍 DEBUG TICKETS ABERTOS:', {
      total: ticketsAbertos?.length || 0,
      amostra: ticketsAbertos?.slice(0, 3).map((t) => ({
        nro: t.nro_solicitacao,
        tipo: t.cod_tipo,
        data: t.data_abertura,
      })),
    });

    // Buscar TODOS os tickets FECHADOS dos últimos 6 meses (1 query) — apenas status Closed
    const { data: ticketsFechados, error: errorFechados } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('nro_solicitacao, cod_tipo, data_fechamento')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .gte('data_fechamento', dataInicio.toISOString())
      .lte('data_fechamento', dataFim.toISOString())
      .neq('cod_tipo', 'Problema')
      .eq('status', 'Closed')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    if (errorFechados) {
      console.error('❌ Erro ao buscar tickets fechados do semestre:', errorFechados);
    }

    console.log('🔍 DEBUG TICKETS FECHADOS:', {
      total: ticketsFechados?.length || 0,
      amostra: ticketsFechados?.slice(0, 3).map((t) => ({
        nro: t.nro_solicitacao,
        tipo: t.cod_tipo,
        data: t.data_fechamento,
      })),
    });

    // Agrupar tickets por mês
    const resultado: ChamadosSemestreData[] = [];

    for (let i = 5; i >= 0; i--) {
      let mes = mesAtual - i;
      let ano = anoAtual;

      while (mes <= 0) {
        mes += 12;
        ano -= 1;
      }

      const { dataInicio: mesInicio, dataFim: mesFim } = calcularPeriodoApuracao(
        mes,
        ano,
        diaInicioApuracao,
        diaFimApuracao
      );

      // Contar abertos deste mês
      const abertosDoMes = (ticketsAbertos || []).filter((t) => {
        const dataAbertura = new Date(t.data_abertura);
        return dataAbertura >= mesInicio && dataAbertura <= mesFim;
      }).length;

      // Contar fechados deste mês
      const fechadosDoMes = (ticketsFechados || []).filter((t) => {
        const dataFechamento = new Date(t.data_fechamento);
        return dataFechamento >= mesInicio && dataFechamento <= mesFim;
      }).length;

      console.log(`📊 ${MESES_NOMES[mes - 1]}/${ano}:`, {
        abertos: abertosDoMes,
        fechados: fechadosDoMes,
        periodo: `${mesInicio.toLocaleDateString()} - ${mesFim.toLocaleDateString()}`,
      });

      resultado.push({
        mes: MESES_NOMES[mes - 1],
        abertos: abertosDoMes,
        fechados: fechadosDoMes,
      });
    }

    console.log('📈 Dados do semestre gerados:', {
      empresa: empresaNomeCompleto,
      totalAbertos: (ticketsAbertos || []).length,
      totalFechados: (ticketsFechados || []).length,
      dados: resultado,
      somaAbertos: resultado.reduce((sum, d) => sum + d.abertos, 0),
      somaFechados: resultado.reduce((sum, d) => sum + d.fechados, 0),
    });

    return resultado;
  }

  /**
   * Gera dados vazios para o semestre (placeholder)
   */
  private gerarChamadosSemestreVazio() {
    const meses = ['ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO'];
    return meses.map((mes) => ({
      mes,
      abertos: 0,
      fechados: 0,
    }));
  }

  /**
   * Agrupa apontamentos por grupo
   * MAPEAMENTO: nome_grupo (apontamentos_tickets_aranda) → grupo (de_para_categoria) → grupo_book
   */
  private async agruparPorGrupo(ticketsAbertos: any[], ticketsFechados: any[]) {
    // Buscar mapeamento de nome_grupo → grupo_book
    const mapeamento = await this.buscarMapeamentoGrupos();

    const grupos = new Map<string, { total: number; abertos: number; fechados: number }>();

    // Log de debug: Mostrar amostra de tickets e mapeamento
    console.log('🔍 DEBUG MAPEAMENTO - Amostra de tickets abertos:', {
      total: ticketsAbertos.length,
      amostra: ticketsAbertos.slice(0, 3).map((t) => ({
        nro_solicitacao: t.nro_solicitacao,
        nome_grupo: t.nome_grupo,
        grupo_mapeado: mapeamento.get(t.nome_grupo) || t.nome_grupo,
      })),
    });

    // Processar tickets abertos
    ticketsAbertos.forEach((a) => {
      // Usar campo 'nome_grupo' do ticket para mapear → grupo_book via de_para_categoria
      const grupoTicket = a.nome_grupo || 'SEM CATEGORIA';
      // Mapear nome_grupo → grupo_book usando de_para_categoria
      const grupoMapeado = mapeamento.get(grupoTicket) || grupoTicket;

      if (!grupos.has(grupoMapeado)) {
        grupos.set(grupoMapeado, { total: 0, abertos: 0, fechados: 0 });
      }
      const stats = grupos.get(grupoMapeado)!;
      stats.abertos++;
    });

    // Processar tickets fechados
    ticketsFechados.forEach((a) => {
      // Usar campo 'nome_grupo' do ticket para mapear → grupo_book via de_para_categoria
      const grupoTicket = a.nome_grupo || 'SEM CATEGORIA';
      // Mapear nome_grupo → grupo_book usando de_para_categoria
      const grupoMapeado = mapeamento.get(grupoTicket) || grupoTicket;

      if (!grupos.has(grupoMapeado)) {
        grupos.set(grupoMapeado, { total: 0, abertos: 0, fechados: 0 });
      }
      const stats = grupos.get(grupoMapeado)!;
      stats.fechados++;
    });

    // Calcular total para cada grupo
    grupos.forEach((stats) => {
      stats.total = stats.abertos + stats.fechados;
    });

    // Ordenar por total (maior para menor)
    const gruposArray = Array.from(grupos.entries())
      .map(([grupo, stats]) => {
        const totalGeral = ticketsAbertos.length + ticketsFechados.length;
        return {
          grupo,
          total: stats.total,
          abertos: stats.abertos,
          fechados: stats.fechados,
          percentual: totalGeral > 0 ? Math.round((stats.total / totalGeral) * 100) : 0,
        };
      })
      .sort((a, b) => b.total - a.total);

    console.log('📊 Chamados agrupados por grupo (MAPEAMENTO: categoria → grupo_book):', {
      totalGrupos: gruposArray.length,
      totalAbertos: ticketsAbertos.length,
      totalFechados: ticketsFechados.length,
      mapeamentosAplicados: mapeamento.size,
      grupos: gruposArray.map((g) => ({
        nome: g.grupo,
        total: g.total,
        abertos: g.abertos,
        fechados: g.fechados,
      })),
    });

    return gruposArray;
  }

  /**
   * Agrupa backlog por origem
   */
  /**
   * Agrupa TODOS os chamados por causa (cod_resolucao)
   * Usado na aba Volumetria
   * MODIFICADO: Agora recebe abertos e fechados separadamente para exibir na tabela
   * MAPEAMENTO: cod_resolucao → categoria (de_para_categoria) → grupo_book
   */
  private async agruparChamadosPorCausa(ticketsAbertos: any[], ticketsFechados: any[]) {
    // Buscar mapeamento de categorias
    const mapeamento = await this.buscarMapeamentoGrupos();

    const causas = new Map<
      string,
      {
        incidente: number;
        solicitacao: number;
        abertos: number;
        fechados: number;
      }
    >();

    // Processar tickets ABERTOS
    ticketsAbertos.forEach((a) => {
      const causaOriginal = a.cod_resolucao || 'Sem Código de Resolução - Ainda não classificado';
      // Mapear cod_resolucao para grupo_book usando de_para_categoria
      const causaMapeada = mapeamento.get(causaOriginal) || causaOriginal;

      if (!causas.has(causaMapeada)) {
        causas.set(causaMapeada, { incidente: 0, solicitacao: 0, abertos: 0, fechados: 0 });
      }
      const stats = causas.get(causaMapeada)!;
      stats.abertos++;

      // Contar por tipo
      if (a.cod_tipo === 'Incidente') {
        stats.incidente++;
      } else {
        stats.solicitacao++;
      }
    });

    // Processar tickets FECHADOS
    ticketsFechados.forEach((a) => {
      const causaOriginal = a.cod_resolucao || 'Sem Código de Resolução - Ainda não classificado';
      // Mapear cod_resolucao para grupo_book usando de_para_categoria
      const causaMapeada = mapeamento.get(causaOriginal) || causaOriginal;

      if (!causas.has(causaMapeada)) {
        causas.set(causaMapeada, { incidente: 0, solicitacao: 0, abertos: 0, fechados: 0 });
      }
      const stats = causas.get(causaMapeada)!;
      stats.fechados++;

      // Contar por tipo (apenas se não foi contado nos abertos)
      // Na verdade, precisamos recontar porque um ticket pode estar em ambos
      if (a.cod_tipo === 'Incidente') {
        stats.incidente++;
      } else {
        stats.solicitacao++;
      }
    });

    const resultado = Array.from(causas.entries())
      .map(([origem, stats]) => ({
        origem,
        incidente: stats.incidente,
        solicitacao: stats.solicitacao,
        total: stats.incidente + stats.solicitacao,
        abertos: stats.abertos,
        fechados: stats.fechados,
      }))
      .sort((a, b) => b.total - a.total);

    console.log('📊 Chamados agrupados por causa (cod_resolucao) - COM MAPEAMENTO:', {
      totalCausas: resultado.length,
      mapeamentosAplicados: mapeamento.size,
      causas: resultado.map((c) => ({
        causa: c.origem,
        incidente: c.incidente,
        solicitacao: c.solicitacao,
        total: c.total,
        abertos: c.abertos,
        fechados: c.fechados,
      })),
    });

    return resultado;
  }

  /**
   * Agrupa BACKLOG (não fechados) por causa (cod_resolucao)
   * Usado na aba Backlog
   * MAPEAMENTO: cod_resolucao → categoria (de_para_categoria) → grupo_book
   */
  private async agruparBacklogPorCausa(backlog: any[]) {
    // Buscar mapeamento de categorias
    const mapeamento = await this.buscarMapeamentoGrupos();

    const causas = new Map<string, { incidente: number; solicitacao: number }>();

    backlog.forEach((a) => {
      // Usar cod_resolucao como causa
      const causaOriginal = a.cod_resolucao || 'Sem Código de Resolução - Ainda não classificado';
      // Mapear cod_resolucao para grupo_book usando de_para_categoria
      const causaMapeada = mapeamento.get(causaOriginal) || causaOriginal;

      if (!causas.has(causaMapeada)) {
        causas.set(causaMapeada, { incidente: 0, solicitacao: 0 });
      }
      const stats = causas.get(causaMapeada)!;

      // Usar cod_tipo para determinar se é Incidente ou Solicitação
      if (a.cod_tipo === 'Incidente') {
        stats.incidente++;
      } else {
        stats.solicitacao++;
      }
    });

    const resultado = Array.from(causas.entries())
      .map(([origem, stats]) => ({
        origem,
        incidente: stats.incidente,
        solicitacao: stats.solicitacao,
        total: stats.incidente + stats.solicitacao,
      }))
      .sort((a, b) => b.total - a.total);

    console.log('📊 Backlog agrupado por causa (cod_resolucao) - COM MAPEAMENTO:', {
      totalCausas: resultado.length,
      mapeamentosAplicados: mapeamento.size,
      causas: resultado.map((c) => ({
        causa: c.origem,
        incidente: c.incidente,
        solicitacao: c.solicitacao,
        total: c.total,
      })),
    });

    return resultado;
  }

  /**
   * Agrupa backlog por grupo (nome_grupo)
   * MAPEAMENTO: categoria (apontamentos_tickets_aranda) → grupo_book (de_para_categoria)
   */
  private async agruparPorGrupoBacklog(backlog: any[]) {
    // Buscar mapeamento de categorias → grupo_book
    const mapeamento = await this.buscarMapeamentoGrupos();

    const grupos = new Map<string, number>();

    backlog.forEach((a) => {
      // Usar campo 'nome_grupo' do ticket para mapear → grupo_book via de_para_categoria
      const grupoTicket = a.nome_grupo || 'SEM CATEGORIA';
      // Mapear nome_grupo → grupo_book usando de_para_categoria
      const grupoMapeado = mapeamento.get(grupoTicket) || grupoTicket;
      grupos.set(grupoMapeado, (grupos.get(grupoMapeado) || 0) + 1);
    });

    const resultado = Array.from(grupos.entries())
      .map(([grupo, total]) => ({ grupo, total }))
      .sort((a, b) => b.total - a.total);

    console.log('📊 Backlog agrupado por grupo (MAPEAMENTO: categoria → grupo_book):', {
      totalGrupos: resultado.length,
      mapeamentosAplicados: mapeamento.size,
      grupos: resultado,
    });

    return resultado;
  }

  /**
   * Gera dados de SLA
   * MODIFICADO: Buscar dados reais de apontamentos_tickets_aranda
   * REGRA: SLA = (Total Incidentes - Violados) / Total Incidentes * 100
   * Só é elegível se Total Incidentes >= quantidade_minima_chamados_sla
   */
  private async gerarDadosSLA(
    empresaId: string,
    empresaNomeCompleto: string,
    mes: number,
    ano: number,
    requerimentos: any[],
    metaSLA: number,
    quantidadeMinimaIncidentes: number
  ): Promise<BookSLAData> {
    console.log('📊 Gerando dados de SLA...', {
      empresa: empresaNomeCompleto,
      mes,
      ano,
      periodo: `${String(mes).padStart(2, '0')}/${ano}`,
      metaSLA,
      quantidadeMinimaIncidentes,
    });

    const dataInicio = new Date(ano, mes - 1, 1);
    const dataFim = new Date(ano, mes, 0, 23, 59, 59);
    const proximoMesInicio = new Date(ano, mes, 1);

    console.log('📅 Período SLA:', {
      empresa: empresaNomeCompleto,
      mes,
      ano,
      dataInicio: dataInicio.toISOString(),
      dataFim: dataFim.toISOString(),
    });

    // FECHADOS: Todos os chamados fechados no mês (com data_fechamento) — apenas status Closed
    const { data: ticketsFechados, error: errorFechados } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('*')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .gte('data_fechamento', dataInicio.toISOString())
      .lt('data_fechamento', proximoMesInicio.toISOString())
      .neq('cod_tipo', 'Problema')
      .eq('status', 'Closed')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    if (errorFechados) {
      console.error('❌ Erro ao buscar tickets fechados:', errorFechados);
    }

    const fechados = (ticketsFechados || []).length;

    // INCIDENTES: Incidentes fechados no mês (base para cálculo do SLA)
    // O card "FECHADOS" exibe apenas Incidentes (IM), não Solicitações
    const incidentes = (ticketsFechados || []).filter((t) => t.cod_tipo === 'Incidente').length;

    // INCIDENTES ELEGÍVEIS: Incidentes com cod_resolucao específicos para elegibilidade
    const codResolucaoElegiveis = [
      'AMS SAP',
      'AMS SAP (Banco=S |SLA=S)',
      'AMS SAP (Banco=S| SLA=S)',
      'Consultoria',
      'Consultoria (Banco=S |SLA=S)',
      'Consultoria (Banco=S| SLA=S)',
      'Consultoria - Banco de Dados',
      'Consultoria - Banco de Dados (Banco=S |SLA=S)',
      'Consultoria - Banco de Dados (Banco=S| SLA=S)',
      'Consultoria – Banco de Dados',
      'Consultoria – Banco de Dados (Banco=S |SLA=S)',
      'Consultoria – Banco de Dados (Banco=S| SLA=S)',
      'Consultoria - Nota Publicada',
      'Consultoria - Nota Publicada (Banco=S |SLA=S)',
      'Consultoria - Nota Publicada (Banco=S| SLA=S)',
      'Consultoria – Nota Publicada',
      'Consultoria – Nota Publicada (Banco=S |SLA=S)',
      'Consultoria – Nota Publicada (Banco=S| SLA=S)',
      'Consultoria - Solução Paliativa',
      'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
      'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
      'Consultoria – Solução Paliativa',
      'Consultoria – Solução Paliativa (Banco=S |SLA=S)',
      'Consultoria – Solução Paliativa (Banco=S| SLA=S)',
    ];

    // CONSULTORIAS FECHADAS: Incidentes com cod_resolucao exclusivamente do tipo Consultoria
    // (exclui AMS SAP — usado apenas para elegibilidade SLA, não para o card)
    const codResolucaoConsultoria = [
      'Consultoria',
      'Consultoria (Banco=S |SLA=S)',
      'Consultoria (Banco=S| SLA=S)',
      'Consultoria - Banco de Dados',
      'Consultoria - Banco de Dados (Banco=S |SLA=S)',
      'Consultoria - Banco de Dados (Banco=S| SLA=S)',
      'Consultoria - Nota Publicada',
      'Consultoria - Nota Publicada (Banco=S |SLA=S)',
      'Consultoria - Nota Publicada (Banco=S| SLA=S)',
    ];

    const consultoriasFechadas = (ticketsFechados || []).filter(
      (t) => t.cod_tipo === 'Incidente' && codResolucaoConsultoria.includes(t.cod_resolucao)
    ).length;

    const incidentesElegiveis = (ticketsFechados || []).filter(
      (t) => t.cod_tipo === 'Incidente' && codResolucaoElegiveis.includes(t.cod_resolucao)
    ).length;

    console.log('📊 Incidentes para elegibilidade:', {
      totalIncidentes: incidentes,
      incidentesElegiveis,
      codResolucaoElegiveis,
      amostra: (ticketsFechados || [])
        .filter((t) => t.cod_tipo === 'Incidente')
        .slice(0, 5)
        .map((t) => ({
          nro: t.nro_solicitacao,
          cod_resolucao: t.cod_resolucao,
          elegivel: codResolucaoElegiveis.includes(t.cod_resolucao),
        })),
    });

    // VIOLADOS: Incidentes fechados no mês que têm tds_cumprido = 'TDS Vencido' (mesma base de dados)
    const incidentesFechadosArray = (ticketsFechados || []).filter(
      (t) => t.cod_tipo === 'Incidente'
    );
    const violados = incidentesFechadosArray.filter((t) => t.tds_cumprido === 'TDS Vencido').length;

    // Verificar se os violados têm cod_resolucao elegível
    const violadosElegiveis = incidentesFechadosArray.filter(
      (t) => t.tds_cumprido === 'TDS Vencido' && codResolucaoElegiveis.includes(t.cod_resolucao)
    ).length;

    const violadosNaoElegiveis = violados - violadosElegiveis;

    console.log('📊 Violados por elegibilidade:', {
      totalViolados: violados,
      violadosElegiveis,
      violadosNaoElegiveis,
      amostra: incidentesFechadosArray
        .filter((t) => t.tds_cumprido === 'TDS Vencido')
        .slice(0, 5)
        .map((t) => ({
          nro: t.nro_solicitacao,
          cod_resolucao: t.cod_resolucao,
          elegivel: codResolucaoElegiveis.includes(t.cod_resolucao),
        })),
    });

    console.log('✅ Dados SLA calculados:', {
      fechados,
      incidentes,
      incidentesElegiveis,
      violados,
      violadosElegiveis,
      violadosNaoElegiveis,
      quantidadeMinimaIncidentes,
      fonte: 'apontamentos_tickets_aranda',
    });

    // NOVA LÓGICA DE CÁLCULO DO SLA
    // SLA = (Incidentes - Violados) / Incidentes * 100
    // ELEGIBILIDADE = Incidentes com cod_resolucao específicos >= quantidade mínima
    let slaPercentual = 0;
    let status: 'no_prazo' | 'vencido' = 'no_prazo';
    let slaElegivel = true;
    let mensagemNaoElegivel = '';
    let mensagemVioladosNaoElegiveis = '';

    if (incidentes > 0) {
      // SLA usa apenas violados com cod_resolucao elegível
      slaPercentual = Math.round(((incidentes - violadosElegiveis) / incidentes) * 100);

      // Verificar se é elegível para avaliação (baseado em incidentes com cod_resolucao específicos)
      if (incidentesElegiveis < quantidadeMinimaIncidentes) {
        slaElegivel = false;
        mensagemNaoElegivel =
          'A quantidade mínima de chamados fechados de Incidente/Consultoria necessária para aplicação de penalidade é 7';
        status = 'no_prazo'; // Não avalia como vencido se não for elegível
        console.log('⚠️ SLA NÃO ELEGÍVEL:', {
          incidentes,
          incidentesElegiveis,
          minimoRequerido: quantidadeMinimaIncidentes,
          mensagem: mensagemNaoElegivel,
        });
      } else {
        // Elegível: verificar se está no prazo ou vencido
        status = slaPercentual >= metaSLA ? 'no_prazo' : 'vencido';
        console.log('✅ SLA ELEGÍVEL:', {
          incidentes,
          incidentesElegiveis,
          minimoRequerido: quantidadeMinimaIncidentes,
          percentual: slaPercentual,
          meta: metaSLA,
          status,
        });
      }

      // Verificar se há violados não elegíveis
      if (violadosNaoElegiveis > 0) {
        mensagemVioladosNaoElegiveis = `${violadosNaoElegiveis} chamado(s) violado(s) não possui(em) código de resolução elegível para avaliação de SLA.`;
        console.log('⚠️ VIOLADOS NÃO ELEGÍVEIS:', {
          violadosNaoElegiveis,
          mensagem: mensagemVioladosNaoElegiveis,
        });
      }
    } else {
      // Sem incidentes = 100% de SLA
      slaPercentual = 100;
      status = 'no_prazo';
    }

    // Histórico de SLA (últimos 6 meses: mês atual + 5 anteriores)
    const historicoSLA = await this.calcularSLAHistorico(
      empresaId,
      empresaNomeCompleto,
      mes,
      ano,
      metaSLA,
      quantidadeMinimaIncidentes
    );

    // Detalhes dos chamados violados (top 10) - APENAS com cod_resolucao elegível
    const chamadosViolados = incidentesFechadosArray
      .filter(
        (t) => t.tds_cumprido === 'TDS Vencido' && codResolucaoElegiveis.includes(t.cod_resolucao)
      )
      .slice(0, 10)
      .map((t) => ({
        id_chamado: t.nro_solicitacao,
        ticket_externo: t.ticket_externo || 'N/A',
        tipo: (t.cod_tipo === 'Incidente' ? 'Incidente' : 'Requisição') as
          'Incidente' | 'Requisição',
        data_abertura: new Date(t.data_abertura).toLocaleDateString('pt-BR'),
        data_solucao: t.data_solucao
          ? new Date(t.data_solucao).toLocaleDateString('pt-BR')
          : 'Pendente',
        grupo_atendedor: t.nome_grupo || 'N/A',
      }));

    return {
      sla_percentual: slaPercentual,
      meta_percentual: metaSLA,
      status: status,
      fechados: incidentes, // Apenas Incidentes (IM) fechados no mês
      incidentes: incidentes,
      consultorias_fechadas: consultoriasFechadas,
      violados: violadosElegiveis, // Apenas violados com cod_resolucao elegível
      sla_historico: historicoSLA,
      chamados_violados: chamadosViolados,
      sla_elegivel: slaElegivel,
      mensagem_nao_elegivel: mensagemNaoElegivel,
      mensagem_violados_nao_elegiveis: mensagemVioladosNaoElegiveis,
    };
  }

  /**
   * Gera dados vazios de SLA (fallback)
   */
  private gerarDadosSLAVazio(metaSLA: number): BookSLAData {
    return {
      sla_percentual: 0,
      meta_percentual: metaSLA,
      status: 'vencido',
      fechados: 0,
      incidentes: 0,
      consultorias_fechadas: 0,
      violados: 0,
      sla_historico: [],
      chamados_violados: [],
    };
  }

  /**
   * Gera dados de backlog
   * FILTRO APLICADO: Chamados em aberto (status NOT IN ('Closed', 'Resolved', 'Canceled'))
   * IMPORTANTE: item_configuracao IS NULL OU item_configuracao != '000000 - PROJETOS APL'
   * Conforme SQL de referência fornecido
   */
  private async gerarDadosBacklog(
    empresaNomeCompleto: string,
    mes: number,
    ano: number
  ): Promise<BookBacklogData> {
    // Calcular último dia do mês para filtrar backlog do período
    const ultimoDiaMes = new Date(ano, mes, 0); // Dia 0 do próximo mês = último dia do mês atual
    const dataLimite = ultimoDiaMes.toISOString();

    console.log('📊 Buscando backlog (chamados em aberto até o período):', {
      empresa: empresaNomeCompleto,
      periodo: `${mes.toString().padStart(2, '0')}/${ano}`,
      dataLimite,
      filtros: {
        data_abertura: `<= ${dataLimite}`,
        status: 'NOT IN (Closed, Resolved, Canceled, Cancelled)',
        cod_tipo: '!= Problema',
        item_configuracao: 'IS NULL OR != 000000 - PROJETOS APL',
        caso_pai: 'SIM',
        nome_grupo: 'NOT IN (AMS APL - TÉCNICO, CA SDM, PROJETOS APL - PLSQL)',
      },
    });

    // Buscar tickets de backlog (chamados em aberto ATÉ o período selecionado)
    // FILTRO CORRETO: item_configuracao IS NULL OU != '000000 - PROJETOS APL'
    // FILTRO DE DATA: Apenas chamados abertos até o último dia do mês/ano do book
    const { data: ticketsBacklog, error } = await supabase
      .from('apontamentos_tickets_aranda')
      .select('*')
      .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
      .lte('data_abertura', dataLimite)
      .not('status', 'in', '("Closed","Resolved","Canceled","Cancelled")')
      .neq('cod_tipo', 'Problema')
      .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
      .eq('caso_pai', 'SIM')
      .not(
        'nome_grupo',
        'in',
        '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
      )
      .not('nome_grupo', 'like', 'AMS DX %')
      .not('nome_grupo', 'like', 'AMS PRJ %')
      .not('nome_grupo', 'like', 'AMS SAP %')
      .not('nome_grupo', 'like', 'BPO %')
      .not('nome_grupo', 'like', 'PROJETOS APL %');

    if (error) {
      console.error('❌ Erro ao buscar backlog:', error);
    }

    const backlog = ticketsBacklog || [];

    console.log('📊 Backlog encontrado:', {
      total: backlog.length,
      incidentes: backlog.filter((t) => t.cod_tipo === 'Incidente').length,
      solicitacoes: backlog.filter((t) => t.cod_tipo !== 'Incidente').length,
      esperado: 11,
      diferenca: backlog.length - 11,
      amostra: backlog.slice(0, 5).map((t) => ({
        nro: t.nro_solicitacao,
        status: t.status,
        cod_tipo: t.cod_tipo,
        data_abertura: t.data_abertura,
        item_configuracao: t.item_configuracao,
        nome_grupo: t.nome_grupo,
      })),
    });

    const incidente = backlog.filter((r) => r.cod_tipo === 'Incidente').length;
    const solicitacao = backlog.length - incidente;

    // Calcular aging (idade dos chamados baseado em data_abertura)
    const agingChamados = this.calcularAging(backlog);

    // Distribuição por grupo (nome_grupo)
    const distribuicaoPorGrupo = (await this.agruparPorGrupoBacklog(backlog)).map((grupo) => ({
      grupo: grupo.grupo,
      total: grupo.total,
      percentual: backlog.length > 0 ? Math.round((grupo.total / backlog.length) * 100) : 0,
    }));

    // Backlog por causa (cod_resolucao)
    const backlogPorCausa = await this.agruparBacklogPorCausa(backlog);

    console.log('✅ Dados de backlog processados:', {
      total: backlog.length,
      incidente,
      solicitacao,
      grupos: distribuicaoPorGrupo.length,
      causas: backlogPorCausa.length,
      faixasAging: agingChamados.length,
    });

    return {
      total: backlog.length,
      incidente,
      solicitacao,
      aging_chamados: agingChamados,
      distribuicao_por_grupo: distribuicaoPorGrupo,
      backlog_por_causa: backlogPorCausa,
    };
  }

  /**
   * Gera dados de consumo baseado no tipo de contrato
   * - tipo_contrato = 'horas': Busca de apontamentos_aranda
   * - tipo_contrato = 'tickets': Busca de apontamentos_tickets_aranda
   * - tipo_contrato = 'ambos': Busca de ambas as tabelas
   */
  private async gerarDadosConsumo(
    empresaId: string,
    empresaNomeCompleto: string,
    empresaNomeAbreviado: string,
    mes: number,
    ano: number,
    tipoContrato: 'horas' | 'tickets' | 'ambos' | null,
    baselineHoras: number
  ): Promise<BookConsumoData> {
    console.log('📊 Gerando dados de consumo:', {
      empresa: empresaNomeCompleto,
      mes,
      ano,
      tipoContrato,
      baselineHoras,
    });

    let horasTotal = 0;
    let horasIncidente = 0;
    let horasSolicitacao = 0;
    let totalRegistros = 0;
    let distribuicaoCausa: any[] = [];

    const dataInicio = new Date(ano, mes - 1, 1);
    const proximoMesInicio = new Date(ano, mes, 1);

    // Buscar dados baseado no tipo de contrato
    if (tipoContrato === 'horas') {
      // Buscar de apontamentos_aranda (horas) - APENAS para tipo_contrato = 'horas'
      // Para tipo 'ambos', exibimos apenas a visão de tickets no Book
      // IMPORTANTE: Usa nome_completo da tabela empresas_clientes para buscar em org_us_final
      // FILTROS CORRETOS: org_us_final, data_atividade, ativi_interna, tipo_chamado, item_configuracao, cod_resolucao
      // CORREÇÃO: Usar match exato (sem wildcards %) para evitar capturar org_us_final de
      // outras organizações que contenham o nome da empresa como substring
      // Ex: "BRFONSDAGUIRRE-Sonda Procwork" não deve ser capturado para "SONDA PROCWORK INFORMATICA LTDA"
      console.log(
        '🔍 Buscando apontamentos_aranda com nome_completo (match exato):',
        empresaNomeCompleto
      );
      console.log('📅 Período:', { dataInicio, proximoMesInicio });

      const { data: apontamentosHoras, error: errorApontamentos } = await supabase
        .from('apontamentos_aranda')
        .select('*')
        .ilike('org_us_final', empresaNomeCompleto)
        .eq('ativi_interna', 'Não')
        .in('tipo_chamado', ['IM', 'RF', 'PM'])
        .neq('item_configuracao', '000000 - PROJETOS APL')
        .or(
          'caso_grupo.ilike.%AMS APL%,caso_grupo.ilike.%AMS - APL%,caso_grupo.ilike.%AMS - ATENDIMENTO%,caso_grupo.ilike.%AMS T&M%'
        ) // Filtrar por grupo do caso
        .in('cod_resolucao', [
          'Alocação',
          'Alocação (Banco=S |SLA=N)',
          'Alocação (Banco=S| SLA=N)',
          'Alocação - T&M',
          'Alocação - T&M Banco de Horas (Banco=S |SLA=N)',
          'Alocação - T&M (Banco=S| SLA=N)',
          'AMS SAP',
          'AMS SAP (Banco=S |SLA=S)',
          'AMS SAP (Banco=S| SLA=S)',
          'Aplicação de Nota / Licença - Contratados',
          'Aplicação de Nota / Licença (Banco=S |SLA=N)',
          'Consultoria',
          'Consultoria (Banco=S |SLA=S)',
          'Consultoria (Banco=S| SLA=S)',
          'Consultoria - Banco de Dados',
          'Consultoria - Banco de Dados (Banco=S |SLA=S)',
          'Consultoria - Banco de Dados (Banco=S| SLA=S)',
          'Consultoria - Nota Publicada',
          'Consultoria - Nota Publicada (Banco=S |SLA=S)',
          'Consultoria - Nota Publicada (Banco=S| SLA=S)',
          'Consultoria - Solução Paliativa',
          'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
          'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
          'Dúvida',
          'Dúvida (Banco=S |SLA=N)',
          'Erro de classificação na abertura',
          'Erro de classificação na abertura (Banco=S |SLA=N)',
          'Erro de classificação na abertura (Banco=S| SLA=N)',
          'Erro de programa especifico (SEM SLA)',
          'Erro de programa especifico (Banco=S |SLA=N)',
          'Erro de programa especifico (Banco=S| SLA=N)',
          'Levantamento de Versão / Orçamento',
          'Levantamento de Versão / Orçamento (Banco=S |SLA=N)',
          'Levantamento de Versão /Orçamento (Banco=S |SLA=N)',
          'Monitoramento DBA',
          'Monitoramento DBA (Banco=S |SLA=N)',
          'Nota Publicada',
          'Nota Publicada (Banco=S |SLA=N)',
          'Nota Publicada (Banco=S| SLA=N)',
          'Parametrização / Cadastro',
          'Parametrização / Cadastro (Banco=S |SLA=N)',
          'Parametrização / Funcionalidade',
          'Parametrização / Funcionalidade (Banco=S |SLA=N)',
          'Parametrização / Funcionalidade (Banco=S| SLA=N)',
          'Validação de Arquivo',
          'Validação de Arquivo (Banco=S |SLA=N)',
          'Validação de Arquivo (Banco=S| SLA=N)',
        ])
        .gte('data_atividade', dataInicio.toISOString())
        .lt('data_atividade', proximoMesInicio.toISOString());

      if (errorApontamentos) {
        console.error('❌ Erro ao buscar apontamentos_aranda:', errorApontamentos);
      }

      console.log('📊 Resultado da busca apontamentos_aranda:', {
        total: apontamentosHoras?.length || 0,
        primeiros10: apontamentosHoras?.slice(0, 10).map((a) => ({
          id: a.id,
          id_externo: a.id_externo,
          nro_chamado: a.nro_chamado,
          nro_tarefa: a.nro_tarefa,
          tempo_gasto_horas: a.tempo_gasto_horas,
          tempo_gasto_minutos: a.tempo_gasto_minutos,
          analista: a.analista_tarefa,
          data_atividade: a.data_atividade,
          tipo_chamado: a.tipo_chamado,
          ativi_interna: a.ativi_interna,
          item_configuracao: a.item_configuracao,
        })),
        filtrosAplicados: {
          org_us_final: empresaNomeCompleto,
          ativi_interna: 'Não',
          tipo_chamado: ['IM', 'RF', 'PM'],
          item_configuracao_diferente_de: '000000 - PROJETOS APL',
          periodo: `${dataInicio.toISOString()} até ${proximoMesInicio.toISOString()}`,
        },
      });

      if (apontamentosHoras && apontamentosHoras.length > 0) {
        // Todos os apontamentos retornados pela query são contabilizados.
        // A detecção de extemporâneos (retroativos pós-fechamento) é feita separadamente
        // pelo bancoHorasQuarentenaService ao comparar synced_at > fechado_em.
        const apontamentosFiltrados = apontamentosHoras;

        // Calcular horas baseado em tempo_gasto_horas (formato: "HH:MM:SS" ou "HH:MM")
        // IMPORTANTE: Ignorar segundos, considerar apenas horas e minutos
        // SEPARAR por tipo_chamado: IM = Incidente, RF = Solicitação
        const detalhesConversao: any[] = [];
        let horasApontadasIncidente = 0;
        let horasApontadasSolicitacao = 0;

        const horasApontadas = apontamentosFiltrados.reduce((sum, a) => {
          const tempoStr = a.tempo_gasto_horas;

          if (!tempoStr) {
            console.log('⚠️ Registro sem tempo_gasto_horas:', {
              id: a.id,
              id_externo: a.id_externo,
              nro_chamado: a.nro_chamado,
              nro_tarefa: a.nro_tarefa,
              tempo_gasto_minutos: a.tempo_gasto_minutos,
            });
            return sum;
          }

          // Converter formato "HH:MM:SS" ou "HH:MM" para horas decimais
          // IGNORANDO SEGUNDOS (apenas horas e minutos)
          const partes = tempoStr.split(':');
          const horas = parseInt(partes[0]) || 0;
          const minutos = parseInt(partes[1]) || 0;
          // Segundos são ignorados propositalmente (partes[2] não é usado)

          const totalHoras = horas + minutos / 60;

          // Separar por tipo de chamado
          if (a.tipo_chamado === 'IM') {
            horasApontadasIncidente += totalHoras;
          } else if (a.tipo_chamado === 'RF') {
            horasApontadasSolicitacao += totalHoras;
          } else {
            // PM (Problema) ou outros tipos vão para solicitação
            horasApontadasSolicitacao += totalHoras;
          }

          detalhesConversao.push({
            nro_chamado: a.nro_chamado,
            nro_tarefa: a.nro_tarefa,
            tipo_chamado: a.tipo_chamado,
            tempo_original: tempoStr,
            horas_extraidas: horas,
            minutos_extraidos: minutos,
            segundos_ignorados: partes[2] || '0',
            horas_decimal: totalHoras.toFixed(4),
            analista: a.analista_tarefa,
            classificacao: a.tipo_chamado === 'IM' ? 'INCIDENTE' : 'SOLICITAÇÃO',
          });

          return sum + totalHoras;
        }, 0);

        // Somar aos totais gerais
        horasTotal += horasApontadas;
        horasIncidente += horasApontadasIncidente;
        horasSolicitacao += horasApontadasSolicitacao;
        totalRegistros += apontamentosFiltrados.length;

        console.log('✅ Horas de apontamentos_aranda:', {
          registros: apontamentosHoras.length,
          horasCalculadas: horasApontadas.toFixed(4),
          horasFormatadas: this.formatarHoras(horasApontadas),
          horasIncidente: horasApontadasIncidente.toFixed(4),
          horasSolicitacao: horasApontadasSolicitacao.toFixed(4),
          verificacao: `${horasApontadasIncidente.toFixed(4)} + ${horasApontadasSolicitacao.toFixed(4)} = ${(horasApontadasIncidente + horasApontadasSolicitacao).toFixed(4)} (deve ser igual a ${horasApontadas.toFixed(4)})`,
          somaManual: detalhesConversao
            .reduce((sum, d) => sum + parseFloat(d.horas_decimal), 0)
            .toFixed(4),
          observacao: 'Segundos são ignorados, apenas horas e minutos são considerados',
          filtros: {
            org_us_final: empresaNomeCompleto,
            ativi_interna: 'Não',
            tipo_chamado: ['IM', 'RF', 'PM'],
            item_configuracao_excluido: '000000 - PROJETOS APL',
          },
        });

        // Log detalhado de TODOS os registros para debug
        console.log('🔍 DETALHAMENTO COMPLETO DOS REGISTROS:');
        console.table(detalhesConversao);

        console.log('📊 RESUMO DA CONVERSÃO:', {
          totalRegistros: detalhesConversao.length,
          somaHorasDecimais: detalhesConversao
            .reduce((sum, d) => sum + parseFloat(d.horas_decimal), 0)
            .toFixed(4),
          horasIncidente: horasApontadasIncidente.toFixed(4) + ' horas',
          horasSolicitacao: horasApontadasSolicitacao.toFixed(4) + ' horas',
          horasTotal: horasApontadas.toFixed(4) + ' horas',
          registrosIncidente: detalhesConversao.filter((d) => d.tipo_chamado === 'IM').length,
          registrosSolicitacao: detalhesConversao.filter((d) => d.tipo_chamado === 'RF').length,
          registrosOutros: detalhesConversao.filter(
            (d) => d.tipo_chamado !== 'IM' && d.tipo_chamado !== 'RF'
          ).length,
        });
      } else {
        console.log(
          '⚠️ Nenhum apontamento encontrado em apontamentos_aranda para:',
          empresaNomeCompleto
        );
      }
    }

    if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
      // Buscar de apontamentos_tickets_aranda (tickets fechados)
      // CORREÇÃO: Usar mesma lógica do bancoHorasIntegracaoService.buscarConsumoTickets
      // Filtrar por data_fechamento + status = 'Closed' (em vez de data_solucao + caso_pai)
      const dataFimMes = new Date(ano, mes, 0, 23, 59, 59, 999);
      // IMPORTANTE: Usar nome_completo para match exato (sem wildcards)
      // O campo organizacao no banco contém o nome completo da empresa
      const nomeParaBuscaTickets = empresaNomeCompleto;

      console.log('🎫 [gerarDadosConsumo] Buscando tickets com mesma lógica do banco de horas:', {
        nomeParaBusca: nomeParaBuscaTickets,
        data_fechamento_inicio: dataInicio.toISOString(),
        data_fechamento_fim: dataFimMes.toISOString(),
        status: 'Closed',
      });

      const { data: ticketsFechados } = await supabase
        .from('apontamentos_tickets_aranda')
        .select('*')
        .ilike('organizacao', nomeParaBuscaTickets) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
        .gte('data_fechamento', dataInicio.toISOString())
        .lte('data_fechamento', dataFimMes.toISOString())
        .eq('status', 'Closed')
        .neq('item_configuracao', '000000 - PROJETOS APL')
        .in('cod_resolucao', [
          'Alocação',
          'Alocação (Banco=S |SLA=N)',
          'Alocação (Banco=S| SLA=N)',
          'Alocação - T&M',
          'Alocação T&M',
          'Alocação - T&M Banco de Horas (Banco=S |SLA=N)',
          'Alocação - T&M (Banco=S| SLA=N)',
          'AMS SAP',
          'AMS SAP (Banco=S |SLA=S)',
          'AMS SAP (Banco=S| SLA=S)',
          'Aplicação de Nota / Licença - Contratados',
          'Aplicação de Nota / Licença (Banco=S |SLA=N)',
          'Consultoria',
          'Consultoria (Banco=S |SLA=S)',
          'Consultoria (Banco=S| SLA=S)',
          'Consultoria - Banco de Dados',
          'Consultoria - Banco de Dados (Banco=S |SLA=S)',
          'Consultoria - Banco de Dados (Banco=S| SLA=S)',
          'Consultoria - Nota Publicada',
          'Consultoria - Nota Publicada (Banco=S |SLA=S)',
          'Consultoria - Nota Publicada (Banco=S| SLA=S)',
          'Consultoria - Solução Paliativa',
          'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
          'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
          'Dúvida',
          'Dúvida (Banco=S |SLA=N)',
          'Erro de classificação na abertura',
          'Erro de classificação na abertura (Banco=S |SLA=N)',
          'Erro de classificação na abertura (Banco=S| SLA=N)',
          'Erro de programa especifico (SEM SLA)',
          'Erro de programa especifico (Banco=S |SLA=N)',
          'Erro de programa especifico (Banco=S| SLA=N)',
          'Levantamento de Versão / Orçamento',
          'Levantamento de Versão / Orçamento (Banco=S |SLA=N)',
          'Levantamento de Versão /Orçamento (Banco=S |SLA=N)',
          'Monitoramento DBA',
          'Monitoramento DBA (Banco=S |SLA=N)',
          'Nota Publicada',
          'Nota Publicada (Banco=S |SLA=N)',
          'Parametrização / Cadastro',
          'Parametrização / Cadastro (Banco=S |SLA=N)',
          'Parametrização / Funcionalidade',
          'Parametrização / Funcionalidade (Banco=S |SLA=N)',
          'Parametrização / Funcionalidade (Banco=S| SLA=N)',
          'Validação de Arquivo',
          'Validação de Arquivo (Banco=S |SLA=N)',
          'Validação de Arquivo (Banco=S| SLA=N)',
        ])
        .or(
          'nome_grupo.ilike.%AMS APL%,nome_grupo.ilike.%AMS - APL%,nome_grupo.ilike.%AMS - ATENDIMENTO%,nome_grupo.ilike.%AMS T&M%'
        );

      console.log('🎫 [gerarDadosConsumo] Tickets encontrados:', {
        quantidade: ticketsFechados?.length || 0,
        filtros: {
          organizacao: nomeParaBuscaTickets,
          data_fechamento_inicio: dataInicio.toISOString(),
          data_fechamento_fim: dataFimMes.toISOString(),
          status: 'Closed',
        },
      });

      if (ticketsFechados && ticketsFechados.length > 0) {
        if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
          // Para tipo ticket ou ambos: cada chamado conta como 1 ticket
          const ticketsIncidente = ticketsFechados.filter((t) => t.cod_tipo === 'Incidente').length;
          const ticketsSolicitacao = ticketsFechados.length - ticketsIncidente;

          horasTotal += ticketsFechados.length;
          horasIncidente += ticketsIncidente;
          horasSolicitacao += ticketsSolicitacao;
          totalRegistros += ticketsFechados.length;
        } else {
          // Para tipo horas: calcular horas normalmente
          const horasTickets = ticketsFechados.reduce((sum, t) => {
            const dias = Number(t.tempo_gasto_dias) || 0;
            const horas = Number(t.tempo_gasto_horas) || 0;
            const minutos = Number(t.tempo_gasto_minutos) || 0;

            // Converter tudo para horas: (dias * 24) + horas + (minutos / 60)
            const totalHoras = dias * 24 + horas + minutos / 60;
            return sum + totalHoras;
          }, 0);

          // Separar por tipo
          const horasTicketsIncidente = ticketsFechados
            .filter((t) => t.cod_tipo === 'Incidente')
            .reduce((sum, t) => {
              const dias = Number(t.tempo_gasto_dias) || 0;
              const horas = Number(t.tempo_gasto_horas) || 0;
              const minutos = Number(t.tempo_gasto_minutos) || 0;
              return sum + dias * 24 + horas + minutos / 60;
            }, 0);

          const horasTicketsSolicitacao = horasTickets - horasTicketsIncidente;

          horasTotal += horasTickets;
          horasIncidente += horasTicketsIncidente;
          horasSolicitacao += horasTicketsSolicitacao;
          totalRegistros += ticketsFechados.length;
        }

        // Distribuição por causa (cod_resolucao)
        const causasMap = new Map<string, number>();
        ticketsFechados.forEach((t) => {
          const causa = t.cod_resolucao || 'SEM CAUSA';
          causasMap.set(causa, (causasMap.get(causa) || 0) + 1);
        });

        distribuicaoCausa = Array.from(causasMap.entries()).map(([causa, quantidade]) => ({
          causa,
          quantidade,
          percentual: totalRegistros > 0 ? Math.round((quantidade / totalRegistros) * 100) : 0,
        }));

        console.log('✅ Horas de apontamentos_tickets_aranda:', {
          registros: ticketsFechados.length,
          horasTotal,
          horasIncidente,
          horasSolicitacao,
        });
      }
    }

    // Calcular percentual consumido
    const percentualConsumido =
      baselineHoras > 0 ? Math.round((horasTotal / baselineHoras) * 100) : 0;

    // Calcular percentuais individuais de incidente e solicitação
    const percentualIncidente =
      horasTotal > 0 ? Math.round((horasIncidente / horasTotal) * 100) : 0;

    const percentualSolicitacao =
      horasTotal > 0 ? Math.round((horasSolicitacao / horasTotal) * 100) : 0;

    // Verificação de consistência
    const somaVerificacao = horasIncidente + horasSolicitacao;
    const diferencaVerificacao = Math.abs(horasTotal - somaVerificacao);

    if (diferencaVerificacao > 0.01) {
      console.warn('⚠️ INCONSISTÊNCIA DETECTADA:', {
        horasTotal: horasTotal.toFixed(4),
        horasIncidente: horasIncidente.toFixed(4),
        horasSolicitacao: horasSolicitacao.toFixed(4),
        soma: somaVerificacao.toFixed(4),
        diferenca: diferencaVerificacao.toFixed(4),
      });
    } else {
      console.log('✅ VERIFICAÇÃO OK: Incidente + Solicitação = Total', {
        horasIncidente: horasIncidente.toFixed(4),
        horasSolicitacao: horasSolicitacao.toFixed(4),
        soma: somaVerificacao.toFixed(4),
        horasTotal: horasTotal.toFixed(4),
      });
    }

    // Histórico de consumo (últimos 6 meses)
    const historicoConsumo = await this.calcularHistoricoConsumoReal(
      empresaNomeCompleto,
      empresaNomeAbreviado,
      mes,
      ano,
      tipoContrato
    );

    // Histórico de requerimentos (últimos 6 meses)
    const historicoRequerimentos = await this.calcularHistoricoRequerimentos(
      empresaId,
      mes,
      ano,
      tipoContrato
    );

    // Mesclar histórico de consumo com histórico de requerimentos
    const historicoCompleto = historicoConsumo.map((consumo, index) => ({
      ...consumo,
      requerimentos_horas: historicoRequerimentos[index]?.requerimentos_horas || '00:00',
      requerimentos_valor_numerico:
        historicoRequerimentos[index]?.requerimentos_valor_numerico || 0,
    }));

    console.log('✅ Dados de consumo calculados:', {
      horasTotal: horasTotal.toFixed(2),
      horasTotalFormatado: this.formatarHoras(horasTotal),
      horasIncidente: horasIncidente.toFixed(2),
      horasSolicitacao: horasSolicitacao.toFixed(2),
      percentualIncidente: percentualIncidente + '%',
      percentualSolicitacao: percentualSolicitacao + '%',
      baselineHoras: baselineHoras.toFixed(2),
      percentualConsumido,
      totalRegistros,
      empresa: empresaNomeCompleto,
      periodo: `${mes}/${ano}`,
    });

    // Buscar requerimentos descontados do período
    const requerimentosDescontados = await this.buscarRequerimentosDescontados(empresaId, mes, ano);

    // Buscar dados de banco de horas do ciclo para snapshot
    const bancoHorasTrimestre = await this.buscarBancoHorasCiclo(empresaId, mes, ano);

    // Buscar taxa de hora excedente para snapshot
    const taxaHoraExcedente = await this.buscarTaxaHoraExcedente(empresaId, mes, ano);

    return {
      horas_consumo:
        tipoContrato === 'tickets' || tipoContrato === 'ambos'
          ? String(Math.round(horasTotal))
          : this.formatarHoras(horasTotal),
      baseline_apl:
        tipoContrato === 'tickets' || tipoContrato === 'ambos'
          ? String(Math.round(baselineHoras))
          : this.formatarHoras(baselineHoras),
      incidente:
        horasIncidente > 0
          ? tipoContrato === 'tickets' || tipoContrato === 'ambos'
            ? String(Math.round(horasIncidente))
            : this.formatarHoras(horasIncidente)
          : '--',
      solicitacao:
        tipoContrato === 'tickets' || tipoContrato === 'ambos'
          ? String(Math.round(horasSolicitacao))
          : this.formatarHoras(horasSolicitacao),
      percentual_consumido: percentualConsumido,
      percentual_incidente: percentualIncidente,
      percentual_solicitacao: percentualSolicitacao,
      historico_consumo: historicoCompleto,
      distribuicao_causa:
        distribuicaoCausa.length > 0
          ? distribuicaoCausa
          : [{ causa: 'SEM DADOS', quantidade: 0, percentual: 0 }],
      requerimentos_descontados: requerimentosDescontados,
      total_geral: totalRegistros,
      banco_horas_trimestre: bancoHorasTrimestre,
      taxa_hora_excedente: taxaHoraExcedente,
    };
  }

  /**
   * Busca dados de banco de horas do ciclo para incluir no snapshot do book.
   * Replica a lógica do componente BookConsumo.buscarBancoHorasTrimestre()
   * para que o PDF tenha os dados sem precisar buscar em tempo real.
   */
  private async buscarBancoHorasCiclo(empresaId: string, mes: number, ano: number): Promise<any[]> {
    try {
      // 1. Buscar dados da empresa para pegar periodo_apuracao e inicio_vigencia
      const { data: empresa, error: empresaError } = await supabase
        .from('empresas_clientes')
        .select('periodo_apuracao, inicio_vigencia')
        .eq('id', empresaId)
        .single();

      if (empresaError || !empresa) {
        console.error('❌ [buscarBancoHorasCiclo] Erro ao buscar empresa:', empresaError);
        return [];
      }

      const periodoApuracao = empresa.periodo_apuracao || 3;
      const inicioVigencia = empresa.inicio_vigencia;

      // 2. Calcular os meses do ciclo
      const mesesCiclo: { mes: number; ano: number }[] = [];

      if (inicioVigencia) {
        const [anoVigencia, mesVigencia] = inicioVigencia.split('-').map(Number);
        const mesesDesdeInicio = (ano - anoVigencia) * 12 + (mes - mesVigencia);
        const cicloAtual = Math.floor(mesesDesdeInicio / periodoApuracao);
        const mesesAteInicioCiclo = cicloAtual * periodoApuracao;
        let mesInicioCiclo = mesVigencia + mesesAteInicioCiclo;
        let anoInicioCiclo = anoVigencia;

        while (mesInicioCiclo > 12) {
          mesInicioCiclo -= 12;
          anoInicioCiclo += 1;
        }

        for (let i = 0; i < periodoApuracao; i++) {
          let mesCalc = mesInicioCiclo + i;
          let anoCalc = anoInicioCiclo;
          while (mesCalc > 12) {
            mesCalc -= 12;
            anoCalc += 1;
          }
          mesesCiclo.push({ mes: mesCalc, ano: anoCalc });
        }
      } else {
        // Fallback: trimestral padrão
        const primeiroMes = Math.floor((mes - 1) / 3) * 3 + 1;
        for (let i = 0; i < 3; i++) {
          const mesCalc = primeiroMes + i;
          if (mesCalc <= 12) {
            mesesCiclo.push({ mes: mesCalc, ano });
          } else {
            mesesCiclo.push({ mes: mesCalc - 12, ano: ano + 1 });
          }
        }
      }

      console.log('📊 [buscarBancoHorasCiclo] Meses do ciclo:', mesesCiclo);

      // 3. Buscar dados de cada mês
      const resultados = await Promise.all(
        mesesCiclo.map(async ({ mes: m, ano: a }) => {
          const { data, error } = await supabase
            .from('banco_horas_calculos')
            .select('*')
            .eq('empresa_id', empresaId)
            .eq('mes', m)
            .eq('ano', a)
            .maybeSingle();

          if (error && error.code !== 'PGRST116') {
            console.error(`❌ [buscarBancoHorasCiclo] Erro ${m}/${a}:`, error);
          }

          return {
            mes: m,
            ano: a,
            dados: data || null,
          };
        })
      );

      console.log(
        '✅ [buscarBancoHorasCiclo] Dados carregados:',
        resultados.map((r) => ({
          mes: r.mes,
          ano: r.ano,
          temDados: !!r.dados,
        }))
      );

      return resultados;
    } catch (error) {
      console.error('❌ [buscarBancoHorasCiclo] Erro:', error);
      return [];
    }
  }

  /**
   * Busca a taxa de hora excedente para incluir no snapshot do book.
   * Replica a lógica do componente BookConsumo.buscarTaxaExcedente()
   */
  private async buscarTaxaHoraExcedente(
    empresaId: string,
    mes: number,
    ano: number
  ): Promise<number> {
    try {
      const dataReferencia = `${ano}-${String(mes).padStart(2, '0')}-01`;

      // Buscar taxas vigentes ou vencidas (mais recente primeiro)
      const { data: taxas, error } = await supabase
        .from('taxas_clientes')
        .select('id, vigencia_inicio, vigencia_fim, tipo_produto, tipo_calculo_adicional')
        .eq('cliente_id', empresaId)
        .lte('vigencia_inicio', dataReferencia)
        .order('vigencia_inicio', { ascending: false });

      if (error || !taxas || taxas.length === 0) {
        console.log('⚠️ [buscarTaxaHoraExcedente] Nenhuma taxa encontrada');
        return 0;
      }

      const taxaMaisRecente = taxas[0];

      // Buscar valores da função Funcional (remota)
      const { data: valores, error: valoresError } = await supabase
        .from('valores_taxas_funcoes')
        .select('valor_base, valor_adicional, funcao')
        .eq('taxa_id', taxaMaisRecente.id)
        .eq('tipo_hora', 'remota');

      if (valoresError || !valores || valores.length === 0) {
        console.log('⚠️ [buscarTaxaHoraExcedente] Nenhum valor encontrado');
        return 0;
      }

      const valorFuncional = valores.find((v: any) => v.funcao === 'Funcional');
      if (!valorFuncional) {
        console.log('⚠️ [buscarTaxaHoraExcedente] Função Funcional não encontrada');
        return 0;
      }

      // Prioridade: valor_adicional cadastrado > cálculo
      let taxaHoraAdicional: number;

      if (valorFuncional.valor_adicional && valorFuncional.valor_adicional > 0) {
        taxaHoraAdicional = valorFuncional.valor_adicional;
      } else if (taxaMaisRecente.tipo_calculo_adicional === 'normal') {
        // CORREÇÃO: Usar soma para evitar imprecisão de ponto flutuante
        taxaHoraAdicional =
          Math.round((valorFuncional.valor_base + valorFuncional.valor_base * 0.15) * 100) / 100;
      } else {
        // Média das funções principais
        const funcoesPrincipais = [
          'Funcional',
          'Técnico (Instalação / Atualização)',
          'ABAP - PL/SQL',
        ];
        const valoresPrincipais = valores
          .filter((v: any) => funcoesPrincipais.includes(v.funcao))
          .map((v: any) =>
            v.valor_adicional && v.valor_adicional > 0
              ? v.valor_adicional
              : Math.round((v.valor_base + v.valor_base * 0.15) * 100) / 100
          );

        if (valoresPrincipais.length === 0) return 0;
        taxaHoraAdicional =
          valoresPrincipais.reduce((a: number, b: number) => a + b, 0) / valoresPrincipais.length;
      }

      console.log('✅ [buscarTaxaHoraExcedente] Taxa calculada:', taxaHoraAdicional);
      return taxaHoraAdicional;
    } catch (error) {
      console.error('❌ [buscarTaxaHoraExcedente] Erro:', error);
      return 0;
    }
  }

  /**
   * Busca requerimentos descontados do banco de horas no período
   * IMPORTANTE: O book do mês X mostra requerimentos do mês X
   * Exemplo: Book de Janeiro/2026 mostra requerimentos de Janeiro/2026
   */
  private async buscarRequerimentosDescontados(empresaId: string, mes: number, ano: number) {
    try {
      // Buscar requerimentos do MESMO mês do book
      const mesCobranca = `${String(mes).padStart(2, '0')}/${ano}`;

      console.log('🔍 Buscando requerimentos descontados:', {
        empresaId,
        mesBook: `${String(mes).padStart(2, '0')}/${ano}`,
        mesRequerimento: mesCobranca,
        observacao: 'Book do mês X mostra requerimentos do mês X',
      });

      // Buscar diretamente por cliente_id - APENAS BANCO DE HORAS
      const { data: requerimentos, error } = await supabase
        .from('requerimentos')
        .select('*')
        .eq('cliente_id', empresaId)
        .eq('mes_cobranca', mesCobranca)
        .eq('tipo_cobranca', 'Banco de Horas')
        .in('status', ['enviado_faturamento', 'faturado', 'concluido'])
        .order('data_envio_faturamento', { ascending: false });

      if (error) {
        console.error('❌ Erro ao buscar requerimentos:', error);
        return [];
      }

      console.log('✅ Requerimentos encontrados:', requerimentos?.length || 0);

      // Buscar ticket_externo para os chamados dos requerimentos
      const chamadosNumeros = (requerimentos || [])
        .map((req) => (req.chamado || '').replace('RF-', ''))
        .filter(Boolean);

      const ticketExternoReqMap: Record<string, string> = {};
      if (chamadosNumeros.length > 0) {
        const { data: ticketsData } = await supabase
          .from('apontamentos_tickets_aranda')
          .select('nro_solicitacao, ticket_externo')
          .in('nro_solicitacao', chamadosNumeros);

        if (ticketsData) {
          ticketsData.forEach((t) => {
            if (t.nro_solicitacao && t.ticket_externo) {
              ticketExternoReqMap[t.nro_solicitacao] = t.ticket_externo.trim();
            }
          });
        }
      }

      return (requerimentos || []).map((req) => {
        console.log(`\n🔍 Processando requerimento ${req.chamado}:`, {
          horas_funcional_raw: req.horas_funcional,
          horas_funcional_type: typeof req.horas_funcional,
          horas_tecnico_raw: req.horas_tecnico,
          horas_tecnico_type: typeof req.horas_tecnico,
        });

        // Converter horas para decimal (pode vir como número ou string HH:MM)
        let horasFuncional = 0;
        let horasTecnico = 0;

        // Processar horas_funcional
        if (req.horas_funcional) {
          const horasFuncionalValue = req.horas_funcional as string | number;
          if (typeof horasFuncionalValue === 'string' && horasFuncionalValue.includes(':')) {
            // Formato HH:MM
            const [h, m] = horasFuncionalValue.split(':').map(Number);
            horasFuncional = h + m / 60;
            console.log(
              `  ✅ horas_funcional (HH:MM): ${horasFuncionalValue} → ${horasFuncional.toFixed(2)}h`
            );
          } else {
            // Formato decimal
            horasFuncional = Number(horasFuncionalValue) || 0;
            console.log(
              `  ✅ horas_funcional (decimal): ${horasFuncionalValue} → ${horasFuncional.toFixed(2)}h`
            );
          }
        } else {
          console.log(`  ⚠️ horas_funcional: null/undefined`);
        }

        // Processar horas_tecnico
        if (req.horas_tecnico) {
          const horasTecnicoValue = req.horas_tecnico as string | number;
          if (typeof horasTecnicoValue === 'string' && horasTecnicoValue.includes(':')) {
            // Formato HH:MM
            const [h, m] = horasTecnicoValue.split(':').map(Number);
            horasTecnico = h + m / 60;
            console.log(
              `  ✅ horas_tecnico (HH:MM): ${horasTecnicoValue} → ${horasTecnico.toFixed(2)}h`
            );
          } else {
            // Formato decimal
            horasTecnico = Number(horasTecnicoValue) || 0;
            console.log(
              `  ✅ horas_tecnico (decimal): ${horasTecnicoValue} → ${horasTecnico.toFixed(2)}h`
            );
          }
        } else {
          console.log(`  ⚠️ horas_tecnico: null/undefined`);
        }

        const totalHorasDecimal = horasFuncional + horasTecnico;

        // Formatar total como HH:MM
        const totalHorasFormatado =
          totalHorasDecimal > 0 ? this.formatarHoras(totalHorasDecimal) : '00:00';

        console.log(`  📊 TOTAL: ${totalHorasDecimal.toFixed(2)}h → ${totalHorasFormatado}\n`);

        return {
          id: req.id,
          numero_chamado: req.chamado || '--',
          ticket_externo: ticketExternoReqMap[(req.chamado || '').replace('RF-', '')] || '',
          cliente: req.cliente_id || '--',
          modulo: req.modulo || '--',
          tipo_cobranca: req.tipo_cobranca || '--',
          horas_funcional: req.horas_funcional?.toString() || '00:00',
          horas_tecnica: req.horas_tecnico?.toString() || '00:00',
          total_horas: totalHorasFormatado,
          tickets: Number(req.quantidade_tickets) || 0,
          data_envio: req.data_envio_faturamento || null,
          data_aprovacao: req.data_aprovacao || null,
          valor_total:
            req.valor_total_funcional && req.valor_total_tecnico
              ? (Number(req.valor_total_funcional) || 0) + (Number(req.valor_total_tecnico) || 0)
              : 0,
          periodo_cobranca: req.mes_cobranca || mesCobranca,
        };
      });
    } catch (error) {
      console.error('❌ Erro ao buscar requerimentos descontados:', error);
      return [];
    }
  }

  /**
   * Busca requerimentos em desenvolvimento para a aba do Book
   * Requerimentos com status = 'lancado', tipo_cobranca = 'Banco de Horas'
   * e data_envio <= último dia do mês do book
   *
   * REGRA: Book de Fevereiro mostra TODOS os requerimentos em desenvolvimento
   * com data_envio até 28/02 (não mostra os que foram enviados depois).
   */
  private async buscarRequerimentosEmDesenvolvimentoParaBook(
    empresaId: string,
    mes: number,
    ano: number
  ): Promise<RequerimentoEmDesenvolvimentoData[]> {
    try {
      // Primeiro dia do mês do book (requerimentos aparecem A PARTIR do mês da data_envio)
      // Último dia do mês do book (não mostra requerimentos com data_envio futura)
      const dataInicioISO = `${ano}-${String(mes).padStart(2, '0')}-01`;
      const ultimoDia = new Date(ano, mes, 0).getDate();
      const dataFimISO = `${ano}-${String(mes).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;

      const { data: requerimentos, error } = await supabase
        .from('requerimentos')
        .select('*')
        .eq('cliente_id', empresaId)
        .eq('tipo_cobranca', 'Banco de Horas')
        .eq('status', 'lancado')
        .lte('data_envio', dataFimISO)
        .order('chamado', { ascending: true });

      if (error) {
        console.error('❌ Erro ao buscar requerimentos em desenvolvimento:', error);
        return [];
      }

      if (!requerimentos || requerimentos.length === 0) {
        return [];
      }

      // Filtrar: não exibir requerimentos cuja data_envio tem mês posterior ao mês do book
      // Regra: se data_envio é do mês 8 e o book é do mês 7, não exibir
      const requerimentosFiltrados = requerimentos.filter((req) => {
        if (!req.data_envio) return true;
        const partes = req.data_envio.split('-');
        const anoEnvio = parseInt(partes[0], 10);
        const mesEnvio = parseInt(partes[1], 10);
        // Se o ano+mês da data_envio é posterior ao ano+mês do book, excluir
        if (anoEnvio > ano) return false;
        if (anoEnvio === ano && mesEnvio > mes) return false;
        return true;
      });

      if (requerimentosFiltrados.length === 0) {
        return [];
      }

      // Buscar ticket_externo para os chamados
      const chamadosNumeros = requerimentosFiltrados
        .map((req) => (req.chamado || '').replace('RF-', ''))
        .filter(Boolean);

      const ticketExternoMap: Record<string, string> = {};
      if (chamadosNumeros.length > 0) {
        const { data: ticketsData } = await supabase
          .from('apontamentos_tickets_aranda')
          .select('nro_solicitacao, ticket_externo')
          .in('nro_solicitacao', chamadosNumeros);

        if (ticketsData) {
          ticketsData.forEach((t) => {
            if (t.nro_solicitacao && t.ticket_externo) {
              ticketExternoMap[t.nro_solicitacao] = t.ticket_externo.trim();
            }
          });
        }
      }

      // Nome da empresa de `empresas`; tipo de contrato do banco antigo (Fase 7, P1)
      const [{ data: empresaNome }, { tipo_contrato }] = await Promise.all([
        supabase.from('empresas').select('nome_abreviado').eq('id', empresaId).single(),
        // Como antes: falha ao ler o contrato cai no padrão, sem derrubar o Book
        buscarParametrosLegado(empresaId, 'tipo_contrato').catch(() => ({}) as Record<string, any>),
      ]);
      const empresaData = { nome_abreviado: empresaNome?.nome_abreviado, tipo_contrato };

      const nomeCliente = empresaData?.nome_abreviado || '--';
      const emTickets = contratoEmTickets(empresaData?.tipo_contrato);

      return requerimentosFiltrados.map((req) => {
        // Converter horas para formato HH:MM
        let horasFuncional = 0;
        let horasTecnico = 0;

        if (req.horas_funcional) {
          const val = req.horas_funcional as string | number;
          if (typeof val === 'string' && val.includes(':')) {
            const [h, m] = val.split(':').map(Number);
            horasFuncional = h + m / 60;
          } else {
            horasFuncional = Number(val) || 0;
          }
        }

        if (req.horas_tecnico) {
          const val = req.horas_tecnico as string | number;
          if (typeof val === 'string' && val.includes(':')) {
            const [h, m] = val.split(':').map(Number);
            horasTecnico = h + m / 60;
          } else {
            horasTecnico = Number(val) || 0;
          }
        }

        const totalDecimal = horasFuncional + horasTecnico;
        const totalH = Math.floor(totalDecimal);
        const totalM = Math.round((totalDecimal - totalH) * 60);
        const horasFuncH = Math.floor(horasFuncional);
        const horasFuncM = Math.round((horasFuncional - horasFuncH) * 60);
        const horasTecH = Math.floor(horasTecnico);
        const horasTecM = Math.round((horasTecnico - horasTecH) * 60);

        return {
          ...(emTickets ? { tickets: Number(req.quantidade_tickets) || 0 } : {}),
          id: req.id,
          numero_chamado: req.chamado || '--',
          ticket_externo: ticketExternoMap[(req.chamado || '').replace('RF-', '')] || '',
          cliente: nomeCliente,
          modulo: req.modulo || '--',
          descricao: req.descricao || '',
          tipo_cobranca: req.tipo_cobranca || '--',
          horas_funcional: `${String(horasFuncH).padStart(2, '0')}:${String(horasFuncM).padStart(2, '0')}`,
          horas_tecnica: `${String(horasTecH).padStart(2, '0')}:${String(horasTecM).padStart(2, '0')}`,
          total_horas: `${String(totalH).padStart(2, '0')}:${String(totalM).padStart(2, '0')}`,
          data_envio: req.data_envio
            ? (() => {
                // Parse manual para evitar problema de timezone (+1 dia)
                const parts = req.data_envio.split('-');
                return `${parts[2]}/${parts[1]}/${parts[0]}`;
              })()
            : '--',
          status: 'Em desenvolvimento',
          valor_total:
            (Number(req.valor_total_funcional) || 0) + (Number(req.valor_total_tecnico) || 0) ||
            undefined,
          periodo_cobranca: req.mes_cobranca || undefined,
        };
      });
    } catch (error) {
      console.error('❌ Erro ao buscar requerimentos em desenvolvimento para book:', error);
      return [];
    }
  }

  /**
   * Requerimentos faturados no mês para a aba "Requerimentos Faturados" do book.
   * Se a consulta falhar, devolve undefined (snapshot nulo): a tela busca em tempo real.
   */
  private async buscarRequerimentosFaturadosParaBook(
    empresaId: string,
    mes: number,
    ano: number
  ): Promise<RequerimentoEmDesenvolvimentoData[] | undefined> {
    try {
      return await buscarRequerimentosFaturadosParaBook(empresaId, mes, ano);
    } catch (error) {
      console.error(
        '❌ Erro ao buscar requerimentos faturados para book:',
        error instanceof Error ? error.message : (error as any)?.message
      );
      return undefined;
    }
  }

  /**
   * Gera dados de pesquisa
   *
   * REGRA DE NEGÓCIO:
   * - Busca pesquisas pelo campo data_fechamento (mês/ano do book)
   * - Pesquisas com data_resposta preenchido = RESPONDIDAS
   * - Pesquisas com data_resposta NULL = NÃO RESPONDIDAS
   * - EXCLUI grupos: "AMS APL - TÉCNICO", "CA SDM" e "PROJETOS APL - PLSQL"
   * - EXCLUI tipo_caso: "PM"
   */
  private async gerarDadosPesquisa(
    empresaId: string,
    mes: number,
    ano: number
  ): Promise<BookPesquisaData> {
    console.log('📊 Buscando dados de pesquisa:', { empresaId, mes, ano });

    try {
      // 1. Buscar nome completo da empresa
      const { data: empresaData, error: empresaError } = await supabase
        .from('empresas')
        .select('nome_completo')
        .eq('id', empresaId)
        .single();

      if (empresaError || !empresaData) {
        console.error('❌ Erro ao buscar empresa:', empresaError);
        return this.retornarDadosPesquisaVazios();
      }

      const nomeCompletoEmpresa = empresaData.nome_completo;
      console.log('🏢 Nome completo da empresa:', nomeCompletoEmpresa);

      // 2. Calcular intervalo de datas do mês do book (data_fechamento)
      const dataInicio = new Date(ano, mes - 1, 1); // Primeiro dia do mês
      const dataFim = new Date(ano, mes, 0, 23, 59, 59, 999); // Último dia do mês

      console.log('📅 Período de busca (data_fechamento):', {
        dataInicio: dataInicio.toISOString(),
        dataFim: dataFim.toISOString(),
      });
      console.log('🚫 Grupos excluídos: "AMS APL - TÉCNICO", "CA SDM", "PROJETOS APL - PLSQL"');
      console.log('🚫 Tipo de caso excluído: "PM"');

      // 3. Buscar todas as pesquisas da empresa no período (data_fechamento)
      // Excluindo grupos "AMS APL - TÉCNICO", "CA SDM" e "PROJETOS APL - PLSQL"
      // Excluindo tipo_caso "PM"
      const { data: pesquisas, error: pesquisasError } = await supabase
        .from('pesquisas_satisfacao')
        .select('*')
        .eq('empresa', nomeCompletoEmpresa)
        .gte('data_fechamento', dataInicio.toISOString())
        .lte('data_fechamento', dataFim.toISOString())
        .not(
          'grupo',
          'in',
          '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
        )
        .not('grupo', 'like', 'AMS DX %')
        .not('grupo', 'like', 'AMS PRJ %')
        .not('grupo', 'like', 'AMS SAP %')
        .not('grupo', 'like', 'BPO %')
        .not('grupo', 'like', 'PROJETOS APL %')
        .neq('tipo_caso', 'PM');

      if (pesquisasError) {
        console.error('❌ Erro ao buscar pesquisas:', pesquisasError);
        return this.retornarDadosPesquisaVazios();
      }

      console.log(`📋 Total de pesquisas encontradas (data_fechamento): ${pesquisas?.length || 0}`);

      // Se não houver pesquisas, retornar dados vazios
      if (!pesquisas || pesquisas.length === 0) {
        return this.retornarDadosPesquisaVazios();
      }

      // 4. Separar pesquisas respondidas e não respondidas (baseado em data_resposta)
      const pesquisasRespondidas = pesquisas.filter((p) => p.data_resposta !== null);
      const pesquisasNaoRespondidas = pesquisas.filter((p) => p.data_resposta === null);

      console.log(
        '✅ Pesquisas respondidas (data_resposta preenchido):',
        pesquisasRespondidas.length
      );
      console.log(
        '⏳ Pesquisas não respondidas (data_resposta NULL):',
        pesquisasNaoRespondidas.length
      );

      // 5. Calcular percentual de aderência
      const percentualAderencia =
        pesquisas.length > 0 ? (pesquisasRespondidas.length / pesquisas.length) * 100 : 0;

      // 6. Calcular nível de satisfação (apenas das respondidas)
      const nivelSatisfacao = {
        insatisfeito: 0,
        neutro: 0,
        satisfeito: 0,
      };

      pesquisasRespondidas.forEach((p) => {
        const resposta = p.resposta?.toLowerCase() || '';

        if (
          resposta.includes('insatisfeito') ||
          resposta.includes('ruim') ||
          resposta.includes('péssimo')
        ) {
          nivelSatisfacao.insatisfeito++;
        } else if (
          resposta.includes('neutro') ||
          resposta.includes('regular') ||
          resposta.includes('médio')
        ) {
          nivelSatisfacao.neutro++;
        } else if (
          resposta.includes('satisfeito') ||
          resposta.includes('bom') ||
          resposta.includes('ótimo') ||
          resposta.includes('excelente')
        ) {
          nivelSatisfacao.satisfeito++;
        }
      });

      // 7. Buscar ticket_externo da tabela apontamentos_tickets_aranda para os chamados respondidos
      const nroCasosRespondidos = pesquisasRespondidas.map((p) => p.nro_caso).filter(Boolean);

      const ticketExternoMap: Record<string, string> = {};
      if (nroCasosRespondidos.length > 0) {
        const { data: ticketsData } = await supabase
          .from('apontamentos_tickets_aranda')
          .select('nro_solicitacao, ticket_externo')
          .in('nro_solicitacao', nroCasosRespondidos);

        if (ticketsData) {
          ticketsData.forEach((t) => {
            if (t.nro_solicitacao && t.ticket_externo) {
              ticketExternoMap[t.nro_solicitacao] = t.ticket_externo;
            }
          });
        }
      }

      // 8. Buscar mapeamento de grupos (de_para_categoria) para exibir grupo_book
      const mapeamentoGrupos = await this.buscarMapeamentoGrupos();

      // 9. Montar resumo de pesquisas (apenas as respondidas)
      const resumoPesquisas = pesquisasRespondidas.map((p) => ({
        chamado: p.nro_caso || 'N/A',
        ticket_externo: ticketExternoMap[p.nro_caso] || 'N/A',
        tipo: (p.tipo_caso === 'Incidente' ? 'Incidente' : 'Requisição') as
          'Incidente' | 'Requisição',
        solicitante: p.solicitante || 'N/A',
        grupo: mapeamentoGrupos.get(p.grupo) || p.grupo || 'N/A',
        resposta: p.resposta || null,
      }));

      console.log('📊 Estatísticas calculadas (baseado em data_fechamento):', {
        total: pesquisas.length,
        respondidas: pesquisasRespondidas.length,
        naoRespondidas: pesquisasNaoRespondidas.length,
        percentualAderencia: percentualAderencia.toFixed(1) + '%',
        nivelSatisfacao,
      });

      return {
        pesquisas_respondidas: pesquisasRespondidas.length,
        pesquisas_nao_respondidas: pesquisasNaoRespondidas.length,
        pesquisas_enviadas: pesquisas.length,
        resumo_pesquisas: resumoPesquisas,
        percentual_aderencia: percentualAderencia,
        nivel_satisfacao: nivelSatisfacao,
        sem_avaliacoes: pesquisasRespondidas.length === 0,
      };
    } catch (error) {
      console.error('❌ Erro ao gerar dados de pesquisa:', error);
      return this.retornarDadosPesquisaVazios();
    }
  }

  /**
   * Retorna estrutura de dados de pesquisa vazia
   */
  private retornarDadosPesquisaVazios(): BookPesquisaData {
    return {
      pesquisas_respondidas: 0,
      pesquisas_nao_respondidas: 0,
      pesquisas_enviadas: 0,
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

  // ============================================================================
  // MÉTODOS AUXILIARES
  // ============================================================================

  /**
   * Busca requerimentos dos últimos N meses
   */
  private async buscarRequerimentosHistorico(
    empresaId: string,
    mesAtual: number,
    anoAtual: number,
    meses: number
  ): Promise<any[]> {
    const periodos: string[] = [];
    let mes = mesAtual;
    let ano = anoAtual;

    for (let i = 0; i < meses; i++) {
      periodos.push(`${String(mes).padStart(2, '0')}/${ano}`);
      mes--;
      if (mes === 0) {
        mes = 12;
        ano--;
      }
    }

    const { data } = await supabase
      .from('requerimentos')
      .select('*')
      .eq('cliente_id', empresaId)
      .in('mes_cobranca', periodos);

    return data || [];
  }

  /**
   * Agrupa requerimentos por mês
   */
  private agruparPorMes(requerimentos: any[]) {
    const mesesMap = new Map<string, { abertos: number; fechados: number }>();

    requerimentos.forEach((r) => {
      const [mes, ano] = r.mes_cobranca.split('/');
      const mesNum = parseInt(mes);
      const mesNome = MESES_ABREVIADOS[mesNum];

      if (!mesesMap.has(mesNome)) {
        mesesMap.set(mesNome, { abertos: 0, fechados: 0 });
      }

      const dados = mesesMap.get(mesNome)!;
      dados.abertos++;
      if (r.data_aprovacao) {
        dados.fechados++;
      }
    });

    return Array.from(mesesMap.entries()).map(([mes, dados]) => ({
      mes,
      abertos: dados.abertos,
      fechados: dados.fechados,
    }));
  }

  /**
   * Agrupa requerimentos por módulo
   */
  private agruparPorModulo(requerimentos: any[]) {
    const modulosMap = new Map<string, { total: number; abertos: number; fechados: number }>();

    requerimentos.forEach((r) => {
      const modulo = r.modulo || 'Outros';

      if (!modulosMap.has(modulo)) {
        modulosMap.set(modulo, { total: 0, abertos: 0, fechados: 0 });
      }

      const dados = modulosMap.get(modulo)!;
      dados.total++;
      dados.abertos++;
      if (r.data_aprovacao) {
        dados.fechados++;
      }
    });

    return Array.from(modulosMap.entries()).map(([grupo, dados]) => ({
      grupo,
      total: dados.total,
      abertos: dados.abertos,
      fechados: dados.fechados,
      percentual:
        requerimentos.length > 0 ? Math.round((dados.total / requerimentos.length) * 100) : 0,
    }));
  }

  /**
   * Calcula aging dos chamados
   * CORRIGIDO: Usa campos corretos de apontamentos_tickets_aranda
   * - data_abertura (em vez de data_envio)
   * - cod_tipo (em vez de tipo_cobranca)
   */
  private calcularAging(backlog: any[]) {
    const faixas = [
      { faixa: 'ACIMA DE 60 DIAS', min: 61, max: Infinity },
      { faixa: '30 A 60 DIAS', min: 30, max: 60 },
      { faixa: '15 A 30 DIAS', min: 15, max: 30 },
      { faixa: '05 A 15 DIAS', min: 5, max: 15 },
      { faixa: 'ATÉ 5 DIAS', min: 0, max: 5 },
    ];

    const resultado = faixas.map((f) => ({
      faixa: f.faixa,
      solicitacao: 0,
      incidente: 0,
      total: 0,
    }));

    const hoje = new Date();

    console.log('📊 Calculando aging de', backlog.length, 'chamados...');

    backlog.forEach((r) => {
      // Usar data_abertura (campo correto de apontamentos_tickets_aranda)
      if (!r.data_abertura) {
        console.warn('⚠️ Chamado sem data_abertura:', r.nro_solicitacao);
        return;
      }

      const dataAbertura = new Date(r.data_abertura);
      const diasAberto = Math.floor(
        (hoje.getTime() - dataAbertura.getTime()) / (1000 * 60 * 60 * 24)
      );

      // Usar cod_tipo (campo correto de apontamentos_tickets_aranda)
      const isIncidente = r.cod_tipo === 'Incidente';

      for (const faixa of resultado) {
        const faixaOriginal = faixas.find((f) => f.faixa === faixa.faixa)!;
        if (diasAberto >= faixaOriginal.min && diasAberto <= faixaOriginal.max) {
          if (isIncidente) {
            faixa.incidente++;
          } else {
            faixa.solicitacao++;
          }
          faixa.total++;
          break;
        }
      }
    });

    console.log('✅ Aging calculado:', resultado);

    // Retornar TODAS as faixas (mesmo com total 0) para manter estrutura do gráfico
    return resultado;
  }

  /**
   * Calcula histórico de SLA dos últimos 6 meses (mês atual + 5 anteriores)
   * ESTRATÉGIA DE SNAPSHOT:
   * - Para meses que já possuem book gerado/enviado: usa o SLA do snapshot (dados_sla)
   * - Para o mês atual (sendo gerado agora): calcula em tempo real
   * Isso garante consistência — dados de meses fechados não mudam retroativamente
   * REGRA: SLA = (Incidentes - Violados) / Incidentes * 100
   */
  private async calcularSLAHistorico(
    empresaId: string,
    empresaNomeCompleto: string,
    mesAtual: number,
    anoAtual: number,
    metaSLA: number,
    quantidadeMinimaIncidentes: number
  ) {
    console.log('📊 Calculando histórico de SLA (6 meses - com snapshot)...', {
      empresa: empresaNomeCompleto,
      empresaId,
      mesAtual,
      anoAtual,
      quantidadeMinimaIncidentes,
    });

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

    // 1. Buscar books anteriores desta empresa para usar como snapshot
    const mesesParaBuscar: string[] = [];
    const mesesInfo: { mes: number; ano: number }[] = [];

    for (let i = 5; i >= 0; i--) {
      let mes = mesAtual - i;
      let ano = anoAtual;
      while (mes <= 0) {
        mes += 12;
        ano -= 1;
      }
      mesesInfo.push({ mes, ano });
    }

    // Buscar todos os books existentes desta empresa para os meses do histórico
    // Excluir o mês atual que está sendo gerado agora (mesAtual/anoAtual)
    const { data: booksAnteriores } = await (supabase as any)
      .from('books')
      .select('mes, ano, dados_sla')
      .eq('empresa_id', empresaId)
      .in('status', ['gerado', 'enviado']);

    // Montar mapa de snapshots: chave "mes/ano" → dados SLA
    const snapshotMap = new Map<
      string,
      { percentual: number; status: 'no_prazo' | 'vencido'; elegivel: boolean }
    >();
    if (booksAnteriores) {
      for (const book of booksAnteriores) {
        // Não usar snapshot do mês que está sendo gerado agora
        if (book.mes === mesAtual && book.ano === anoAtual) continue;

        const dadosSla = book.dados_sla as any;
        if (dadosSla && dadosSla.sla_percentual !== undefined) {
          const chave = `${book.mes}/${book.ano}`;
          snapshotMap.set(chave, {
            percentual: Number(dadosSla.sla_percentual) || 0,
            status: dadosSla.status || 'no_prazo',
            elegivel: dadosSla.sla_elegivel !== false,
          });
        }
      }
    }

    console.log('📸 Snapshots encontrados:', {
      total: snapshotMap.size,
      meses: Array.from(snapshotMap.keys()),
    });

    const resultado = [];

    // 2. Para cada mês, usar snapshot se existir, senão calcular em tempo real
    for (const { mes, ano } of mesesInfo) {
      const chave = `${mes}/${ano}`;

      // Verificar se há snapshot para este mês
      if (snapshotMap.has(chave)) {
        const snapshot = snapshotMap.get(chave)!;
        console.log(`📸 ${MESES_NOMES[mes - 1]}/${ano}: Usando SNAPSHOT (${snapshot.percentual}%)`);
        resultado.push({
          mes: MESES_NOMES[mes - 1],
          percentual: snapshot.percentual,
          status: snapshot.status,
          elegivel: snapshot.elegivel,
        });
        continue;
      }

      // Sem snapshot — calcular em tempo real
      console.log(`🔄 ${MESES_NOMES[mes - 1]}/${ano}: Calculando em TEMPO REAL`);

      const dataInicio = new Date(ano, mes - 1, 1);
      const proximoMesInicio = new Date(ano, mes, 1);

      // Buscar tickets fechados do mês
      const { data: ticketsFechados } = await supabase
        .from('apontamentos_tickets_aranda')
        .select('*')
        .ilike('organizacao', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
        .gte('data_fechamento', dataInicio.toISOString())
        .lt('data_fechamento', proximoMesInicio.toISOString())
        .neq('cod_tipo', 'Problema')
        .eq('status', 'Closed')
        .or('item_configuracao.is.null,item_configuracao.neq.000000 - PROJETOS APL')
        .eq('caso_pai', 'SIM')
        .not(
          'nome_grupo',
          'in',
          '("AMS - FABRICA ABAP (SAP)","AMS - QUALIDADE E PROCESSOS","AMS APL - TÉCNICO","AMS PROJ - MP PROJETOS","AMS SAS - N2","CA SDM")'
        )
        .not('nome_grupo', 'like', 'AMS DX %')
        .not('nome_grupo', 'like', 'AMS PRJ %')
        .not('nome_grupo', 'like', 'AMS SAP %')
        .not('nome_grupo', 'like', 'BPO %')
        .not('nome_grupo', 'like', 'PROJETOS APL %');

      // Contar incidentes fechados no mês (base para cálculo)
      const incidentesFechados = (ticketsFechados || []).filter((t) => t.cod_tipo === 'Incidente');
      const totalIncidentes = incidentesFechados.length;

      // Contar incidentes elegíveis (com cod_resolucao específicos)
      const codResolucaoElegiveis = [
        'AMS SAP',
        'AMS SAP (Banco=S |SLA=S)',
        'AMS SAP (Banco=S| SLA=S)',
        'Consultoria',
        'Consultoria (Banco=S |SLA=S)',
        'Consultoria (Banco=S| SLA=S)',
        'Consultoria - Banco de Dados',
        'Consultoria - Banco de Dados (Banco=S |SLA=S)',
        'Consultoria - Banco de Dados (Banco=S| SLA=S)',
        'Consultoria – Banco de Dados',
        'Consultoria – Banco de Dados (Banco=S |SLA=S)',
        'Consultoria – Banco de Dados (Banco=S| SLA=S)',
        'Consultoria - Nota Publicada',
        'Consultoria - Nota Publicada (Banco=S |SLA=S)',
        'Consultoria - Nota Publicada (Banco=S| SLA=S)',
        'Consultoria – Nota Publicada',
        'Consultoria – Nota Publicada (Banco=S |SLA=S)',
        'Consultoria – Nota Publicada (Banco=S| SLA=S)',
        'Consultoria - Solução Paliativa',
        'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
        'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
        'Consultoria – Solução Paliativa',
        'Consultoria – Solução Paliativa (Banco=S |SLA=S)',
        'Consultoria – Solução Paliativa (Banco=S| SLA=S)',
      ];

      const incidentesElegiveis = incidentesFechados.filter((t) =>
        codResolucaoElegiveis.includes(t.cod_resolucao)
      ).length;

      // Contar violados a partir dos incidentes fechados no mês - APENAS com cod_resolucao elegível
      const totalViolados = incidentesFechados.filter(
        (t) => t.tds_cumprido === 'TDS Vencido' && codResolucaoElegiveis.includes(t.cod_resolucao)
      ).length;

      // Calcular percentual de SLA: (Incidentes - Violados Elegíveis) / Incidentes * 100
      let percentual = 0;
      let status: 'no_prazo' | 'vencido' = 'no_prazo';
      let elegivel = true;

      if (totalIncidentes > 0) {
        percentual = Math.round(((totalIncidentes - totalViolados) / totalIncidentes) * 100);

        // Verificar elegibilidade (baseado em incidentes com cod_resolucao específicos)
        elegivel = incidentesElegiveis >= quantidadeMinimaIncidentes;

        // Só avalia como vencido se for elegível (>= quantidade mínima)
        if (elegivel) {
          status = percentual >= metaSLA ? 'no_prazo' : 'vencido';
        } else {
          status = 'no_prazo'; // Não elegível = não avalia como vencido
        }
      } else {
        percentual = 100; // Sem incidentes = 100%
        status = 'no_prazo';
        elegivel = false; // Sem incidentes = não elegível
      }

      console.log(`📈 ${MESES_NOMES[mes - 1]}/${ano} (tempo real):`, {
        incidentes: totalIncidentes,
        incidentesElegiveis,
        violados: totalViolados,
        percentual,
        status,
        elegivel,
      });

      resultado.push({
        mes: MESES_NOMES[mes - 1],
        percentual,
        status,
        elegivel,
      });
    }

    console.log('✅ Histórico SLA calculado:', resultado);
    return resultado;
  }

  /**
   * Calcula histórico de consumo (método antigo - mantido para compatibilidade)
   */
  private calcularHistoricoConsumo(historico: any[], mesAtual: number, anoAtual: number) {
    const mesesMap = new Map<string, number>();

    historico.forEach((r) => {
      const [mes, ano] = r.mes_cobranca.split('/');
      const mesNum = parseInt(mes);
      const mesNome = MESES_ABREVIADOS[mesNum];

      const horas = this.converterHorasParaDecimal(r.horas_total);
      mesesMap.set(mesNome, (mesesMap.get(mesNome) || 0) + horas);
    });

    return Array.from(mesesMap.entries()).map(([mes, horas]) => ({
      mes,
      horas: this.formatarHoras(horas),
      valor_numerico: Math.round(horas * 100) / 100,
    }));
  }

  /**
   * Calcula histórico de consumo real dos últimos 6 meses
   * Busca de apontamentos_aranda e/ou apontamentos_tickets_aranda baseado no tipo_contrato
   */
  private async calcularHistoricoConsumoReal(
    empresaNomeCompleto: string,
    empresaNomeAbreviado: string,
    mesAtual: number,
    anoAtual: number,
    tipoContrato: 'horas' | 'tickets' | 'ambos' | null
  ) {
    const MESES_NOMES = [
      'JAN',
      'FEV',
      'MAR',
      'ABR',
      'MAI',
      'JUN',
      'JUL',
      'AGO',
      'SET',
      'OUT',
      'NOV',
      'DEZ',
    ];

    const resultado = [];

    // Calcular para os últimos 6 meses
    for (let i = 5; i >= 0; i--) {
      let mes = mesAtual - i;
      let ano = anoAtual;

      while (mes <= 0) {
        mes += 12;
        ano -= 1;
      }

      const dataInicio = new Date(ano, mes - 1, 1);
      const proximoMesInicio = new Date(ano, mes, 1);

      let horasMes = 0;

      // Buscar de apontamentos_aranda se necessário
      // Para tipo 'ambos', exibimos apenas a visão de tickets no Book
      if (tipoContrato === 'horas') {
        console.log(
          `🔍 Buscando histórico apontamentos_aranda (${MESES_NOMES[mes - 1]}/${ano}) com nome_completo:`,
          empresaNomeCompleto
        );

        const { data: apontamentosHoras } = await supabase
          .from('apontamentos_aranda')
          .select('tempo_gasto_horas, data_atividade, data_sistema, nro_chamado')
          .ilike('org_us_final', empresaNomeCompleto) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
          .eq('ativi_interna', 'Não')
          .in('tipo_chamado', ['IM', 'RF', 'PM'])
          .neq('item_configuracao', '000000 - PROJETOS APL')
          .or(
            'caso_grupo.ilike.%AMS APL%,caso_grupo.ilike.%AMS - APL%,caso_grupo.ilike.%AMS - ATENDIMENTO%,caso_grupo.ilike.%AMS T&M%'
          ) // Filtrar por grupo do caso
          .in('cod_resolucao', [
            'Alocação',
            'Alocação (Banco=S |SLA=N)',
            'Alocação (Banco=S| SLA=N)',
            'Alocação - T&M',
            'Alocação - T&M Banco de Horas (Banco=S |SLA=N)',
            'Alocação - T&M (Banco=S| SLA=N)',
            'AMS SAP',
            'AMS SAP (Banco=S |SLA=S)',
            'AMS SAP (Banco=S| SLA=S)',
            'Aplicação de Nota / Licença - Contratados',
            'Aplicação de Nota / Licença (Banco=S |SLA=N)',
            'Consultoria',
            'Consultoria (Banco=S |SLA=S)',
            'Consultoria (Banco=S| SLA=S)',
            'Consultoria - Banco de Dados',
            'Consultoria - Banco de Dados (Banco=S |SLA=S)',
            'Consultoria - Banco de Dados (Banco=S| SLA=S)',
            'Consultoria - Nota Publicada',
            'Consultoria - Nota Publicada (Banco=S |SLA=S)',
            'Consultoria - Nota Publicada (Banco=S| SLA=S)',
            'Consultoria - Solução Paliativa',
            'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
            'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
            'Dúvida',
            'Dúvida (Banco=S |SLA=N)',
            'Erro de classificação na abertura',
            'Erro de classificação na abertura (Banco=S |SLA=N)',
            'Erro de classificação na abertura (Banco=S| SLA=N)',
            'Erro de programa especifico (SEM SLA)',
            'Erro de programa especifico (Banco=S |SLA=N)',
            'Erro de programa especifico (Banco=S| SLA=N)',
            'Levantamento de Versão / Orçamento',
            'Levantamento de Versão / Orçamento (Banco=S |SLA=N)',
            'Levantamento de Versão /Orçamento (Banco=S |SLA=N)',
            'Monitoramento DBA',
            'Monitoramento DBA (Banco=S |SLA=N)',
            'Nota Publicada',
            'Nota Publicada (Banco=S |SLA=N)',
            'Nota Publicada (Banco=S| SLA=N)',
            'Parametrização / Cadastro',
            'Parametrização / Cadastro (Banco=S |SLA=N)',
            'Parametrização / Funcionalidade',
            'Parametrização / Funcionalidade (Banco=S |SLA=N)',
            'Parametrização / Funcionalidade (Banco=S| SLA=N)',
            'Validação de Arquivo',
            'Validação de Arquivo (Banco=S |SLA=N)',
            'Validação de Arquivo (Banco=S| SLA=N)',
          ])
          .gte('data_atividade', dataInicio.toISOString())
          .lt('data_atividade', proximoMesInicio.toISOString());

        if (apontamentosHoras) {
          // Todos os apontamentos retornados pela query são contabilizados.
          // A detecção de extemporâneos é feita pelo bancoHorasQuarentenaService.
          const apontamentosFiltrados = apontamentosHoras;

          // Usar tempo_gasto_horas (formato HH:MM:SS ou HH:MM) em vez de tempo_gasto_minutos
          // para consistência com gerarDadosConsumo e bancoHorasIntegracaoService
          const horasApontadas = apontamentosFiltrados.reduce((sum, a) => {
            const tempoStr = a.tempo_gasto_horas;
            if (!tempoStr) return sum;

            const partes = tempoStr.split(':');
            const h = parseInt(partes[0]) || 0;
            const m = parseInt(partes[1]) || 0;
            return sum + h + m / 60;
          }, 0);
          horasMes += horasApontadas;

          console.log(
            `✅ ${MESES_NOMES[mes - 1]}/${ano}: ${apontamentosFiltrados.length} registros, ${horasApontadas.toFixed(2)}h`
          );
        }
      }

      // Buscar de apontamentos_tickets_aranda se necessário
      if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
        // CORREÇÃO: Usar mesma lógica do bancoHorasIntegracaoService.buscarConsumoTickets
        // Filtrar por data_fechamento + status = 'Closed' (em vez de data_solucao + caso_pai)
        const dataFimMes = new Date(ano, mes, 0, 23, 59, 59, 999);
        const nomeParaBuscaTickets = empresaNomeAbreviado || empresaNomeCompleto;

        const { data: ticketsFechados } = await supabase
          .from('apontamentos_tickets_aranda')
          .select('tempo_gasto_dias, tempo_gasto_horas, tempo_gasto_minutos, cod_tipo')
          .ilike('organizacao', nomeParaBuscaTickets) // match exato case-insensitive (sem %) para evitar capturar organizações com nome similar
          .gte('data_fechamento', dataInicio.toISOString())
          .lte('data_fechamento', dataFimMes.toISOString())
          .eq('status', 'Closed')
          .neq('item_configuracao', '000000 - PROJETOS APL')
          .in('cod_resolucao', [
            'Alocação - T&M',
            'Alocação T&M',
            'Alocação - T&M Banco de Horas (Banco=S |SLA=N)',
            'Alocação - T&M (Banco=S| SLA=N)',
            'AMS SAP',
            'AMS SAP (Banco=S |SLA=S)',
            'AMS SAP (Banco=S| SLA=S)',
            'Aplicação de Nota / Licença - Contratados',
            'Aplicação de Nota / Licença (Banco=S |SLA=N)',
            'Consultoria',
            'Consultoria (Banco=S |SLA=S)',
            'Consultoria (Banco=S| SLA=S)',
            'Consultoria - Banco de Dados',
            'Consultoria - Banco de Dados (Banco=S |SLA=S)',
            'Consultoria - Banco de Dados (Banco=S| SLA=S)',
            'Consultoria - Nota Publicada',
            'Consultoria - Nota Publicada (Banco=S |SLA=S)',
            'Consultoria - Nota Publicada (Banco=S| SLA=S)',
            'Consultoria - Solução Paliativa',
            'Consultoria - Solução Paliativa (Banco=S |SLA=S)',
            'Consultoria - Solução Paliativa (Banco=S| SLA=S)',
            'Dúvida',
            'Dúvida (Banco=S |SLA=N)',
            'Erro de classificação na abertura',
            'Erro de classificação na abertura (Banco=S |SLA=N)',
            'Erro de classificação na abertura (Banco=S| SLA=N)',
            'Erro de programa especifico (SEM SLA)',
            'Erro de programa especifico (Banco=S |SLA=N)',
            'Erro de programa especifico (Banco=S| SLA=N)',
            'Levantamento de Versão / Orçamento',
            'Levantamento de Versão / Orçamento (Banco=S |SLA=N)',
            'Levantamento de Versão /Orçamento (Banco=S |SLA=N)',
            'Monitoramento DBA',
            'Monitoramento DBA (Banco=S |SLA=N)',
            'Nota Publicada',
            'Nota Publicada (Banco=S |SLA=N)',
            'Parametrização / Cadastro',
            'Parametrização / Cadastro (Banco=S |SLA=N)',
            'Parametrização / Funcionalidade',
            'Parametrização / Funcionalidade (Banco=S |SLA=N)',
            'Parametrização / Funcionalidade (Banco=S| SLA=N)',
            'Validação de Arquivo',
            'Validação de Arquivo (Banco=S |SLA=N)',
            'Validação de Arquivo (Banco=S| SLA=N)',
          ])
          .or(
            'nome_grupo.ilike.%AMS APL%,nome_grupo.ilike.%AMS - APL%,nome_grupo.ilike.%AMS - ATENDIMENTO%,nome_grupo.ilike.%AMS T&M%'
          );

        if (ticketsFechados) {
          if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
            // Para tipo ticket ou ambos: cada chamado conta como 1 ticket
            horasMes += ticketsFechados.length;
          } else {
            // Para tipo horas: somar horas normalmente
            const horasTickets = ticketsFechados.reduce((sum, t) => {
              const dias = Number(t.tempo_gasto_dias) || 0;
              const horas = Number(t.tempo_gasto_horas) || 0;
              const minutos = Number(t.tempo_gasto_minutos) || 0;

              // Converter tudo para horas: (dias * 24) + horas + (minutos / 60)
              return sum + dias * 24 + horas + minutos / 60;
            }, 0);
            horasMes += horasTickets;
          }
        }
      }

      resultado.push({
        mes: MESES_NOMES[mes - 1],
        horas:
          tipoContrato === 'tickets' || tipoContrato === 'ambos'
            ? String(Math.round(horasMes))
            : this.formatarHoras(horasMes),
        valor_numerico:
          tipoContrato === 'tickets' || tipoContrato === 'ambos'
            ? Math.round(horasMes)
            : Math.round(horasMes * 100) / 100,
      });
    }

    console.log('📈 Histórico de consumo calculado:', {
      empresa: empresaNomeCompleto,
      tipoContrato,
      meses: resultado.length,
      dados: resultado,
    });

    return resultado;
  }

  /**
   * Calcula histórico de requerimentos consumidos dos últimos 6 meses
   * Busca requerimentos da tabela requerimentos com status enviado/faturado/concluído
   * IMPORTANTE: Requerimentos do mês X aparecem no gráfico do mês X
   * Exemplo: Requerimentos de Dezembro/2025 aparecem no ponto de Dezembro/2025
   */
  private async calcularHistoricoRequerimentos(
    empresaId: string,
    mesAtual: number,
    anoAtual: number,
    tipoContrato: 'horas' | 'tickets' | 'ambos' | null = null
  ) {
    const MESES_NOMES = [
      'JAN',
      'FEV',
      'MAR',
      'ABR',
      'MAI',
      'JUN',
      'JUL',
      'AGO',
      'SET',
      'OUT',
      'NOV',
      'DEZ',
    ];

    const resultado = [];

    // Calcular para os últimos 6 meses
    for (let i = 5; i >= 0; i--) {
      let mes = mesAtual - i;
      let ano = anoAtual;

      while (mes <= 0) {
        mes += 12;
        ano -= 1;
      }

      // Buscar requerimentos do MESMO mês (não do mês anterior)
      const mesCobranca = `${String(mes).padStart(2, '0')}/${ano}`;

      console.log(
        `🔍 Buscando histórico requerimentos para ${MESES_NOMES[mes - 1]}/${ano} (mes_cobranca: ${mesCobranca}) - empresaId:`,
        empresaId
      );

      // Buscar diretamente por cliente_id - APENAS BANCO DE HORAS
      const { data: requerimentos } = await supabase
        .from('requerimentos')
        .select('horas_funcional, horas_tecnico, quantidade_tickets')
        .eq('cliente_id', empresaId)
        .eq('mes_cobranca', mesCobranca)
        .eq('tipo_cobranca', 'Banco de Horas')
        .in('status', ['enviado_faturamento', 'faturado', 'concluido']);

      let valorMes = 0;

      if (requerimentos && requerimentos.length > 0) {
        if (tipoContrato === 'tickets' || tipoContrato === 'ambos') {
          // Para tipo ticket ou ambos: contar quantidade de tickets dos requerimentos
          valorMes = requerimentos.reduce((sum, req) => {
            return sum + (Number(req.quantidade_tickets) || 0);
          }, 0);

          console.log(
            `✅ ${MESES_NOMES[mes - 1]}/${ano}: ${requerimentos.length} requerimentos (de ${mesCobranca}), ${valorMes} tickets`
          );
        } else {
          // Para tipo horas: somar horas normalmente
          valorMes = requerimentos.reduce((sum, req) => {
            const horasFuncional = Number(req.horas_funcional) || 0;
            const horasTecnico = Number(req.horas_tecnico) || 0;
            return sum + horasFuncional + horasTecnico;
          }, 0);

          console.log(
            `✅ ${MESES_NOMES[mes - 1]}/${ano}: ${requerimentos.length} requerimentos (de ${mesCobranca}), ${valorMes.toFixed(2)}h`
          );
        }
      } else {
        console.log(
          `⚠️ ${MESES_NOMES[mes - 1]}/${ano}: Nenhum requerimento encontrado (buscou ${mesCobranca})`
        );
      }

      resultado.push({
        mes: MESES_NOMES[mes - 1],
        requerimentos_horas:
          tipoContrato === 'tickets' || tipoContrato === 'ambos'
            ? String(Math.round(valorMes))
            : this.formatarHoras(valorMes),
        requerimentos_valor_numerico:
          tipoContrato === 'tickets' || tipoContrato === 'ambos'
            ? Math.round(valorMes)
            : Math.round(valorMes * 100) / 100,
      });
    }

    console.log('📈 Histórico de requerimentos calculado:', {
      empresaId,
      tipoContrato,
      meses: resultado.length,
      dados: resultado,
    });

    return resultado;
  }

  /**
   * Agrupa por tipo de cobrança
   */
  private agruparPorTipoCobranca(requerimentos: any[]) {
    const tiposMap = new Map<string, number>();

    requerimentos.forEach((r) => {
      const tipo = r.tipo_cobranca || 'Outros';
      tiposMap.set(tipo, (tiposMap.get(tipo) || 0) + 1);
    });

    const total = requerimentos.length;

    return Array.from(tiposMap.entries()).map(([causa, quantidade]) => ({
      causa,
      quantidade,
      percentual: total > 0 ? Math.round((quantidade / total) * 100) : 0,
    }));
  }

  /**
   * Converte horas para decimal
   */
  private converterHorasParaDecimal(horas: any): number {
    if (typeof horas === 'number') {
      return horas;
    }

    if (typeof horas === 'string') {
      // Formato HH:MM
      if (horas.includes(':')) {
        const [h, m] = horas.split(':').map(Number);
        return h + m / 60;
      }
      return parseFloat(horas) || 0;
    }

    return 0;
  }

  /**
   * Formata horas para exibição (HH:MM:SS)
   * IMPORTANTE: Não calcula segundos pois estamos ignorando-os na entrada
   */
  private formatarHoras(horasDecimal: number): string {
    let horas = Math.floor(horasDecimal);
    let minutos = Math.round((horasDecimal - horas) * 60); // Arredondar minutos

    // Normalizar: Math.round pode retornar 60 por imprecisão de ponto flutuante
    if (minutos === 60) {
      minutos = 0;
      horas += 1;
    }

    return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}:00`;
  }

  /**
   * Cache para mapeamento de grupos (válido por 5 minutos)
   */
  private mapeamentoCache: Map<string, string> | null = null;
  private mapeamentoCacheTimestamp: number = 0;
  private readonly CACHE_DURATION = 5 * 60 * 1000; // 5 minutos

  /** Limpa cache interno. Chamado pelo clearAllAppCache no logout. */
  resetInternalCache(): void {
    this.mapeamentoCache = null;
    this.mapeamentoCacheTimestamp = 0;
  }

  /**
   * Busca mapeamento de categorias da tabela de_para_categoria
   * Mapeia tanto nome_grupo quanto cod_resolucao para grupo_book
   *
   * REGRAS DE MAPEAMENTO:
   * 1. nome_grupo (apontamentos_tickets_aranda) → categoria (de_para_categoria) → grupo (retornado)
   * 2. cod_resolucao (apontamentos_tickets_aranda) → categoria (de_para_categoria) → grupo (retornado)
   *
   * Cache de 5 minutos para otimizar performance
   */
  private async buscarMapeamentoGrupos(): Promise<Map<string, string>> {
    const agora = Date.now();

    // Verificar se cache é válido
    if (this.mapeamentoCache && agora - this.mapeamentoCacheTimestamp < this.CACHE_DURATION) {
      console.log('✅ Usando cache de mapeamento de grupos');
      return this.mapeamentoCache;
    }

    console.log('🔍 Buscando mapeamento de grupos da tabela de_para_categoria...');

    try {
      const { data: categorias, error } = await supabase
        .from('de_para_categoria')
        .select('*')
        .eq('status', 'ativa');

      if (error) {
        console.error('❌ Erro ao buscar mapeamento de categorias:', error);
        return new Map();
      }

      const mapeamento = new Map<string, string>();

      (categorias || []).forEach((cat: any) => {
        // Mapear grupo (caso_grupo do apontamento) → grupo_book
        if (cat.grupo && cat.grupo_book) {
          mapeamento.set(cat.grupo, cat.grupo_book);
        }
      });

      // Atualizar cache
      this.mapeamentoCache = mapeamento;
      this.mapeamentoCacheTimestamp = agora;

      console.log('✅ Mapeamento de grupos carregado (grupo → grupo_book):', {
        totalMapeamentos: mapeamento.size,
        exemplos: Array.from(mapeamento.entries())
          .slice(0, 5)
          .map(([grupo, grupo_book]) => ({
            grupo,
            grupo_book,
          })),
      });

      return mapeamento;
    } catch (error) {
      console.error('❌ Erro ao buscar mapeamento:', error);
      return new Map();
    }
  }

  /**
   * Gera snapshot dos dados de consumo segmentado (se empresa tiver baseline_segmentado ativo)
   */
  private async gerarDadosConsumoSegmentado(
    empresaId: string,
    mes: number,
    ano: number
  ): Promise<BookConsumoSegmentadoData[] | undefined> {
    try {
      // Verificar se empresa tem baseline segmentado
      const { data: empresa } = await supabase
        .from('empresas_clientes')
        .select(
          'baseline_segmentado, segmentacao_config, periodo_apuracao, inicio_vigencia, percentual_repasse_mensal, baseline_horas_mensal'
        )
        .eq('id', empresaId)
        .single();

      if (!empresa?.baseline_segmentado || !empresa?.segmentacao_config) {
        return undefined;
      }

      const config = empresa.segmentacao_config as any;
      const empresas: Array<{
        nome: string;
        percentual: number;
        filtro_tipo: string;
        filtro_valor: string;
      }> = config?.empresas || [];
      if (empresas.length === 0) return undefined;

      console.log(
        '📊 [gerarDadosConsumoSegmentado] Iniciando coleta para',
        empresas.length,
        'segmentos'
      );

      const percentualRepasse = empresa.percentual_repasse_mensal || 50;

      // Buscar baseline vigente
      let baselineTotalStr = '00:00';
      const dataRef = `${ano}-${String(mes).padStart(2, '0')}-01`;
      const { data: baselineVigente } = await (supabase as any).rpc('get_baseline_vigente', {
        p_empresa_id: empresaId,
        p_data: dataRef,
      });
      if (baselineVigente?.[0]?.baseline_horas) {
        baselineTotalStr = String(baselineVigente[0].baseline_horas);
      } else {
        const raw = empresa.baseline_horas_mensal;
        if (typeof raw === 'number') {
          const h = Math.floor(raw);
          const m = Math.round((raw - h) * 60);
          baselineTotalStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        } else {
          baselineTotalStr = String(raw || '00:00');
        }
      }

      // Converter baseline para minutos
      const partes = String(baselineTotalStr).split(':');
      const baselineTotalMin = parseInt(partes[0] || '0') * 60 + parseInt(partes[1] || '0');

      // Calcular meses do ciclo
      const periodoApuracao = empresa.periodo_apuracao || 3;
      const inicioVigencia = empresa.inicio_vigencia;
      const mesesCiclo: { mes: number; ano: number }[] = [];

      if (inicioVigencia) {
        const [anoV, mesV] = inicioVigencia.split('-').map(Number);
        const mesesDesde = (ano - anoV) * 12 + (mes - mesV);
        const cicloAtual = Math.floor(mesesDesde / periodoApuracao);
        const mesesAteInicio = cicloAtual * periodoApuracao;
        let mesInicio = mesV + mesesAteInicio;
        let anoInicio = anoV;
        while (mesInicio > 12) {
          mesInicio -= 12;
          anoInicio += 1;
        }
        for (let i = 0; i < periodoApuracao; i++) {
          let mCalc = mesInicio + i;
          let aCalc = anoInicio;
          while (mCalc > 12) {
            mCalc -= 12;
            aCalc += 1;
          }
          mesesCiclo.push({ mes: mCalc, ano: aCalc });
        }
      } else {
        const primeiro = Math.floor((mes - 1) / 3) * 3 + 1;
        for (let i = 0; i < 3; i++) {
          const m = primeiro + i;
          mesesCiclo.push(m <= 12 ? { mes: m, ano } : { mes: m - 12, ano: ano + 1 });
        }
      }

      // Buscar taxa hora excedente
      let taxaHora = 0;
      const { data: taxas } = await supabase
        .from('taxas_clientes')
        .select('id')
        .eq('cliente_id', empresaId)
        .lte('vigencia_inicio', dataRef)
        .order('vigencia_inicio', { ascending: false })
        .limit(1);
      if (taxas?.[0]) {
        const { data: valores } = await supabase
          .from('valores_taxas_funcoes')
          .select('valor_base, valor_adicional')
          .eq('taxa_id', taxas[0].id)
          .eq('tipo_hora', 'remota')
          .eq('funcao', 'Funcional')
          .limit(1);
        if (valores?.[0]) {
          taxaHora =
            valores[0].valor_adicional && valores[0].valor_adicional > 0
              ? valores[0].valor_adicional
              : Math.round(valores[0].valor_base * 1.15 * 100) / 100;
        }
      }

      // Para cada segmento, coletar dados
      const resultado: BookConsumoSegmentadoData[] = [];

      for (const emp of empresas) {
        const baseline = Math.round((baselineTotalMin * emp.percentual) / 100);
        const dadosPorMes: BookConsumoSegmentadoData['dadosPorMes'] = [];

        for (let idx = 0; idx < mesesCiclo.length; idx++) {
          const mA = mesesCiclo[idx];

          // Consumo de chamados (buscar de banco_horas_calculos_segmentados se disponível)
          let consumoChamados = 0;
          const { data: calcParent } = await supabase
            .from('banco_horas_calculos')
            .select('id')
            .eq('empresa_id', empresaId)
            .eq('mes', mA.mes)
            .eq('ano', mA.ano)
            .maybeSingle();

          if (calcParent) {
            // Tentar buscar do cálculo segmentado
            const { data: segCalc } = await (supabase as any)
              .from('banco_horas_calculos_segmentados')
              .select('consumo_horas')
              .eq('calculo_id', calcParent.id)
              .maybeSingle();
            if (segCalc?.consumo_horas) {
              const p = String(segCalc.consumo_horas).split(':');
              consumoChamados = parseInt(p[0] || '0') * 60 + parseInt(p[1] || '0');
            }
          }

          // Reajustes segmentados
          let reajuste = 0;
          const { data: reajustes } = await (supabase as any)
            .from('banco_horas_reajustes')
            .select('valor_reajuste_horas, tipo_reajuste')
            .eq('empresa_id', empresaId)
            .eq('mes', mA.mes)
            .eq('ano', mA.ano)
            .eq('empresa_segmentada', emp.nome)
            .eq('ativo', true);
          if (reajustes) {
            for (const r of reajustes) {
              const p = String(r.valor_reajuste_horas || '00:00').split(':');
              const mins = parseInt(p[0] || '0') * 60 + parseInt(p[1] || '0');
              // ✅ CORREÇÃO: Saída AUMENTA consumo (positivo), Entrada DIMINUI consumo (negativo)
              // Alinhado com: consumo_total = consumo + requerimentos + reajustes_saida - reajustes_entrada
              reajuste += r.tipo_reajuste === 'saida' ? mins : -mins;
            }
          }

          // Requerimentos segmentados
          let requerimentos = 0;
          const mesCobranca = `${String(mA.mes).padStart(2, '0')}/${mA.ano}`;
          const { data: reqs } = await (supabase as any)
            .from('requerimentos')
            .select('horas_funcional, horas_tecnico')
            .eq('cliente_id', empresaId)
            .eq('mes_cobranca', mesCobranca)
            .eq('empresa_segmentacao_nome', emp.nome)
            .in('status', ['enviado_faturamento', 'faturado', 'concluido', 'em_desenvolvimento']);
          if (reqs) {
            for (const req of reqs) {
              if (typeof req.horas_funcional === 'string' && req.horas_funcional.includes(':')) {
                const [h, m] = req.horas_funcional.split(':').map(Number);
                requerimentos += h * 60 + m;
              } else if (req.horas_funcional) {
                requerimentos += Math.round(parseFloat(req.horas_funcional) * 60);
              }
              if (typeof req.horas_tecnico === 'string' && req.horas_tecnico.includes(':')) {
                const [h, m] = req.horas_tecnico.split(':').map(Number);
                requerimentos += h * 60 + m;
              } else if (req.horas_tecnico) {
                requerimentos += Math.round(parseFloat(req.horas_tecnico) * 60);
              }
            }
          }

          // Calcular valores derivados
          const repasseMesAnterior =
            idx > 0 && dadosPorMes[idx - 1]
              ? Math.round(dadosPorMes[idx - 1].saldo * (percentualRepasse / 100))
              : 0;
          const saldoAUtilizar = baseline + repasseMesAnterior;
          const consumoTotal = consumoChamados + requerimentos + reajuste;
          const saldo = saldoAUtilizar - consumoTotal;
          const repasse = Math.round(saldo * (percentualRepasse / 100));

          dadosPorMes.push({
            mes: mA.mes,
            ano: mA.ano,
            baseline,
            repasseMesAnterior,
            saldoAUtilizar,
            consumoChamados,
            requerimentos,
            reajuste,
            consumoTotal,
            saldo,
            repasse,
          });
        }

        const ultimoMes = dadosPorMes[dadosPorMes.length - 1];
        const excedentes = ultimoMes && ultimoMes.saldo < 0 ? Math.abs(ultimoMes.saldo) : 0;
        const valorTotalExcedentes =
          taxaHora > 0 && excedentes > 0 ? (excedentes / 60) * taxaHora : 0;

        resultado.push({
          nome: emp.nome,
          percentual: emp.percentual,
          baseline,
          dadosPorMes,
          excedentes,
          valorTotalExcedentes,
        });
      }

      console.log(
        '✅ [gerarDadosConsumoSegmentado] Snapshot gerado:',
        resultado.length,
        'segmentos'
      );
      return resultado;
    } catch (error) {
      console.error('❌ [gerarDadosConsumoSegmentado] Erro:', error);
      return undefined;
    }
  }
}

export const booksDataCollectorService = new BooksDataCollectorService();

// Registrar limpeza de cache no logout
import { registerCacheCleanup } from '@/services/clearAllAppCache';
registerCacheCleanup(() => booksDataCollectorService.resetInternalCache());
