/**
 * Fase 7, C6 (Modelagem_Fase7.md, seções 8 e 12): fechamento da religação.
 *
 * Fora os módulos do cálculo antigo (P1: Controle de Banco de Horas, consumo e segmentação do
 * Book antigo, Ajustes Retroativos e Saldo Parcial antigos), nenhum código lê `empresas_clientes`
 * nem `empresa_produtos`. A sincronização nova → atual fica no banco (funções `sinc_*`).
 *
 * A lista abaixo é a lista da Fase 8: cada arquivo, quantas leituras e de que módulo. O teste
 * falha se aparecer leitura nova (em arquivo novo ou a mais num da lista) e também se uma leitura
 * sair, para a lista ficar em dia. Leitura de identidade nova vai para `empresas`.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const RAIZ = resolve(__dirname, '../../..');
const PASTAS = ['src', 'api', 'sync-api/src', 'supabase/functions'];
const IGNORAR_PASTAS = new Set(['node_modules', '__tests__', 'test', 'vendor', 'dist']);

/** `.from('empresas_clientes')`, `.from('empresa_produtos')` e os embutidos das duas.
 *  O alias `empresas_clientes:empresas(` lê o cadastro novo e não conta. */
const LEITURA_LEGADO =
  /from\(\s*['"`](empresas_clientes|empresa_produtos)['"`]|(^|[^\w])(empresas_clientes|empresa_produtos)(![\w]+)?\(/g;

/** Lista da Fase 8: leituras que ficam no cadastro antigo até lá (P1) */
const LEITURAS_DO_LEGADO: Record<string, { leituras: number; modulo: string }> = {
  'src/components/admin/banco-horas/VisaoSegmentada.tsx': {
    leituras: 1,
    modulo: 'Controle de Banco de Horas antigo (visão segmentada)',
  },
  'src/components/admin/books/BookConsumo.tsx': {
    leituras: 4,
    modulo: 'Página de consumo do Book antigo',
  },
  'src/components/admin/books/BookConsumoSegmentado.tsx': {
    leituras: 3,
    modulo: 'Página de consumo segmentado do Book antigo',
  },
  'src/hooks/useBaselineHistorico.ts': { leituras: 1, modulo: 'Histórico de baseline antigo' },
  'src/hooks/useConsumoHorasFechados.ts': {
    leituras: 1,
    modulo: 'Consumo dos períodos fechados (banco antigo)',
  },
  'src/hooks/useEmpresaSegmentacao.ts': { leituras: 1, modulo: 'Segmentação do banco antigo' },
  'src/hooks/useEmpresasSegmentacao.ts': { leituras: 1, modulo: 'Segmentação do banco antigo' },
  'src/services/bancoHorasIntegracaoService.ts': {
    leituras: 3,
    modulo: 'Controle de Banco de Horas antigo',
  },
  'src/services/bancoHorasQuarentenaService.ts': {
    leituras: 4,
    modulo: 'Ajustes Retroativos antigos',
  },
  'src/services/bancoHorasReajustesService.ts': {
    leituras: 1,
    modulo: 'Controle de Banco de Horas antigo',
  },
  'src/services/bancoHorasService.ts': { leituras: 3, modulo: 'Controle de Banco de Horas antigo' },
  'src/services/bancoHorasTableService.ts': {
    leituras: 3,
    modulo: 'Controle de Banco de Horas antigo',
  },
  'src/services/booksDataCollectorService.ts': {
    leituras: 2,
    modulo: 'Book: período e segmentação do banco antigo',
  },
  'src/services/empresaParametrosLegado.ts': {
    leituras: 2,
    modulo: 'Parâmetros de banco do legado para os Books (C4b)',
  },
  'src/services/empresasClientesService.ts': {
    leituras: 1,
    modulo: 'Parâmetros de banco do legado na lista de empresas (C1)',
  },
  'src/services/envioSaldoParcialService.ts': { leituras: 2, modulo: 'Saldo Parcial antigo' },
  'src/services/saldoParcial/coletorSaldoParcial.ts': {
    leituras: 1,
    modulo: 'Saldo Parcial antigo',
  },
  'src/utils/gerarExcelConsumoHoras.ts': {
    leituras: 1,
    modulo: 'Excel de consumo do banco antigo',
  },
  'sync-api/src/services/deteccaoAjustesRetroativosService.ts': {
    leituras: 1,
    modulo: 'Ajustes Retroativos antigos: período de apuração (C5)',
  },
};

function arquivosDeCodigo(pasta: string): string[] {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return IGNORAR_PASTAS.has(item.name) ? [] : arquivosDeCodigo(caminho);
    return /\.(ts|tsx)$/.test(item.name) && !/\.test\./.test(item.name) ? [caminho] : [];
  });
}

function leiturasNoCodigo(): Record<string, number> {
  const encontradas: Record<string, number> = {};
  for (const pasta of PASTAS) {
    for (const arquivo of arquivosDeCodigo(join(RAIZ, pasta))) {
      const nome = relative(RAIZ, arquivo).replace(/\\/g, '/');
      if (nome === 'src/integrations/supabase/types.ts') continue;
      const total = (readFileSync(arquivo, 'utf8').match(LEITURA_LEGADO) || []).length;
      if (total > 0) encontradas[nome] = total;
    }
  }
  return encontradas;
}

describe('Fase 7, C6: só o cálculo antigo lê empresas_clientes', () => {
  it('as leituras do cadastro antigo são exatamente as da lista da Fase 8', () => {
    const esperadas = Object.fromEntries(
      Object.entries(LEITURAS_DO_LEGADO).map(([arquivo, { leituras }]) => [arquivo, leituras])
    );
    expect(leiturasNoCodigo()).toEqual(esperadas);
  });

  it('o padrão pega leitura e embutido do legado, e não o alias do cadastro novo', () => {
    const conta = (s: string) => (s.match(LEITURA_LEGADO) || []).length;
    expect(conta(".from('empresas_clientes')")).toBe(1);
    expect(conta(".from('empresa_produtos')")).toBe(1);
    expect(conta("select('*, empresa:empresas_clientes(nome_abreviado)')")).toBe(1);
    expect(conta("select('*, empresas_clientes!cliente_id(nome)')")).toBe(1);
    expect(conta("select('produtos:empresa_produtos(produto)')")).toBe(1);
    expect(conta("select('*, empresas_clientes:empresas(nome_completo)')")).toBe(0);
    expect(conta("case 'empresas_clientes':")).toBe(0);
  });
});
