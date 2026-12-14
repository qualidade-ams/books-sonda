/**
 * Serviço para leitura de inconsistências de chamados persistidas
 *
 * Este serviço lê dados da tabela `inconsistencias_chamados` que é populada
 * automaticamente após cada sincronização com o SQL Server.
 *
 * A detecção de inconsistências é feita pelo `inconsistenciasDeteccaoService.ts`
 * que roda após a sincronização.
 */

import { supabase } from '@/integrations/supabase/client';
import type {
  InconsistenciaChamado,
  InconsistenciasChamadosFiltros,
  InconsistenciasChamadosEstatisticas,
  EnviosPorInconsistencia,
  EnviarNotificacaoRequest,
  TarefasAntesDaTroca,
} from '@/types/inconsistenciasChamados';

/** Minutos em HH:MM, sem truncar acima de 99 horas */
function formatarMinutosHHMM(minutos: number): string {
  const horas = Math.floor(minutos / 60);
  return `${String(horas).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

/** Totais dos cards (geral, por tipo e por origem) de uma lista de inconsistências */
export function contarEstatisticas(
  inconsistencias: InconsistenciaChamado[]
): InconsistenciasChamadosEstatisticas {
  const estatisticas: InconsistenciasChamadosEstatisticas = {
    total: inconsistencias.length,
    por_tipo: {
      mes_diferente: 0,
      tempo_excessivo: 0,
      ic_999999: 0,
      sem_atualizacao: 0,
      troca_codigo_resolucao: 0,
      validacao_solucao: 0,
      ic_inativo: 0,
    },
    por_origem: {
      apontamentos: 0,
      tickets: 0,
    },
  };

  for (const inc of inconsistencias) {
    estatisticas.por_tipo[inc.tipo_inconsistencia]++;
    estatisticas.por_origem[inc.origem]++;
  }

  return estatisticas;
}

export class InconsistenciasChamadosService {
  /**
   * Tamanho do lote para paginação (Supabase retorna no máximo 1000 por request)
   */
  private readonly PAGE_SIZE = 1000;

  /**
   * Busca TODOS os registros de uma query paginando automaticamente.
   * O Supabase retorna no máximo 1000 registros por request.
   */
  private async buscarTodosPaginado(queryBuilder: () => any): Promise<any[]> {
    const todosRegistros: any[] = [];
    let offset = 0;
    let continuar = true;

    while (continuar) {
      const { data, error } = await queryBuilder().range(offset, offset + this.PAGE_SIZE - 1);

      if (error) {
        console.error(`❌ Erro na paginação (offset ${offset}):`, error);
        throw error;
      }

      if (!data || data.length === 0) {
        continuar = false;
      } else {
        todosRegistros.push(...data);
        if (data.length < this.PAGE_SIZE) {
          continuar = false;
        } else {
          offset += this.PAGE_SIZE;
        }
      }
    }

    return todosRegistros;
  }

  /**
   * Enriquece inconsistências com o status atual do ticket (busca direto na tabela de tickets).
   * Substitui o campo status_chamado pelo status mais recente da tabela apontamentos_tickets_aranda
   * e preenche data_ultima_nota_publica com a do chamado.
   */
  private async enriquecerComStatusTicket(
    inconsistencias: InconsistenciaChamado[]
  ): Promise<InconsistenciaChamado[]> {
    if (inconsistencias.length === 0) return inconsistencias;

    try {
      // Extrair números de chamado únicos (sem prefixo RF/IM/PM)
      const nrosUnicos = new Set<string>();
      for (const inc of inconsistencias) {
        const nroLimpo = (inc.nro_chamado || '').replace(/^(RF|IM|PM)\s*/, '').trim();
        if (nroLimpo && nroLimpo !== 'N/A') {
          nrosUnicos.add(nroLimpo);
        }
      }

      if (nrosUnicos.size === 0) return inconsistencias;

      // Buscar status dos tickets em lotes
      const nrosArray = Array.from(nrosUnicos);
      const statusMap = new Map<string, string>();
      const notaPublicaMap = new Map<string, string | null>();
      const batchSize = 200;

      for (let i = 0; i < nrosArray.length; i += batchSize) {
        const batch = nrosArray.slice(i, i + batchSize);
        const { data, error } = await supabase
          .from('apontamentos_tickets_aranda' as any)
          .select('nro_solicitacao, status, data_ultima_nota_publica')
          .in('nro_solicitacao', batch);

        if (error || !data) continue;

        for (const ticket of data as any[]) {
          if (!ticket.nro_solicitacao) continue;
          if (ticket.status) {
            statusMap.set(ticket.nro_solicitacao, ticket.status);
          }
          notaPublicaMap.set(ticket.nro_solicitacao, ticket.data_ultima_nota_publica || null);
        }
      }

      // Aplicar status e nota pública aos registros
      for (const inc of inconsistencias) {
        const nroLimpo = (inc.nro_chamado || '').replace(/^(RF|IM|PM)\s*/, '').trim();
        const status = statusMap.get(nroLimpo);
        if (status) {
          inc.status_chamado = status;
        }
        inc.data_ultima_nota_publica = notaPublicaMap.get(nroLimpo) ?? null;
      }

      return inconsistencias;
    } catch (error) {
      console.error('❌ Erro ao enriquecer com status do ticket:', error);
      return inconsistencias;
    }
  }

  /** Verificação em andamento, compartilhada pelas buscas simultâneas da tela */
  private resolucaoSemAtualizacaoEmAndamento: Promise<number> | null = null;

  /**
   * Resolve as inconsistências "sem_atualizacao" ativas cujo chamado recebeu nota
   * pública (data_ultima_nota_publica de apontamentos_tickets_aranda) há menos de 16 dias,
   * ou cujo chamado está com status Resolved, movendo-as para o Histórico sem esperar a
   * próxima detecção do sync-api.
   * Comentário não conta como atualização; só a nota pública.
   * Mesmo corte de detectar_inconsistencias(): 16 dias ou mais continua ativa, e Resolved
   * não entra no tipo (migration 20261104000002).
   * Não marca arquivado_manualmente: se o chamado parar de novo ou for reaberto, a detecção o reativa.
   * Retorna quantas foram resolvidas; em erro, retorna 0 para não impedir a tela de carregar.
   */
  resolverSemAtualizacaoComComentarioRecente(): Promise<number> {
    if (!this.resolucaoSemAtualizacaoEmAndamento) {
      this.resolucaoSemAtualizacaoEmAndamento = this.executarResolucaoSemAtualizacao().finally(
        () => {
          this.resolucaoSemAtualizacaoEmAndamento = null;
        }
      );
    }
    return this.resolucaoSemAtualizacaoEmAndamento;
  }

  private async executarResolucaoSemAtualizacao(): Promise<number> {
    try {
      const ativas = await this.buscarTodosPaginado(() =>
        supabase
          .from('inconsistencias_chamados' as any)
          .select('id, nro_chamado')
          .eq('status', 'ativa')
          .eq('tipo_inconsistencia', 'sem_atualizacao')
      );
      if (ativas.length === 0) return 0;

      const nroLimpo = (nro: string) => (nro || '').replace(/^(RF|IM|PM)\s*/, '').trim();
      const nros = Array.from(
        new Set(ativas.map((inc) => nroLimpo(inc.nro_chamado)).filter(Boolean))
      );

      // Última nota pública do chamado (em ms) e chamados com status Resolved
      const ultimaNotaPublica = new Map<string, number>();
      const chamadosResolved = new Set<string>();
      const batchSize = 200;
      for (let i = 0; i < nros.length; i += batchSize) {
        const batch = nros.slice(i, i + batchSize);
        const { data, error } = await supabase
          .from('apontamentos_tickets_aranda' as any)
          .select('nro_solicitacao, status, data_ultima_nota_publica')
          .in('nro_solicitacao', batch);
        if (error) throw error;
        for (const ticket of (data as any[]) || []) {
          if (!ticket.nro_solicitacao) continue;
          if (ticket.data_ultima_nota_publica) {
            ultimaNotaPublica.set(
              ticket.nro_solicitacao,
              new Date(ticket.data_ultima_nota_publica).getTime()
            );
          }
          if ((ticket.status || '').trim().toLowerCase() === 'resolved') {
            chamadosResolved.add(ticket.nro_solicitacao);
          }
        }
      }

      const limite = Date.now() - 16 * 24 * 60 * 60 * 1000;
      const ids = ativas
        .filter((inc) => {
          const nro = nroLimpo(inc.nro_chamado);
          if (chamadosResolved.has(nro)) return true;
          const notaPublica = ultimaNotaPublica.get(nro);
          return notaPublica !== undefined && notaPublica > limite;
        })
        .map((inc) => inc.id);
      if (ids.length === 0) return 0;

      const dataResolucao = new Date().toISOString();
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase
          .from('inconsistencias_chamados' as any)
          .update({ status: 'resolvida', data_resolucao: dataResolucao })
          .in('id', ids.slice(i, i + 100))
          .eq('status', 'ativa');
        if (error) throw error;
      }

      return ids.length;
    } catch (error) {
      console.error(
        '❌ Erro ao resolver inconsistências sem atualização:',
        error instanceof Error ? error.message : (error as any)?.message
      );
      return 0;
    }
  }

  /**
   * Busca inconsistências ativas (pendentes de correção)
   * Usa paginação para buscar TODOS os registros (Supabase limita a 1000 por request)
   */
  async buscarInconsistencias(
    filtros?: InconsistenciasChamadosFiltros
  ): Promise<InconsistenciaChamado[]> {
    try {
      console.log('🔍 Buscando inconsistências ativas:', filtros);

      // Chamados com nota pública recente saem da lista antes da consulta
      await this.resolverSemAtualizacaoComComentarioRecente();

      const buildQuery = () => {
        let query = supabase
          .from('inconsistencias_chamados' as any)
          .select('*')
          .eq('status', 'ativa')
          .order('data_abertura', { ascending: false });

        // Filtro por período:
        // Para "mes_diferente", o registro deve aparecer no ano da data_sistema (data de lançamento).
        // Para outros tipos, usa data_atividade.
        // Como o PostgREST não suporta lógica condicional por tipo, usamos um range amplo
        // que cobre ambas as datas e filtramos no client-side para evitar duplicatas.
        // Busca registros onde data_atividade OU data_sistema esteja no range.
        if (filtros?.data_inicio && filtros?.data_fim) {
          query = query.or(
            `and(data_atividade.gte.${filtros.data_inicio},data_atividade.lte.${filtros.data_fim}),and(data_sistema.gte.${filtros.data_inicio},data_sistema.lte.${filtros.data_fim})`
          );
        } else if (filtros?.data_inicio) {
          query = query.or(
            `data_atividade.gte.${filtros.data_inicio},data_sistema.gte.${filtros.data_inicio}`
          );
        } else if (filtros?.data_fim) {
          query = query.or(
            `data_atividade.lte.${filtros.data_fim},data_sistema.lte.${filtros.data_fim}`
          );
        }

        // Tipos exibidos pela tela (a troca de código de resolução tem tela própria)
        if (filtros?.tipos?.length) {
          query = query.in('tipo_inconsistencia', filtros.tipos);
        }

        // Filtro por tipo de inconsistência
        if (filtros?.tipo_inconsistencia && filtros.tipo_inconsistencia !== 'all') {
          query = query.eq('tipo_inconsistencia', filtros.tipo_inconsistencia);
        }

        // Filtro por origem
        if (filtros?.origem && filtros.origem !== 'all') {
          query = query.eq('origem', filtros.origem);
        }

        // Filtro por analista
        if (filtros?.analista) {
          query = query.eq('analista', filtros.analista);
        }

        // Filtro por busca (número do chamado)
        if (filtros?.busca) {
          const buscaLimpa = filtros.busca.replace(/^(RF|IM|PM)\s*/i, '').trim();
          if (buscaLimpa) {
            query = query.ilike('nro_chamado', `%${buscaLimpa}%`);
          }
        }

        // Filtro por status do chamado - NÃO aplicar no banco pois o campo é
        // sobrescrito por enriquecerComStatusTicket() após a query.
        // O filtro é aplicado client-side no componente (inconsistenciasFiltradas).

        return query;
      };

      const data = await this.buscarTodosPaginado(buildQuery);

      console.log('✅ Inconsistências ativas encontradas:', data.length);
      let inconsistencias = data as any[] as InconsistenciaChamado[];

      // Filtro client-side para evitar duplicatas entre anos:
      // Para "mes_diferente", o registro pertence ao período da data MAIS RECENTE
      // entre data_atividade e data_sistema (GREATEST). Isso garante que:
      // - Atividade em 12/2025, lançada em 01/2026 → aparece em 2026
      // - Atividade em 01/2025, lançada em 12/2024 → aparece em 2025
      // Para outros tipos, pertence ao período da data_atividade.
      if (filtros?.data_inicio && filtros?.data_fim) {
        const inicio = new Date(filtros.data_inicio);
        const fim = new Date(filtros.data_fim);
        fim.setHours(23, 59, 59, 999);

        inconsistencias = inconsistencias.filter((inc) => {
          // Para "mes_diferente": usar a data MAIS RECENTE como referência do período
          if (
            inc.tipo_inconsistencia === 'mes_diferente' &&
            inc.data_sistema &&
            inc.data_atividade
          ) {
            const dataSistema = new Date(inc.data_sistema);
            const dataAtividade = new Date(inc.data_atividade);
            const dataReferencia = dataSistema > dataAtividade ? dataSistema : dataAtividade;
            return dataReferencia >= inicio && dataReferencia <= fim;
          }
          // Para outros tipos: usar data_atividade como referência
          if (inc.data_atividade) {
            const dataAtividade = new Date(inc.data_atividade);
            return dataAtividade >= inicio && dataAtividade <= fim;
          }
          return true;
        });
      }

      // Enriquecer com status atual do ticket (sempre busca da tabela de tickets)
      return await this.enriquecerComStatusTicket(inconsistencias);
    } catch (error) {
      console.error('❌ Erro ao buscar inconsistências:', error);
      throw error;
    }
  }

  /**
   * Busca inconsistências resolvidas (corrigidas pelo analista)
   * Usa paginação para buscar TODOS os registros
   */
  async buscarResolvidas(
    filtros?: InconsistenciasChamadosFiltros
  ): Promise<InconsistenciaChamado[]> {
    try {
      console.log('📜 Buscando inconsistências resolvidas:', filtros);

      // Garante que as resolvidas agora pela verificação já apareçam no Histórico
      await this.resolverSemAtualizacaoComComentarioRecente();

      const buildQuery = () => {
        let query = supabase
          .from('inconsistencias_chamados' as any)
          .select('*')
          .eq('status', 'resolvida')
          .order('data_resolucao', { ascending: false });

        // Filtro por período: incluir registros onde data_atividade OU data_sistema
        // esteja no range. Essencial para "mes_diferente" onde as datas podem cruzar meses/anos.
        if (filtros?.data_inicio && filtros?.data_fim) {
          query = query.or(
            `and(data_atividade.gte.${filtros.data_inicio},data_atividade.lte.${filtros.data_fim}),and(data_sistema.gte.${filtros.data_inicio},data_sistema.lte.${filtros.data_fim})`
          );
        } else if (filtros?.data_inicio) {
          query = query.or(
            `data_atividade.gte.${filtros.data_inicio},data_sistema.gte.${filtros.data_inicio}`
          );
        } else if (filtros?.data_fim) {
          query = query.or(
            `data_atividade.lte.${filtros.data_fim},data_sistema.lte.${filtros.data_fim}`
          );
        }

        // Tipos exibidos pela tela (a troca de código de resolução tem tela própria)
        if (filtros?.tipos?.length) {
          query = query.in('tipo_inconsistencia', filtros.tipos);
        }

        // Filtro por tipo de inconsistência
        if (filtros?.tipo_inconsistencia && filtros.tipo_inconsistencia !== 'all') {
          query = query.eq('tipo_inconsistencia', filtros.tipo_inconsistencia);
        }

        // Filtro por origem
        if (filtros?.origem && filtros.origem !== 'all') {
          query = query.eq('origem', filtros.origem);
        }

        // Filtro por analista
        if (filtros?.analista) {
          query = query.eq('analista', filtros.analista);
        }

        // Filtro por busca
        if (filtros?.busca) {
          const buscaLimpa = filtros.busca.replace(/^(RF|IM|PM)\s*/i, '').trim();
          if (buscaLimpa) {
            query = query.ilike('nro_chamado', `%${buscaLimpa}%`);
          }
        }

        // Filtro por status do chamado - NÃO aplicar no banco pois o campo é
        // sobrescrito por enriquecerComStatusTicket() após a query.
        // O filtro é aplicado client-side no componente.

        return query;
      };

      const data = await this.buscarTodosPaginado(buildQuery);

      console.log('✅ Inconsistências resolvidas encontradas:', data.length);
      let resolvidas = data as any[] as InconsistenciaChamado[];

      // Filtro client-side para evitar duplicatas entre anos:
      // Para "mes_diferente", usa a data MAIS RECENTE (GREATEST) entre data_atividade e data_sistema.
      // Para outros tipos, pertence ao período da data_atividade.
      if (filtros?.data_inicio && filtros?.data_fim) {
        const inicio = new Date(filtros.data_inicio);
        const fim = new Date(filtros.data_fim);
        fim.setHours(23, 59, 59, 999);

        resolvidas = resolvidas.filter((inc) => {
          if (
            inc.tipo_inconsistencia === 'mes_diferente' &&
            inc.data_sistema &&
            inc.data_atividade
          ) {
            const dataSistema = new Date(inc.data_sistema);
            const dataAtividade = new Date(inc.data_atividade);
            const dataReferencia = dataSistema > dataAtividade ? dataSistema : dataAtividade;
            return dataReferencia >= inicio && dataReferencia <= fim;
          }
          if (inc.data_atividade) {
            const dataAtividade = new Date(inc.data_atividade);
            return dataAtividade >= inicio && dataAtividade <= fim;
          }
          return true;
        });
      }

      // Enriquecer com status atual do ticket
      return await this.enriquecerComStatusTicket(resolvidas);
    } catch (error) {
      console.error('❌ Erro ao buscar resolvidas:', error);
      throw error;
    }
  }

  /**
   * Busca estatísticas de inconsistências ativas
   */
  async buscarEstatisticas(
    filtros?: InconsistenciasChamadosFiltros
  ): Promise<InconsistenciasChamadosEstatisticas> {
    try {
      // Buscar todas as ativas com os filtros aplicados
      return contarEstatisticas(await this.buscarInconsistencias(filtros));
    } catch (error) {
      console.error('❌ Erro ao buscar estatísticas:', error);
      throw error;
    }
  }

  /**
   * Busca os emails enviados para cada inconsistência (tabela historico_inconsistencias_chamados),
   * agrupados por id da inconsistência e ordenados do mais recente para o mais antigo.
   */
  async buscarEnviosPorInconsistencia(ids: string[]): Promise<EnviosPorInconsistencia> {
    const envios: EnviosPorInconsistencia = {};
    if (ids.length === 0) return envios;

    const batchSize = 200;
    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      const { data, error } = await supabase
        .from('historico_inconsistencias_chamados' as any)
        .select('inconsistencia_id, email_analista, email_cc, data_envio')
        .in('inconsistencia_id', batch);

      if (error) {
        console.error('❌ Erro ao buscar emails enviados:', error.message);
        throw error;
      }

      for (const row of (data as any[]) || []) {
        if (!envios[row.inconsistencia_id]) envios[row.inconsistencia_id] = [];
        envios[row.inconsistencia_id].push({
          email_para: row.email_analista ?? null,
          email_cc: row.email_cc ?? null,
          data_envio: row.data_envio,
        });
      }
    }

    for (const lista of Object.values(envios)) {
      lista.sort((a, b) => new Date(b.data_envio).getTime() - new Date(a.data_envio).getTime());
    }

    return envios;
  }

  /**
   * Tarefas do chamado lançadas (data_sistema) antes da troca de código de resolução,
   * usadas na soma da coluna Tempo. Mesmo critério do TIPO 5 de detectar_inconsistencias().
   * Na troca, data_atividade guarda a data/hora da troca e nro_chamado vem com prefixo ("RF 123").
   */
  async buscarTarefasAntesDaTroca(
    inconsistencia: InconsistenciaChamado
  ): Promise<TarefasAntesDaTroca> {
    if (!inconsistencia.data_atividade) {
      return { tarefas: [], total_minutos: 0, total_horas: formatarMinutosHHMM(0) };
    }

    const nroSolicitacao = inconsistencia.nro_chamado.replace(/^(RF|IM|PM) /, '');

    const { data, error } = await supabase
      .from('apontamentos_aranda')
      .select('nro_tarefa, data_sistema, analista_tarefa, tempo_gasto_minutos')
      .eq('nro_chamado', nroSolicitacao)
      .lt('data_sistema', inconsistencia.data_atividade)
      .order('data_sistema', { ascending: true });

    if (error) {
      console.error('❌ Erro ao buscar tarefas da troca de código de resolução:', error.message);
      throw error;
    }

    const tarefas = ((data as any[]) || []).map((row) => {
      const minutos = Math.round(Number(row.tempo_gasto_minutos) || 0);
      return {
        nro_tarefa: row.nro_tarefa ?? null,
        data_sistema: row.data_sistema,
        analista: row.analista_tarefa ?? null,
        tempo_gasto_minutos: minutos,
        tempo_gasto_horas: formatarMinutosHHMM(minutos),
      };
    });
    const totalMinutos = tarefas.reduce((soma, t) => soma + t.tempo_gasto_minutos, 0);

    return { tarefas, total_minutos: totalMinutos, total_horas: formatarMinutosHHMM(totalMinutos) };
  }

  /**
   * Arquiva uma inconsistência manualmente (muda status de 'ativa' para 'resolvida')
   * Move o chamado da aba "Inconsistências Detectadas" para "Histórico de Inconsistências"
   * Marca arquivado_manualmente = true para que a detecção automática não reative o registro.
   */
  async arquivarInconsistencia(id: string): Promise<void> {
    try {
      console.log('📦 Arquivando inconsistência:', id);

      const { error } = await supabase
        .from('inconsistencias_chamados' as any)
        .update({
          status: 'resolvida',
          data_resolucao: new Date().toISOString(),
          arquivado_manualmente: true,
        })
        .eq('id', id);

      if (error) {
        console.error('❌ Erro ao arquivar inconsistência:', error);
        throw error;
      }

      console.log('✅ Inconsistência arquivada manualmente com sucesso:', id);
    } catch (error) {
      console.error('❌ Erro ao arquivar inconsistência:', error);
      throw error;
    }
  }

  /**
   * Arquiva múltiplas inconsistências de uma vez (ação manual do usuário)
   * Marca arquivado_manualmente = true para que a detecção automática não reative os registros.
   */
  async arquivarMultiplas(ids: string[]): Promise<void> {
    try {
      console.log('📦 Arquivando múltiplas inconsistências:', ids.length);

      const { error } = await supabase
        .from('inconsistencias_chamados' as any)
        .update({
          status: 'resolvida',
          data_resolucao: new Date().toISOString(),
          arquivado_manualmente: true,
        })
        .in('id', ids);

      if (error) {
        console.error('❌ Erro ao arquivar múltiplas inconsistências:', error);
        throw error;
      }

      console.log('✅', ids.length, 'inconsistências arquivadas manualmente com sucesso');
    } catch (error) {
      console.error('❌ Erro ao arquivar múltiplas inconsistências:', error);
      throw error;
    }
  }

  /**
   * Descarta inconsistências ativas (falso positivo, sem ação a registrar).
   * Diferente de arquivar, não vai para o Histórico: status 'descartada' some das duas abas.
   * A linha não é apagada de propósito: com arquivado_manualmente = true a detecção do
   * sync-api ignora a chave_unica; apagada, a mesma inconsistência voltaria na próxima sync.
   */
  async descartarInconsistencias(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    const { error } = await supabase
      .from('inconsistencias_chamados' as any)
      .update({
        status: 'descartada',
        data_resolucao: new Date().toISOString(),
        arquivado_manualmente: true,
      })
      .in('id', ids)
      .eq('status', 'ativa');

    if (error) {
      console.error('❌ Erro ao descartar inconsistências:', error.message);
      throw error;
    }
  }

  /**
   * Envia notificação por email e registra no histórico
   */
  async enviarNotificacao(request: EnviarNotificacaoRequest): Promise<void> {
    try {
      console.log('📧 Enviando notificações:', {
        quantidade: request.inconsistencias.length,
        ano: request.ano_referencia,
      });

      // Obter usuário atual
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        throw new Error('Usuário não autenticado');
      }

      // Buscar nome do usuário
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', user.id)
        .single();

      const enviadoPorNome = profile?.full_name || user.email || 'Sistema';

      // mes_referencia é NOT NULL na tabela; sem ele o registro era recusado
      const mesReferencia = request.mes_referencia ?? new Date().getMonth() + 1;

      // Salvar todas as inconsistências do envio no histórico de emails
      const registros = request.inconsistencias.map((inc) => ({
        inconsistencia_id: inc.id,
        origem: inc.origem,
        nro_chamado: inc.nro_chamado,
        tipo_inconsistencia: inc.tipo_inconsistencia,
        data_atividade: inc.data_atividade,
        data_sistema: inc.data_sistema,
        tempo_gasto_horas: inc.tempo_gasto_horas,
        tempo_gasto_minutos: inc.tempo_gasto_minutos,
        empresa: inc.empresa,
        analista: inc.analista,
        tipo_chamado: inc.tipo_chamado,
        descricao_inconsistencia: inc.descricao_inconsistencia,
        email_analista: request.email_analista ?? null,
        email_cc: request.email_cc ?? null,
        enviado_por: user.id,
        enviado_por_nome: enviadoPorNome,
        mes_referencia: mesReferencia,
        ano_referencia: request.ano_referencia,
      }));

      const { error: insertError } = await supabase
        .from('historico_inconsistencias_chamados' as any)
        .insert(registros);

      if (insertError) {
        console.error('❌ Erro ao salvar no histórico:', insertError.message);
        throw insertError;
      }

      console.log(`✅ ${request.inconsistencias.length} notificações registradas no histórico`);
    } catch (error) {
      console.error('❌ Erro ao enviar notificações:', error);
      throw error;
    }
  }
}

// Exportar instância singleton
export const inconsistenciasChamadosService = new InconsistenciasChamadosService();
