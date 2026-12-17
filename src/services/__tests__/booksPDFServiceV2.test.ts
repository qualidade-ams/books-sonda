/**
 * Geração do PDF do book pela rota /pdf/book/:id (Puppeteer, sem login).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  ordem: [] as string[],
  garantirSnapshot: vi.fn(),
  gerarPDFDeURL: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

vi.mock('../requerimentosBookService', () => ({
  garantirSnapshotRequerimentosBook: mocks.garantirSnapshot,
}));

vi.mock('../puppeteerPDFService', () => ({
  puppeteerPDFService: { gerarPDFDeURL: mocks.gerarPDFDeURL },
}));

import { booksPDFServiceV2 } from '../booksPDFServiceV2';

describe('booksPDFServiceV2.gerarPDF', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.ordem = [];
    mocks.garantirSnapshot.mockReset().mockImplementation(async () => {
      mocks.ordem.push('snapshot');
    });
    mocks.getSession
      .mockReset()
      .mockResolvedValue({ data: { session: { access_token: 'token-logado' } }, error: null });
    mocks.gerarPDFDeURL.mockReset().mockImplementation(async () => {
      mocks.ordem.push('pdf');
      return new Blob(['pdf']);
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('grava o snapshot das abas de requerimentos antes de abrir a rota do PDF', async () => {
    await booksPDFServiceV2.gerarPDF('book-1');

    expect(mocks.garantirSnapshot).toHaveBeenCalledWith('book-1');
    expect(mocks.ordem).toEqual(['snapshot', 'pdf']);
  });

  it('gera o PDF mesmo se gravar o snapshot falhar', async () => {
    mocks.garantirSnapshot.mockRejectedValue(new Error('falhou'));

    const blob = await booksPDFServiceV2.gerarPDF('book-1');

    expect(blob).toBeInstanceOf(Blob);
    expect(mocks.gerarPDFDeURL).toHaveBeenCalledTimes(1);
  });

  it('manda o token de quem está logado (a função do PDF confere antes de ler com o usuário técnico)', async () => {
    await booksPDFServiceV2.gerarPDF('book-1');

    expect(mocks.gerarPDFDeURL).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: 'token-logado' })
    );
  });

  it('sem sessão, gera o PDF como antes (sem token)', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });

    await booksPDFServiceV2.gerarPDF('book-1');

    expect(mocks.gerarPDFDeURL.mock.calls[0][0].accessToken).toBeUndefined();
  });
});
