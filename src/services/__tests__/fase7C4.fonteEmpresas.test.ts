/**
 * Fase 7, C4b (Modelagem_Fase7.md, seção 5): os Books leem a identidade da empresa (nome,
 * status, AMS, tipo de book, e-mails, meta de SLA) do cadastro novo (`empresas`) e os produtos
 * da view `empresas_produtos_derivados`. `empresas_clientes` só é lida para os parâmetros de
 * banco do legado (tipo de contrato, apuração, baseline, vigência do banco antigo), que só
 * existem lá até a Fase 8 (P1). `empresa_produtos` não é mais lida.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { render, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

const estado = vi.hoisted(() => ({ gravador: null as any }));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return estado.gravador;
  },
}));

import { booksService } from '../booksService';
import { booksDataCollectorService } from '../booksDataCollectorService';
import { buscarRequerimentosFaturadosParaBook } from '../requerimentosBookService';
import { gerarExcelDetalhadoBook } from '@/utils/gerarExcelDetalhadoBook';
import { useEmpresaProdutos } from '@/hooks/useEmpresaProdutos';
import { useRelatorioIndicadores } from '@/hooks/useRelatorioIndicadores';
import BookOrganograma from '@/components/admin/books/BookOrganograma';
import BookOrganogramaComercialCS from '@/components/admin/books/BookOrganogramaComercialCS';

/** Colunas que só existem em empresas_clientes (parâmetros de banco do legado, P1) */
const PARAMETROS_LEGADO = new Set([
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
  'percentual_repasse_mensal',
]);

let gravador: SupabaseGravador;

const semEspacos = (s: string | null) => (s ?? '').replace(/\s+/g, '');

/** Nenhuma identidade vem do cadastro antigo; dele, só parâmetros de banco do legado */
function confereFontes() {
  for (const c of gravador.consultas) {
    expect(c.tabela, 'empresa_produtos saiu: produtos vêm da view derivada').not.toBe(
      'empresa_produtos'
    );
    // Embutido do cadastro antigo (`empresas_clientes(`); o alias `empresas_clientes:empresas(` vale
    expect(semEspacos(c.select)).not.toMatch(/(^|[^\w])empresas_clientes(![\w]+)*\(/);
    if (c.tabela === 'empresas_clientes') {
      for (const coluna of semEspacos(c.select).split(',')) {
        expect(PARAMETROS_LEGADO.has(coluna), `empresas_clientes.${coluna} é identidade`).toBe(
          true
        );
      }
    }
  }
}
const leuDeEmpresas = () => gravador.consultas.some((c) => c.tabela === 'empresas');

async function chamar(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch {
    // dados falsos mínimos: só a consulta enviada interessa
  }
}

function comQueryClient() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: cliente }, children);
}

const EMPRESA = {
  id: 'e1',
  nome_completo: 'Empresa Alfa Ltda',
  nome_abreviado: 'ALFA',
  status: 'ativo',
  tem_ams: true,
  tipo_book: 'qualidade',
  email_gestor: 'gestor@alfa.test',
  meta_sla_percentual: 90,
  quantidade_minima_chamados_sla: 10,
};

describe('Fase 7, C4b: Books leem empresas', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gravador = criarSupabaseGravador({});
    (gravador as any).auth = {
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: null } }),
    };
    estado.gravador = gravador;
  });

  it('lista de empresas do Book e estatísticas leem empresas', async () => {
    await chamar(() => booksService.listarEmpresasBook());
    await chamar(() => booksService.buscarEstatisticas({ mes: 11, ano: 2026 } as any));
    await chamar(() => booksService.calcularEstatisticasSelecao(['e1'], 11, 2026));

    expect(leuDeEmpresas()).toBe(true);
    confereFontes();
  });

  it('lista de Books: identidade de empresas, vigência do banco antigo ainda filtra (P1)', async () => {
    gravador.respostas.empresas = [EMPRESA, { ...EMPRESA, id: 'e2', nome_abreviado: 'BETA' }];
    gravador.respostas.empresas_clientes = [
      { id: 'e1', inicio_vigencia: '2026-01-01', dia_inicio_apuracao: 5, dia_fim_apuracao: 4 },
      { id: 'e2', inicio_vigencia: '2027-01-01', dia_inicio_apuracao: 1, dia_fim_apuracao: 0 },
    ];

    const books = await booksService.listarBooks({ mes: 11, ano: 2026 } as any, {
      propagarErro: true,
    });

    expect(books.map((b) => b.empresa_id)).toEqual(['e1']);
    expect(books[0]).toMatchObject({
      empresa_nome_abreviado: 'ALFA',
      dia_inicio_apuracao: 5,
      dia_fim_apuracao: 4,
    });
    confereFontes();
  });

  it('Book por id e relatório de indicadores embutem a empresa do cadastro novo', async () => {
    await chamar(() => booksService.buscarBookPorId('b1'));
    const { result } = renderHook(() => useRelatorioIndicadores(11, 2026), {
      wrapper: comQueryClient(),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const embutidos = gravador.consultas
      .filter((c) => c.tabela === 'books')
      .map((c) => semEspacos(c.select));
    expect(embutidos.filter((s) => s.includes('empresas_clientes:empresas('))).toHaveLength(2);
    confereFontes();
  });

  it('geração em lote e coleta de dados: nome e SLA de empresas, contrato e baseline do legado', async () => {
    gravador.respostas.empresas = [EMPRESA];
    gravador.respostas.empresas_clientes = [
      { id: 'e1', tipo_contrato: 'horas', baseline_horas_mensal: '10:00' },
    ];
    await chamar(() =>
      booksService.gerarBooksLote({ empresa_ids: ['e1'], mes: 11, ano: 2026 } as any)
    );
    await chamar(() => booksDataCollectorService.coletarDadosCompletos('e1', 11, 2026));

    expect(leuDeEmpresas()).toBe(true);
    confereFontes();
  });

  it('abas de requerimentos e Excel detalhado: nome de empresas, tipo de contrato do legado', async () => {
    gravador.respostas.empresas = [EMPRESA];
    gravador.respostas.empresas_clientes = [{ id: 'e1', tipo_contrato: 'horas' }];
    gravador.respostas.requerimentos = [
      {
        id: 'r1',
        chamado: 'RF-1',
        status: 'lancado',
        data_envio: '2026-10-01',
        horas_funcional: 1,
        horas_tecnico: 0,
      },
    ];

    const linhas = await buscarRequerimentosFaturadosParaBook('e1', 11, 2026);
    await chamar(() =>
      (booksDataCollectorService as any).buscarRequerimentosEmDesenvolvimentoParaBook(
        'e1',
        11,
        2026
      )
    );
    await chamar(() =>
      gerarExcelDetalhadoBook({ empresaId: 'e1', empresaNome: 'ALFA', mes: 11, ano: 2026 } as any)
    );

    expect(linhas[0]).toMatchObject({ cliente: 'ALFA' });
    expect(leuDeEmpresas()).toBe(true);
    confereFontes();
  });

  it('produtos do Book vêm da view derivada', async () => {
    gravador.respostas.empresas_produtos_derivados = [{ empresa_id: 'e1', produto: 'COMEX' }];

    const { result } = renderHook(() => useEmpresaProdutos('e1'), { wrapper: comQueryClient() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual(['COMEX']);
    expect(gravador.consultas.map((c) => c.tabela)).toContain('empresas_produtos_derivados');
    confereFontes();
  });

  it('organogramas do Book leem os e-mails de empresas', async () => {
    gravador.respostas.empresas = [EMPRESA];

    render(
      createElement(BookOrganograma, { empresaId: 'e1', produto: 'COMEX', empresaNome: 'ALFA' })
    );
    render(createElement(BookOrganogramaComercialCS, { empresaId: 'e1', empresaNome: 'ALFA' }));

    await waitFor(() =>
      expect(gravador.consultas.filter((c) => c.tabela === 'empresas')).toHaveLength(2)
    );
    confereFontes();
  });
});
