/**
 * Fase 7 (P3): o token de quem pede vai junto para /api/pdf/generate.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { puppeteerPDFService } from '../puppeteerPDFService';

describe('puppeteerPDFService.gerarPDFDeURL', () => {
  afterEach(() => vi.restoreAllMocks());

  it('envia o accessToken no corpo quando informado', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(new Blob(['pdf']), { status: 200 }));

    await puppeteerPDFService.gerarPDFDeURL({
      url: 'http://localhost/pdf/book/b1',
      accessToken: 'tk',
    });

    const corpo = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(corpo.accessToken).toBe('tk');
    expect(corpo.url).toBe('http://localhost/pdf/book/b1');
  });
});
