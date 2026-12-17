/**
 * Fase 7, C3 (Modelagem_Fase7.md, seção 5): Disparos de Books e Histórico leem a empresa do
 * cadastro novo (`empresas`), nunca de `empresas_clientes`. O `select('*')` vira lista
 * explícita de colunas, com os nomes antigos devolvidos por alias do PostgREST
 * (`vigencia_inicial:vigencia_inicio`, `vigencia_final:vigencia_fim`, `anexo:book_anexo`),
 * e os filtros usam as colunas novas.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

const estado = vi.hoisted(() => ({ gravador: null as any }));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return estado.gravador;
  },
}));
vi.mock('../auditService', () => ({ auditService: { registrarLog: vi.fn() } }));

import { booksDisparoService } from '../booksDisparoService';
import { historicoService } from '../historicoService';

let gravador: SupabaseGravador;

const semEspacos = (s: string | null) => (s ?? '').replace(/\s+/g, '');
/** Tabela antiga consultada ou embutida (`empresas_clientes(`, `empresas_clientes!inner(`) */
const leCadastroAntigo = () =>
  gravador.consultas.some(
    (c) =>
      c.tabela === 'empresas_clientes' ||
      /(^|[^\w])empresas_clientes(![\w]+)*\(/.test(semEspacos(c.select))
  );
const ALIASES = [
  'vigencia_inicial:vigencia_inicio',
  'vigencia_final:vigencia_fim',
  'anexo:book_anexo',
];
/** Toda leitura de empresa (direta ou embutida) pede colunas explícitas com os aliases */
const pedeColunasExplicitas = () => {
  // Leitura direta de empresas, ou só o trecho embutido `empresas_clientes:empresas...(...)`
  const selects = gravador.consultas
    .map((c) => {
      const s = semEspacos(c.select);
      if (c.tabela === 'empresas') return s;
      const m = s.match(/empresas_clientes:empresas(?:![\w]+)*\(([^)]*)\)/);
      return m ? m[1] : null;
    })
    .filter((s): s is string => s !== null && s !== 'id'); // contagens pedem só o id
  expect(selects.length).toBeGreaterThan(0);
  for (const s of selects) {
    for (const alias of ALIASES) expect(s).toContain(alias);
    expect(s.split(',')).not.toContain('*');
  }
};
const filtrosDeEmpresas = () =>
  gravador.consultas.filter((c) => c.tabela === 'empresas').flatMap((c) => c.chamadas);

async function chamar(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch {
    // dados falsos mínimos: só a consulta enviada interessa
  }
}

describe('Fase 7, C3: Disparos de Books leem empresas', () => {
  beforeEach(() => {
    gravador = criarSupabaseGravador({});
    (gravador as any).auth = { getSession: async () => ({ data: { session: null } }) };
    estado.gravador = gravador;
  });

  it('disparo mensal (todas e selecionadas) filtra pela vigência nova', async () => {
    await chamar(() => booksDisparoService.dispararBooksMensal(12, 2026));
    await chamar(() => booksDisparoService.dispararEmpresasSelecionadas(12, 2026, ['e1']));

    expect(leCadastroAntigo()).toBe(false);
    pedeColunasExplicitas();
    expect(
      filtrosDeEmpresas().filter(([m, a]) => m === 'lte' && a[0] === 'vigencia_inicio')
    ).toHaveLength(2);
  });

  it('disparo personalizado (todas e selecionadas) filtra pela vigência nova', async () => {
    await chamar(() => booksDisparoService.dispararBooksPersonalizados(12, 2026));
    await chamar(() =>
      booksDisparoService.dispararEmpresasPersonalizadasSelecionadas(12, 2026, ['e1'])
    );

    expect(leCadastroAntigo()).toBe(false);
    pedeColunasExplicitas();
    expect(
      filtrosDeEmpresas().filter(([m, a]) => m === 'lte' && a[0] === 'vigencia_inicio')
    ).toHaveLength(2);
  });

  it('status do mês (padrão e personalizado) embute o controle a partir de empresas', async () => {
    gravador.respostas.empresas = [
      {
        id: 'e1',
        nome_abreviado: 'ALFA',
        status: 'ativo',
        anexo: true,
        vigencia_inicial: '2026-01-01',
        controle_mensal: [],
      },
    ];
    const [padrao] = await booksDisparoService.obterStatusMensal(12, 2026);
    await chamar(() => booksDisparoService.obterStatusMensalPersonalizados(12, 2026));

    expect(leCadastroAntigo()).toBe(false);
    pedeColunasExplicitas();
    expect(
      gravador.consultas.filter(
        (c) => c.tabela === 'empresas' && /controle_mensal!left\(/.test(semEspacos(c.select))
      )
    ).toHaveLength(2);
    expect(padrao.empresa).toMatchObject({
      nome_abreviado: 'ALFA',
      anexo: true,
      vigencia_inicial: '2026-01-01',
    });
  });

  it('reenvio de falhas, histórico e controles embutem a empresa de empresas', async () => {
    gravador.respostas.historico_disparos = [{ id: 'h1', empresa_id: 'e1', cliente_id: 'c1' }];
    await chamar(() => booksDisparoService.reenviarFalhas(12, 2026));
    await chamar(() => booksDisparoService.reenviarFalhasPersonalizadas(12, 2026));
    await chamar(() => booksDisparoService.buscarHistorico({} as any));
    await chamar(() => booksDisparoService.buscarControlesMensais({ mes: 12, ano: 2026 } as any));
    await chamar(() => (booksDisparoService as any).resolverEmpresaClientesCC('e1'));

    expect(leCadastroAntigo()).toBe(false);
    pedeColunasExplicitas();
    const personalizadas = gravador.consultas.find(
      (c) =>
        c.tabela === 'controle_mensal' &&
        /empresas_clientes:empresas!inner\(/.test(semEspacos(c.select))
    );
    expect(personalizadas?.chamadas).toContainEqual([
      'eq',
      ['empresas_clientes.book_personalizado', true],
    ]);
  });
});

describe('Fase 7, C3: Histórico de Books lê empresas', () => {
  beforeEach(() => {
    gravador = criarSupabaseGravador({
      historico_disparos: [{ id: 'h1', empresa_id: 'e1', cliente_id: 'c1', status: 'enviado' }],
      empresas: [{ id: 'e1', nome_abreviado: 'ALFA', status: 'ativo' }],
    });
    (gravador as any).auth = { getSession: async () => ({ data: { session: null } }) };
    estado.gravador = gravador;
  });

  it('histórico detalhado junta a empresa de empresas', async () => {
    const [item] = await historicoService.buscarHistoricoDetalhado({
      incluirInativos: true,
    } as any);

    expect(leCadastroAntigo()).toBe(false);
    pedeColunasExplicitas();
    expect(item.empresas_clientes).toMatchObject({ nome_abreviado: 'ALFA' });
  });

  it('métricas, relatórios, controles, histórico da empresa e falhas leem empresas', async () => {
    await chamar(() => historicoService.calcularMetricasMensais(12, 2026));
    await chamar(() => historicoService.identificarEmpresasSemBooks(12, 2026));
    await chamar(() => historicoService.buscarTodasEmpresasRelatorio(12, 2026));
    await chamar(() => historicoService.buscarControlesMensais({ mes: 12, ano: 2026 } as any));
    await chamar(() => historicoService.buscarHistoricoEmpresa('e1', 3));
    await chamar(() => historicoService.buscarClientesComFalhas(10, 3));

    expect(leCadastroAntigo()).toBe(false);
    pedeColunasExplicitas();
    expect(gravador.consultas.filter((c) => c.tabela === 'empresas').length).toBeGreaterThanOrEqual(
      5
    );
  });
});
