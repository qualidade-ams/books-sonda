/**
 * Fase 7, C1: o hook de taxas específicas e o detalhe do Plano de ação leem a empresa do
 * cadastro novo (`empresas`), não de `empresas_clientes`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

let gravador: SupabaseGravador;
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return gravador;
  },
}));
vi.mock('@/hooks/useEspecialistasRelacionamentos', () => ({
  useEspecialistasPesquisa: () => ({ data: [] }),
}));
vi.mock('@/hooks/useCoordenadores', () => ({ useCoordenador: () => ({ data: undefined }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import { useTaxasEspecificasCliente } from '../useTaxasEspecificasCliente';
import { PlanoAcaoDetalhes } from '@/components/admin/plano-acao/PlanoAcaoDetalhes';

const embrulho = () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  );
};

beforeEach(() => {
  gravador = criarSupabaseGravador();
});

describe('Fase 7, C1: fonte da empresa', () => {
  it('useTaxasEspecificasCliente confere a empresa em empresas', async () => {
    gravador.respostas.empresas = [{ id: 'e1', nome_abreviado: 'UM', nome_completo: 'UM SA' }];
    renderHook(() => useTaxasEspecificasCliente('e1'), { wrapper: embrulho() });
    await waitFor(() =>
      expect(gravador.consultas.map((c) => c.tabela)).toContain('taxas_clientes')
    );
    expect(gravador.consultas[0].tabela).toBe('empresas');
    expect(gravador.consultas.map((c) => c.tabela)).not.toContain('empresas_clientes');
  });

  it('PlanoAcaoDetalhes busca o nome abreviado em empresas (por id e pelo nome da pesquisa)', async () => {
    const plano = {
      id: 'pa1',
      pesquisa_id: 'p1',
      tipo_acao: 'corretiva',
      prioridade: 'alta',
      status_plano: 'aberto',
      data_inicio: '2026-12-01T00:00:00Z',
      pesquisa: { empresa: 'EMPRESA UM SA' },
    };
    const { unmount } = render(
      <PlanoAcaoDetalhes plano={{ ...plano, empresa_id: 'e1' } as any} />,
      {
        wrapper: embrulho(),
      }
    );
    await waitFor(() => expect(gravador.consultas).toHaveLength(1));
    unmount();
    render(<PlanoAcaoDetalhes plano={{ ...plano, empresa_id: null } as any} />, {
      wrapper: embrulho(),
    });
    await waitFor(() => expect(gravador.consultas).toHaveLength(2));

    expect(gravador.consultas.map((c) => c.tabela)).toEqual(['empresas', 'empresas']);
  });
});
