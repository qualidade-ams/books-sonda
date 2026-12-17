/**
 * Fase 7, C1: `useEmpresas` é só a lista compartilhada de empresas (lida do cadastro novo pelo
 * service). As escritas do cadastro antigo e a paginação, sem tela que as chame, saíram (P9).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEmpresas } from '../useEmpresas';
import { empresasClientesService } from '@/services/empresasClientesService';
import { clientBooksCacheService } from '@/services/clientBooksCache';

vi.mock('@/services/empresasClientesService', () => ({
  empresasClientesService: { listarEmpresas: vi.fn() },
}));
vi.mock('@/services/clientBooksCache', () => ({
  clientBooksCacheService: {
    getTodasEmpresas: vi.fn(),
    cacheTodasEmpresas: vi.fn(),
  },
}));

const listar = empresasClientesService.listarEmpresas as unknown as ReturnType<typeof vi.fn>;
const cache = clientBooksCacheService as unknown as Record<string, ReturnType<typeof vi.fn>>;

function criarWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const ALFA = { id: 'e1', nome_abreviado: 'ALFA', status: 'ativo' };

describe('useEmpresas (Fase 7, C1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listar.mockResolvedValue([ALFA]);
    cache.getTodasEmpresas.mockResolvedValue(null);
  });

  it('lista pelo service com os filtros recebidos', async () => {
    const { result } = renderHook(() => useEmpresas({ status: ['ativo'] }), {
      wrapper: criarWrapper(),
    });

    await waitFor(() => expect(result.current.empresas).toEqual([ALFA]));
    expect(listar).toHaveBeenCalledWith({ status: ['ativo'] });
    expect(cache.cacheTodasEmpresas).not.toHaveBeenCalled();
  });

  it('sem filtro usa e guarda a lista completa no cache', async () => {
    const { result } = renderHook(() => useEmpresas(), { wrapper: criarWrapper() });

    await waitFor(() => expect(result.current.empresas).toEqual([ALFA]));
    expect(cache.cacheTodasEmpresas).toHaveBeenCalledWith([ALFA]);

    cache.getTodasEmpresas.mockResolvedValue([{ ...ALFA, nome_abreviado: 'EM CACHE' }]);
    listar.mockClear();
    const segundo = renderHook(() => useEmpresas(), { wrapper: criarWrapper() });
    await waitFor(() =>
      expect(segundo.result.current.empresas[0]?.nome_abreviado).toBe('EM CACHE')
    );
    expect(listar).not.toHaveBeenCalled();
  });

  it('não expõe mais as escritas do cadastro antigo (P9)', () => {
    const { result } = renderHook(() => useEmpresas(), { wrapper: criarWrapper() });
    const retorno = result.current as Record<string, unknown>;

    for (const acao of [
      'criarEmpresa',
      'atualizarEmpresa',
      'deletarEmpresa',
      'importarEmpresas',
      'alterarStatusLote',
    ]) {
      expect(retorno[acao]).toBeUndefined();
    }
  });
});
