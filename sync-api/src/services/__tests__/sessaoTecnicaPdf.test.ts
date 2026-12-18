import { describe, it, expect, vi } from 'vitest';
import { criarSessaoTecnicaPdf } from '../sessaoTecnicaPdf';

const AGORA = 1_000_000; // segundos

function criarDeps(opcoes: { expiraEm?: number; erroLink?: string; erroVerificacao?: string } = {}) {
  const generateLink = vi.fn(async () =>
    opcoes.erroLink
      ? { data: null, error: { message: opcoes.erroLink } }
      : { data: { properties: { hashed_token: 'hash-1' } }, error: null }
  );
  const verifyOtp = vi.fn(async () =>
    opcoes.erroVerificacao
      ? { data: { session: null }, error: { message: opcoes.erroVerificacao } }
      : {
          data: { session: { access_token: `token-${verifyOtp.mock.calls.length}`, expires_at: opcoes.expiraEm ?? AGORA + 3600 } },
          error: null,
        }
  );
  const criarClienteAuth = vi.fn(() => ({ auth: { verifyOtp } }) as any);
  const supabase = { auth: { admin: { generateLink } } } as any;
  let agora = AGORA;
  return {
    generateLink,
    verifyOtp,
    criarClienteAuth,
    supabase,
    avancar: (s: number) => (agora += s),
    agoraSegundos: () => agora,
  };
}

describe('criarSessaoTecnicaPdf (usuário técnico do PDF, Fase 7 P3)', () => {
  it('entra como o usuário técnico sem senha: link de acesso pela chave de serviço, trocado por sessão num cliente separado', async () => {
    const d = criarDeps();
    const obter = criarSessaoTecnicaPdf({ ...d, email: 'pdf@empresa.test' });

    expect(await obter()).toBe('token-1');
    expect(d.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'pdf@empresa.test' });
    expect(d.criarClienteAuth).toHaveBeenCalledTimes(1);
    expect(d.verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'hash-1' });
  });

  it('reaproveita a sessão enquanto ela vale', async () => {
    const d = criarDeps();
    const obter = criarSessaoTecnicaPdf({ ...d, email: 'pdf@empresa.test' });

    await obter();
    d.avancar(1800);
    expect(await obter()).toBe('token-1');
    expect(d.generateLink).toHaveBeenCalledTimes(1);
  });

  it('entra de novo quando falta pouco para a sessão vencer', async () => {
    const d = criarDeps();
    const obter = criarSessaoTecnicaPdf({ ...d, email: 'pdf@empresa.test' });

    await obter();
    d.avancar(3600 - 60);
    expect(await obter()).toBe('token-2');
    expect(d.generateLink).toHaveBeenCalledTimes(2);
  });

  it('sem e-mail configurado não entra (PDF sai como antes, sem login)', async () => {
    const d = criarDeps();
    const obter = criarSessaoTecnicaPdf({ ...d, email: '' });

    expect(await obter()).toBeUndefined();
    expect(d.generateLink).not.toHaveBeenCalled();
  });

  it('falha ao entrar vira erro que explica o que conferir, sem o e-mail na mensagem', async () => {
    const d = criarDeps({ erroLink: 'User not found' });
    const obter = criarSessaoTecnicaPdf({ ...d, email: 'pdf@empresa.test' });

    const erro = await obter().catch((e) => e as Error);
    expect(erro.message).toMatch(/PDF_USUARIO_EMAIL/);
    expect(erro.message).toMatch(/User not found/);
    expect(erro.message).not.toMatch(/pdf@empresa\.test/);
  });

  it('falha na troca do link por sessão também vira erro', async () => {
    const d = criarDeps({ erroVerificacao: 'Token has expired' });
    const obter = criarSessaoTecnicaPdf({ ...d, email: 'pdf@empresa.test' });

    await expect(obter()).rejects.toThrow(/Token has expired/);
  });
});
