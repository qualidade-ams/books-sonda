import { supabase } from '@/integrations/supabase/client';
import type { EmpresaClienteCompleta, EmpresaFiltros } from '@/types/clientBooks';
import { ClientBooksErrorFactory } from '@/errors/clientBooksErrors';

/**
 * Lista compartilhada de empresas (`useEmpresas`), só leitura.
 *
 * Fase 7, C1 (Modelagem_Fase7.md): a empresa vem do cadastro novo (`empresas`) e os produtos
 * da view `empresas_produtos_derivados`; o formato devolvido é o antigo, para as telas não
 * mudarem. Do cadastro antigo vêm só os parâmetros de banco do legado, que não existem em
 * `empresas` e servem ao cálculo antigo até a Fase 8 (P1). As escritas do cadastro antigo
 * saíram (P9): o cadastro é feito na tela de Empresas.
 */

const COLUNAS_EMPRESA = `
  id, nome_completo, nome_abreviado, status, descricao_status, data_status,
  email_gestor, email_comercial, email_tm, tem_ams, em_projeto, tipo_book,
  book_personalizado, book_anexo, template_padrao, link_sharepoint,
  empresa_consolidadora_id, meta_sla_percentual, quantidade_minima_chamados_sla,
  tipo_cobranca, observacao, vigencia_inicio, vigencia_fim, created_at, updated_at,
  grupos:empresa_grupos(
    grupo_id,
    grupos_responsaveis(id, nome, descricao, created_at, updated_at)
  )
`;

/** Parâmetros de banco do legado: só existem no cadastro antigo (P1) */
const COLUNAS_BANCO_LEGADO = [
  'id',
  'tipo_contrato',
  'periodo_apuracao',
  'inicio_vigencia',
  'dia_inicio_apuracao',
  'dia_fim_apuracao',
  'baseline_horas_mensal',
  'baseline_tickets_mensal',
  'baseline_segmentado',
  'segmentacao_config',
  'possui_repasse_especial',
  'tipo_repasse_especial',
  'percentual_repasse_mensal',
  'percentual_repasse_especial',
  'percentual_dentro_periodo',
  'percentual_entre_periodos',
  'duracao_periodo_meses',
  'periodos_ate_zerar',
  'ciclos_para_zerar',
  'ciclo_atual',
].join(', ');

export class EmpresasClientesService {
  async listarEmpresas(filtros?: EmpresaFiltros): Promise<EmpresaClienteCompleta[]> {
    let query = supabase.from('empresas').select(COLUNAS_EMPRESA);

    if (filtros?.status && filtros.status.length > 0) {
      query = query.in('status', filtros.status);
    }

    const termo = filtros?.busca?.trim();
    if (termo) {
      query = query.or(
        `nome_completo.ilike.%${termo}%,nome_abreviado.ilike.%${termo}%,email_gestor.ilike.%${termo}%`
      );
    }

    if (filtros?.temAms !== undefined) {
      query = filtros.temAms
        ? query.eq('tem_ams', true)
        : query.or('tem_ams.eq.false,tem_ams.is.null');
    }

    if (filtros?.emProjeto !== undefined) {
      query = filtros.emProjeto
        ? query.eq('em_projeto', true)
        : query.or('em_projeto.eq.false,em_projeto.is.null');
    }

    const [empresasRes, produtosRes, legadoRes] = await Promise.all([
      query.order('nome_abreviado'),
      // View da C0, ainda fora dos tipos gerados
      supabase.from('empresas_produtos_derivados' as any).select('empresa_id, produto'),
      supabase.from('empresas_clientes').select(COLUNAS_BANCO_LEGADO),
    ]);

    const erro = empresasRes.error || produtosRes.error || legadoRes.error;
    if (erro) {
      throw ClientBooksErrorFactory.databaseError('listar empresas', erro);
    }

    const produtosPorEmpresa = new Map<string, { empresa_id: string; produto: string }[]>();
    for (const p of (produtosRes.data || []) as unknown as {
      empresa_id: string;
      produto: string;
    }[]) {
      const lista = produtosPorEmpresa.get(p.empresa_id) ?? [];
      lista.push({ empresa_id: p.empresa_id, produto: p.produto });
      produtosPorEmpresa.set(p.empresa_id, lista);
    }

    const legadoPorEmpresa = new Map<string, Record<string, unknown>>(
      ((legadoRes.data || []) as unknown as Record<string, unknown>[]).map((l) => [
        l.id as string,
        l,
      ])
    );

    let empresas = ((empresasRes.data || []) as any[]).map((e) => {
      const { vigencia_inicio, vigencia_fim, book_anexo, ...resto } = e;
      return {
        ...legadoPorEmpresa.get(e.id),
        ...resto,
        vigencia_inicial: vigencia_inicio,
        vigencia_final: vigencia_fim,
        anexo: book_anexo,
        produtos: produtosPorEmpresa.get(e.id) ?? [],
      } as unknown as EmpresaClienteCompleta;
    });

    if (filtros?.produtos && filtros.produtos.length > 0) {
      empresas = empresas.filter((empresa) =>
        empresa.produtos!.some((p) => filtros.produtos!.includes(p.produto as any))
      );
    }

    return empresas;
  }
}

export const empresasClientesService = new EmpresasClientesService();
