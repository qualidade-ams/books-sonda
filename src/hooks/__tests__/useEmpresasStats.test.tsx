/**
 * Fase 7, C1: os contadores da tela atual de empresas contam o cadastro novo (`empresas`) e
 * não têm mais "suspensas" (status que não existe no modelo novo, P5).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

let gravador: SupabaseGravador;
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return gravador;
  },
}));

import { useEmpresasStats } from '../useEmpresasStats';

function criarWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useEmpresasStats (Fase 7, C1)', () => {
  beforeEach(() => {
    gravador = criarSupabaseGravador({
      empresas: [{ status: 'ativo' }, { status: 'ativo' }, { status: 'inativo' }],
    });
  });

  it('conta por status no cadastro novo, sem suspensas', async () => {
    const { result } = renderHook(() => useEmpresasStats(), { wrapper: criarWrapper() });

    await waitFor(() => expect(result.current.data).toEqual({ total: 3, ativas: 2, inativas: 1 }));
    expect(gravador.consultas.map((c) => c.tabela)).toEqual(['empresas']);
  });
});
