/**
 * Fase 7, C5 (Modelagem_Fase7.md, seção 5): Dashboard (aba Empresas), vigência, pré-carga,
 * Auditoria e Inconsistências leem a identidade da empresa (nome, status, AMS, tipo de book,
 * cobrança, vigência, e-mail do CS) do cadastro novo (`empresas`) e os produtos da view
 * `empresas_produtos_derivados`. O status `suspenso` sai dos contadores do Dashboard (P5).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

const estado = vi.hoisted(() => ({ gravador: null as any }));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return estado.gravador;
  },
}));

import { useEstatisticasEmpresas } from '@/hooks/useEstatisticasEmpresas';
import { vigenciaService } from '../vigenciaService';
import { performanceOptimizationService } from '../performanceOptimizationService';
import { auditService } from '../auditService';
import { inconsistenciasDeteccaoService } from '../inconsistenciasDeteccaoService';

let gravador: SupabaseGravador;

const semEspacos = (s: string | null) => (s ?? '').replace(/\s+/g, '');

/** Nenhuma leitura do cadastro antigo nem de empresa_produtos nestes módulos */
function confereFontes() {
  for (const c of gravador.consultas) {
    expect(c.tabela).not.toBe('empresas_clientes');
    expect(c.tabela).not.toBe('empresa_produtos');
    // Embutido do cadastro antigo; o alias `empresas_clientes:empresas(` vale
    expect(semEspacos(c.select)).not.toMatch(/(^|[^\w:])empresas_clientes(![\w]+)*\(/);
    expect(semEspacos(c.select)).not.toMatch(/(^|[^\w])empresa_produtos\(/);
  }
}

const consultasDe = (tabela: string) => gravador.consultas.filter((c) => c.tabela === tabela);

function comQueryClient() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: cliente }, children);
}

describe('Fase 7, C5: Dashboard, vigência, pré-carga, Auditoria e Inconsistências leem empresas', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gravador = criarSupabaseGravador({});
    estado.gravador = gravador;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('contadores do Dashboard: identidade de empresas, produtos da view derivada, sem suspenso', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 18, 10, 0, 0));
    gravador.respostas.empresas = [
      {
        id: 'e1',
        status: 'ativo',
        tem_ams: true,
        em_projeto: false,
        tipo_book: 'qualidade',
        tipo_cobranca: 'banco_horas',
        vigencia_inicial: '2026-03-01',
        vigencia_final: null,
        clientes: [{ id: 'c1' }, { id: 'c2' }],
      },
      {
        id: 'e2',
        status: 'ativo',
        tem_ams: false,
        em_projeto: true,
        tipo_book: null,
        tipo_cobranca: 'ticket',
        vigencia_inicial: '2025-01-01',
        vigencia_final: null,
        clientes: [],
      },
      {
        id: 'e3',
        status: 'inativo',
        tem_ams: true,
        em_projeto: false,
        tipo_book: 'outros',
        tipo_cobranca: 'banco_horas',
        vigencia_inicial: '2024-01-01',
        vigencia_final: '2026-06-30',
        clientes: [{ id: 'c3' }],
      },
    ];
    gravador.respostas.empresas_produtos_derivados = [
      { empresa_id: 'e1', produto: 'COMEX' },
      { empresa_id: 'e1', produto: 'FISCAL' },
      { empresa_id: 'e2', produto: 'GALLERY' },
      { empresa_id: 'e3', produto: 'COMEX' },
    ];
    gravador.respostas.clientes = [{ id: 'c1' }, { id: 'c2' }];

    const { result } = renderHook(() => useEstatisticasEmpresas(), { wrapper: comQueryClient() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toMatchObject({
      totalEmpresas: 3,
      totalClientes: 3,
      clientesAtivos: 2,
      empresasAtivas: 2,
      empresasInativas: 1,
      empresasEmProjeto: 1,
      empresasComAms: 1,
      empresasSemAms: 1,
      empresasComComex: 1,
      empresasComFiscal: 2,
      empresasComGallery: 1,
      empresasComFiscalEComex: 1,
      empresasSomenteGallery: 1,
      empresasSomenteFiscal: 0,
      empresasComBookQualidade: 1,
      empresasSemBook: 1,
      empresasBancoHoras: 1,
      empresasTicket: 1,
      empresasEntraramAno: 1,
      empresasSairamAno: 1,
    });
    expect(result.current.data).not.toHaveProperty('empresasSuspensas');

    const [empresas] = consultasDe('empresas');
    expect(semEspacos(empresas.select)).toContain('vigencia_inicial:vigencia_inicio');
    expect(semEspacos(empresas.select)).toContain('vigencia_final:vigencia_fim');
    expect(consultasDe('empresas_produtos_derivados')).toHaveLength(1);
    confereFontes();
  });

  it('vigência: lista e estatísticas leem vigencia_fim de empresas, devolvendo vigencia_final', async () => {
    gravador.respostas.empresas = [
      { id: 'e1', nome_completo: 'ALFA LTDA', vigencia_final: '2020-01-31', status: 'ativo' },
    ];

    const lista = await vigenciaService.consultarStatusVigencias();
    await vigenciaService.obterEstatisticasVigencia();

    expect(lista[0]).toMatchObject({ vigencia_final: '2020-01-31', status_vigencia: 'VENCIDA' });
    const [statusVig, estatisticas] = consultasDe('empresas');
    expect(semEspacos(statusVig.select)).toContain('vigencia_final:vigencia_fim');
    expect(statusVig.chamadas).toContainEqual(['not', ['vigencia_fim', 'is', null]]);
    expect(statusVig.chamadas).toContainEqual(['order', ['vigencia_fim', { ascending: true }]]);
    expect(semEspacos(estatisticas.select)).toContain('vigencia_final:vigencia_fim');
    confereFontes();
  });

  it('pré-carga: empresas ativas e controle do mês embutem o cadastro novo', async () => {
    await performanceOptimizationService.preloadCriticalData();

    expect(consultasDe('empresas')).toHaveLength(1);
    const controle = consultasDe('controle_mensal')[0];
    expect(semEspacos(controle.select)).toContain('empresas_clientes:empresas(');
    confereFontes();
  });

  it('Auditoria: nome da empresa e do cliente vêm de empresas', async () => {
    gravador.respostas.empresas = [{ nome_completo: 'ALFA LTDA', nome_abreviado: 'ALFA' }];

    const empresa = await (auditService as any).getEmpresaNameById('e1');
    const cliente = await (auditService as any).getClienteNameById('e1');

    expect(empresa).toBe('ALFA LTDA');
    expect(cliente).toBe('ALFA');
    expect(consultasDe('empresas')).toHaveLength(2);
    confereFontes();
  });

  it('Inconsistências: de-para do nome abreviado vem de empresas', async () => {
    gravador.respostas.empresas = [{ nome_completo: 'Alfa Ltda', nome_abreviado: 'ALFA' }];
    (inconsistenciasDeteccaoService as any).cacheEmpresas = null;

    const mapa = await (inconsistenciasDeteccaoService as any).buscarMapaEmpresas();

    expect(mapa.get('ALFA LTDA')).toBe('ALFA');
    expect(consultasDe('empresas')).toHaveLength(1);
    confereFontes();
  });

  it('tela de Inconsistências: empresas cadastradas (validação, de-para e CS) vêm de empresas', () => {
    const fonte = readFileSync(
      resolve(__dirname, '../../pages/admin/auditoria/InconsistenciaChamados.tsx'),
      'utf8'
    );
    expect(fonte).not.toMatch(/from\(\s*['"]empresas_clientes['"]\s*\)/);
    expect(fonte).toMatch(
      /from\(\s*['"]empresas['"]\s*\)\s*\.select\(\s*['"]nome_abreviado, nome_completo, email_gestor['"]/
    );
  });
});
