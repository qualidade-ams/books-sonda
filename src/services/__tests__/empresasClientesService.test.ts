/**
 * Fase 7, C1 (Modelagem_Fase7.md, seção 5): a lista compartilhada de empresas (`useEmpresas`)
 * lê o cadastro novo (`empresas`) e os produtos da view `empresas_produtos_derivados`,
 * devolvendo o formato antigo às telas. Do cadastro antigo só vêm os parâmetros de banco do
 * legado, que não existem em `empresas` (P1). As escritas do cadastro antigo saíram (P9).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

let gravador: SupabaseGravador;
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return gravador;
  },
}));

import { empresasClientesService } from '../empresasClientesService';

const EMPRESA_NOVA = {
  id: 'e1',
  nome_completo: 'Empresa Alfa Ltda',
  nome_abreviado: 'ALFA',
  status: 'ativo',
  descricao_status: null,
  data_status: null,
  email_gestor: 'cs@exemplo.com',
  email_comercial: null,
  email_tm: null,
  tem_ams: true,
  em_projeto: false,
  tipo_book: 'qualidade',
  book_personalizado: false,
  book_anexo: true,
  template_padrao: 'portugues',
  link_sharepoint: null,
  empresa_consolidadora_id: null,
  meta_sla_percentual: 90,
  quantidade_minima_chamados_sla: 5,
  tipo_cobranca: 'banco_horas',
  observacao: null,
  vigencia_inicio: '2026-01-01',
  vigencia_fim: '2026-12-31',
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
  grupos: [{ grupo_id: 'g1', grupos_responsaveis: { id: 'g1', nome: 'Grupo Teste' } }],
};

const PARAMETROS_LEGADO = {
  id: 'e1',
  tipo_contrato: 'horas',
  periodo_apuracao: 3,
  inicio_vigencia: '2026-01-01',
  baseline_horas_mensal: '10:00',
  percentual_repasse_mensal: 50,
};

const consultaDe = (tabela: string) => gravador.consultas.find((c) => c.tabela === tabela);
const semEspacos = (s: string | null) => (s ?? '').replace(/\s+/g, '');

describe('empresasClientesService.listarEmpresas (Fase 7, C1)', () => {
  beforeEach(() => {
    gravador = criarSupabaseGravador({
      empresas: [EMPRESA_NOVA],
      empresas_produtos_derivados: [
        { empresa_id: 'e1', produto: 'COMEX' },
        { empresa_id: 'e1', produto: 'GALLERY' },
      ],
      empresas_clientes: [PARAMETROS_LEGADO],
    });
  });

  it('lê a empresa e os grupos do cadastro novo e os produtos da view derivada', async () => {
    await empresasClientesService.listarEmpresas();

    const empresas = consultaDe('empresas');
    expect(empresas).toBeDefined();
    expect(semEspacos(empresas!.select)).toContain('grupos:empresa_grupos(');
    expect(semEspacos(empresas!.select)).not.toMatch(/empresa_produtos/);
    expect(consultaDe('empresas_produtos_derivados')?.select).toMatch(/empresa_id/);
    expect(consultaDe('empresa_produtos')).toBeUndefined();
  });

  it('do cadastro antigo lê só os parâmetros de banco do legado (P1)', async () => {
    await empresasClientesService.listarEmpresas();

    const legado = semEspacos(consultaDe('empresas_clientes')?.select ?? '');
    expect(legado).toContain('tipo_contrato');
    expect(legado).toContain('periodo_apuracao');
    for (const identidade of ['nome_completo', 'nome_abreviado', 'status', 'tem_ams', '*']) {
      expect(legado.split(',')).not.toContain(identidade);
    }
  });

  it('devolve o formato antigo: nomes antigos, produtos e parâmetros do legado juntos', async () => {
    const [empresa] = await empresasClientesService.listarEmpresas();

    expect(empresa).toMatchObject({
      id: 'e1',
      nome_abreviado: 'ALFA',
      status: 'ativo',
      tem_ams: true,
      vigencia_inicial: '2026-01-01',
      vigencia_final: '2026-12-31',
      anexo: true,
      tipo_contrato: 'horas',
      periodo_apuracao: 3,
      baseline_horas_mensal: '10:00',
      percentual_repasse_mensal: 50,
    });
    expect(empresa.produtos!.map((p) => p.produto)).toEqual(['COMEX', 'GALLERY']);
    expect(empresa.grupos).toEqual(EMPRESA_NOVA.grupos);
  });

  it('empresa sem linha no cadastro antigo vem sem parâmetros de banco e sem produtos', async () => {
    gravador.respostas.empresas_clientes = [];
    gravador.respostas.empresas_produtos_derivados = [];

    const [empresa] = await empresasClientesService.listarEmpresas();

    expect(empresa.nome_abreviado).toBe('ALFA');
    expect(empresa.tipo_contrato).toBeUndefined();
    expect(empresa.produtos).toEqual([]);
  });

  it('aplica status, busca, AMS e em projeto na consulta ao cadastro novo', async () => {
    await empresasClientesService.listarEmpresas({
      status: ['ativo'],
      busca: 'alfa',
      temAms: true,
      emProjeto: false,
    });

    const chamadas = consultaDe('empresas')!.chamadas;
    expect(chamadas).toContainEqual(['in', ['status', ['ativo']]]);
    expect(chamadas).toContainEqual(['eq', ['tem_ams', true]]);
    expect(chamadas).toContainEqual(['or', ['em_projeto.eq.false,em_projeto.is.null']]);
    expect(
      chamadas.some(([m, a]) => m === 'or' && String(a[0]).includes('nome_abreviado.ilike.%alfa%'))
    ).toBe(true);
  });

  it('filtra por produto usando os produtos derivados', async () => {
    expect(await empresasClientesService.listarEmpresas({ produtos: ['FISCAL'] })).toEqual([]);
    expect(await empresasClientesService.listarEmpresas({ produtos: ['GALLERY'] })).toHaveLength(1);
  });

  it('erro do banco vira erro da listagem', async () => {
    gravador.from = () => {
      const cadeia: any = new Proxy(
        {},
        {
          get: (_a, m) =>
            m === 'then'
              ? (ok: any) => Promise.resolve({ data: null, error: { message: 'falhou' } }).then(ok)
              : () => cadeia,
        }
      );
      return cadeia;
    };

    await expect(empresasClientesService.listarEmpresas()).rejects.toThrow();
  });

  it('não tem mais escritas do cadastro antigo (P9)', () => {
    const service = empresasClientesService as any;
    for (const metodo of [
      'criarEmpresa',
      'atualizarEmpresa',
      'deletarEmpresa',
      'alterarStatusLote',
      'importarExcel',
    ]) {
      expect(service[metodo]).toBeUndefined();
    }
  });
});
