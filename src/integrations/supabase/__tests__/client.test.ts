import { describe, it, expect, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn<(url: string, chave: string, opcoes: unknown) => object>(() => ({})),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

describe('cliente do Supabase', () => {
  it('guarda a sessão no armazenamento compartilhado entre abas do mesmo navegador', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://exemplo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'chave-publica');

    await import('@/integrations/supabase/client');

    const opcoes = createClient.mock.calls[0][2] as { auth: { storage: Storage } };
    expect(opcoes.auth.storage).toBe(window.localStorage);

    vi.unstubAllEnvs();
  });
});
