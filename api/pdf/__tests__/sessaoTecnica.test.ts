import { describe, it, expect, vi } from 'vitest';
import { criarSessaoTecnica, resolverTokenDaPagina } from '../_lib/sessaoTecnica';

const AGORA = 1_000_000; // segundos

function criarDeps(opcoes: { erroLink?: string; erroVerificacao?: string } = {}) {
  const generateLink = vi.fn(async () =>
    opcoes.erroLink
      ? { data: null, error: { message: opcoes.erroLink } }
      : { data: { properties: { hashed_token: 'hash-1' } }, error: null }
  );
  const verifyOtp = vi.fn(async () =>
    opcoes.erroVerificacao
      ? { data: { session: null }, error: { message: opcoes.erroVerificacao } }
      : {
          data: {
            session: {
              access_token: `tecnico-${verifyOtp.mock.calls.length}`,
              expires_at: AGORA + 3600,
            },
          },
          error: null,
        }
  );
  let agora = AGORA;
  return {
    generateLink,
    verifyOtp,
    supabaseAdmin: { auth: { admin: { generateLink } } } as any,
    criarClienteAuth: vi.fn(() => ({ auth: { verifyOtp } }) as any),
    agoraSegundos: () => agora,
    avancar: (s: number) => (agora += s),
  };
}

describe('criarSessaoTecnica (usuário técnico do PDF, Fase 7 P3)', () => {
  it('entra sem senha: link de acesso pela chave de serviço, trocado por sessão num cliente separado', async () => {
    const d = criarDeps();
    const obter = criarSessaoTecnica({ ...d, email: 'pdf@empresa.test' });

    expect(await obter()).toBe('tecnico-1');
    expect(d.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'pdf@empresa.test' });
    expect(d.verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'hash-1' });
  });

  it('reaproveita a sessão enquanto vale e entra de novo perto de vencer', async () => {
    const d = criarDeps();
    const obter = criarSessaoTecnica({ ...d, email: 'pdf@empresa.test' });

    await obter();
    d.avancar(1800);
    expect(await obter()).toBe('tecnico-1');
    d.avancar(1800 - 60);
    expect(await obter()).toBe('tecnico-2');
    expect(d.generateLink).toHaveBeenCalledTimes(2);
  });

  it('sem e-mail configurado não entra', async () => {
    const d = criarDeps();
    expect(await criarSessaoTecnica({ ...d, email: '' })()).toBeUndefined();
    expect(d.generateLink).not.toHaveBeenCalled();
  });

  it('falha ao entrar vira erro que explica o que conferir, sem o e-mail na mensagem', async () => {
    const d = criarDeps({ erroLink: 'User not found' });
    const erro = await criarSessaoTecnica({ ...d, email: 'pdf@empresa.test' })().catch(
      (e) => e as Error
    );

    expect(erro.message).toMatch(/PDF_USUARIO_EMAIL/);
    expect(erro.message).toMatch(/User not found/);
    expect(erro.message).not.toMatch(/pdf@empresa\.test/);
  });

  it('falha na troca do link por sessão também vira erro', async () => {
    const d = criarDeps({ erroVerificacao: 'Token has expired' });
    await expect(criarSessaoTecnica({ ...d, email: 'pdf@empresa.test' })()).rejects.toThrow(
      /Token has expired/
    );
  });
});

describe('resolverTokenDaPagina (com qual sessão a página do PDF lê)', () => {
  it('quem pede está logado: a página lê com o usuário técnico, não com quem pediu', async () => {
    const validarToken = vi.fn(async () => true);
    const resultado = await resolverTokenDaPagina({
      tokenDeQuemPede: 'token-do-usuario',
      validarToken,
      obterSessaoTecnica: async () => 'tecnico-1',
    });

    expect(validarToken).toHaveBeenCalledWith('token-do-usuario');
    expect(resultado).toEqual({ ok: true, token: 'tecnico-1' });
  });

  it('sem token de quem pede, a página abre sem login (como antes)', async () => {
    const obterSessaoTecnica = vi.fn(async () => 'tecnico-1');
    const resultado = await resolverTokenDaPagina({
      tokenDeQuemPede: undefined,
      validarToken: vi.fn(),
      obterSessaoTecnica,
    });

    expect(resultado).toEqual({ ok: true, token: undefined });
    expect(obterSessaoTecnica).not.toHaveBeenCalled();
  });

  it('token inválido ou vencido é recusado (401), sem entrar como usuário técnico', async () => {
    const obterSessaoTecnica = vi.fn(async () => 'tecnico-1');
    const resultado = await resolverTokenDaPagina({
      tokenDeQuemPede: 'token-vencido',
      validarToken: async () => false,
      obterSessaoTecnica,
    });

    expect(resultado).toEqual({ ok: false, status: 401, erro: expect.stringMatching(/sessão/i) });
    expect(obterSessaoTecnica).not.toHaveBeenCalled();
  });

  it('usuário técnico não configurado: a página abre sem login (como antes)', async () => {
    const resultado = await resolverTokenDaPagina({
      tokenDeQuemPede: 'token-do-usuario',
      validarToken: async () => true,
      obterSessaoTecnica: async () => undefined,
    });

    expect(resultado).toEqual({ ok: true, token: undefined });
  });

  it('usuário técnico configurado mas sem conseguir entrar: erro 500 com o motivo', async () => {
    const resultado = await resolverTokenDaPagina({
      tokenDeQuemPede: 'token-do-usuario',
      validarToken: async () => true,
      obterSessaoTecnica: async () => {
        throw new Error('Não foi possível entrar como o usuário técnico do PDF: User not found');
      },
    });

    expect(resultado).toEqual({
      ok: false,
      status: 500,
      erro: expect.stringMatching(/User not found/),
    });
  });
});
