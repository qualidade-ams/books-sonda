import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '@/hooks/useAuth';

const { auth } = vi.hoisted(() => ({
  auth: {
    onAuthStateChange: vi.fn(),
    getSession: vi.fn(),
    signOut: vi.fn(),
  },
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth,
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { active: true }, error: null }) }),
      }),
    }),
  },
}));
vi.mock('@/services/clearAllAppCache', () => ({ clearAllAppCache: vi.fn() }));

function sessaoQueExpiraEm(segundos: number) {
  return {
    access_token: 'token',
    refresh_token: 'refresh',
    expires_at: Math.floor(Date.now() / 1000) + segundos,
    user: { id: 'usuario-1' },
  };
}

function Consumidor() {
  const { user, isReady } = useAuth();
  if (!isReady) return <p>carregando</p>;
  return <p>{user ? 'logado' : 'deslogado'}</p>;
}

describe('AuthProvider ao abrir uma nova aba', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    auth.signOut.mockResolvedValue({ error: null });
  });

  it('token perto de vencer (renovação automática ainda não rodou) não encerra a sessão das outras abas', async () => {
    auth.getSession.mockResolvedValue({
      data: { session: sessaoQueExpiraEm(3 * 60) },
      error: null,
    });

    render(
      <AuthProvider>
        <Consumidor />
      </AuthProvider>
    );

    expect(await screen.findByText('logado')).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('token perto de vencer no evento inicial também não encerra a sessão', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    let ouvinte: (evento: string, sessao: unknown) => Promise<void>;
    auth.onAuthStateChange.mockImplementation((cb) => {
      ouvinte = cb;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });

    render(
      <AuthProvider>
        <Consumidor />
      </AuthProvider>
    );
    await screen.findByText('deslogado');

    await ouvinte!('INITIAL_SESSION', sessaoQueExpiraEm(3 * 60));

    await waitFor(() => expect(screen.getByText('logado')).toBeInTheDocument());
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('token já vencido continua encerrando a sessão', async () => {
    auth.getSession.mockResolvedValue({ data: { session: sessaoQueExpiraEm(-60) }, error: null });

    render(
      <AuthProvider>
        <Consumidor />
      </AuthProvider>
    );

    expect(await screen.findByText('deslogado')).toBeInTheDocument();
    expect(auth.signOut).toHaveBeenCalled();
  });
});
