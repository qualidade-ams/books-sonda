import { describe, it, expect, vi } from 'vitest';
import { aplicarSessaoNaPagina } from '../_lib/sessaoPdf';

const SUPABASE_URL = 'https://projeto.supabase.co';
const TOKEN = 'token-do-usuario-tecnico';

function criarPagina() {
  const tratadores: Array<(req: any) => void> = [];
  return {
    setRequestInterception: vi.fn(async () => {}),
    on: vi.fn((_evento: string, tratar: (req: any) => void) => {
      tratadores.push(tratar);
    }),
    disparar(url: string, headers: Record<string, string> = {}) {
      const req = { url: () => url, headers: () => headers, continue: vi.fn() };
      tratadores.forEach((t) => t(req));
      return req;
    },
  };
}

const opcoesValidas = {
  urlPagina: 'https://app.exemplo.com/pdf/book/b1?lang=pt-BR',
  hostRequisicao: 'app.exemplo.com',
  supabaseUrl: SUPABASE_URL,
  accessToken: TOKEN,
};

describe('aplicarSessaoNaPagina (PDF lido com a sessão do usuário técnico)', () => {
  it('troca o Authorization só nas chamadas à API REST do Supabase', async () => {
    const pagina = criarPagina();

    expect(await aplicarSessaoNaPagina(pagina, opcoesValidas)).toBe(true);
    expect(pagina.setRequestInterception).toHaveBeenCalledWith(true);

    const rest = pagina.disparar(`${SUPABASE_URL}/rest/v1/books?id=eq.b1`, {
      apikey: 'anon',
      authorization: 'Bearer anon',
    });
    expect(rest.continue).toHaveBeenCalledWith({
      headers: { apikey: 'anon', authorization: `Bearer ${TOKEN}` },
    });
  });

  it('não manda o token para outros endereços (fontes, a própria página, auth)', async () => {
    const pagina = criarPagina();
    await aplicarSessaoNaPagina(pagina, opcoesValidas);

    for (const url of [
      'https://fonts.googleapis.com/css2?family=Inter',
      'https://app.exemplo.com/assets/index.js',
      `${SUPABASE_URL}/auth/v1/user`,
      'https://projeto.supabase.co.atacante.com/rest/v1/books',
    ]) {
      const req = pagina.disparar(url, { authorization: 'Bearer anon' });
      expect(req.continue).toHaveBeenCalledWith();
    }
  });

  it('sem token, a página abre como antes (sem interceptar)', async () => {
    const pagina = criarPagina();

    expect(await aplicarSessaoNaPagina(pagina, { ...opcoesValidas, accessToken: undefined })).toBe(
      false
    );
    expect(await aplicarSessaoNaPagina(pagina, { ...opcoesValidas, accessToken: '' })).toBe(false);
    expect(pagina.setRequestInterception).not.toHaveBeenCalled();
  });

  it('não usa o token se a página pedida não é deste site', async () => {
    const pagina = criarPagina();

    const aplicada = await aplicarSessaoNaPagina(pagina, {
      ...opcoesValidas,
      urlPagina: 'https://outro-site.com/pdf/book/b1',
    });

    expect(aplicada).toBe(false);
    expect(pagina.setRequestInterception).not.toHaveBeenCalled();
  });

  it('sem a URL do Supabase configurada, não intercepta', async () => {
    const pagina = criarPagina();

    expect(await aplicarSessaoNaPagina(pagina, { ...opcoesValidas, supabaseUrl: undefined })).toBe(
      false
    );
    expect(pagina.setRequestInterception).not.toHaveBeenCalled();
  });

  it('URL da página inválida não derruba a geração: só não usa o token', async () => {
    const pagina = criarPagina();

    expect(await aplicarSessaoNaPagina(pagina, { ...opcoesValidas, urlPagina: 'não é url' })).toBe(
      false
    );
  });
});
