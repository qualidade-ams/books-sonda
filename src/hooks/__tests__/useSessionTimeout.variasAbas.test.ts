import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useSessionTimeout } from '@/hooks/useSessionTimeout';

const signOut = vi.fn().mockResolvedValue(undefined);
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ signOut }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));

const MINUTO = 60 * 1000;

/** Outra aba registrou atividade agora (o que useSessionPersistence grava a cada evento). */
function atividadeEmOutraAba() {
  localStorage.setItem('last_activity', Date.now().toString());
}

async function avancar(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useSessionTimeout com várias abas abertas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    localStorage.clear();
    signOut.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sem atividade em nenhuma aba, encerra a sessão no tempo configurado', async () => {
    renderHook(() => useSessionTimeout({ timeoutMinutes: 10, warningMinutes: 2 }));

    await avancar(10 * MINUTO + 1000);

    expect(signOut).toHaveBeenCalled();
  });

  it('aba parada não derruba o login enquanto o usuário trabalha em outra aba', async () => {
    const { result } = renderHook(() =>
      useSessionTimeout({ timeoutMinutes: 10, warningMinutes: 2 })
    );

    await avancar(5 * MINUTO);
    atividadeEmOutraAba();

    // 10 minutos sem mexer nesta aba, mas só 5 desde a atividade na outra
    await avancar(5 * MINUTO + 1000);
    expect(signOut).not.toHaveBeenCalled();
    expect(result.current.showWarning).toBe(false);

    // 10 minutos sem atividade em lugar nenhum: aí encerra
    await avancar(5 * MINUTO);
    expect(signOut).toHaveBeenCalled();
  });

  it('aviso na tela some se o usuário voltar a mexer em outra aba', async () => {
    const { result } = renderHook(() =>
      useSessionTimeout({ timeoutMinutes: 10, warningMinutes: 2 })
    );

    await avancar(8 * MINUTO + 1000);
    expect(result.current.showWarning).toBe(true);

    atividadeEmOutraAba();
    await avancar(2 * 1000);

    expect(result.current.showWarning).toBe(false);
    await avancar(2 * MINUTO);
    expect(signOut).not.toHaveBeenCalled();
  });
});
