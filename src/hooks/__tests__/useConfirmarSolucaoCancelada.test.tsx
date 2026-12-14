import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { solucoesQueSaem, useConfirmarSolucaoCancelada } from '../useConfirmarSolucaoCancelada';
import { empresasService } from '@/services/empresasService';

vi.mock('@/services/empresasService', () => ({
  empresasService: { bancosQueCobremSolucoes: vi.fn() },
}));

const bancosQueCobrem = empresasService.bancosQueCobremSolucoes as ReturnType<typeof vi.fn>;

describe('solucoesQueSaem', () => {
  it('COMEX → COMEX; FISCAIS só sai sem FISCAL e sem GALLERY', () => {
    expect(solucoesQueSaem(['COMEX', 'FISCAL', 'GALLERY'], ['FISCAL', 'GALLERY'])).toEqual([
      'COMEX',
    ]);
    expect(solucoesQueSaem(['COMEX', 'FISCAL', 'GALLERY'], ['COMEX', 'FISCAL'])).toEqual([]);
    expect(solucoesQueSaem(['fiscal', 'gallery'], ['COMEX'])).toEqual(['FISCAIS']);
    expect(solucoesQueSaem(['COMEX'], ['COMEX', 'FISCAL'])).toEqual([]);
  });
});

describe('useConfirmarSolucaoCancelada', () => {
  beforeEach(() => vi.clearAllMocks());

  it('nenhuma solução sai: segue sem consultar os bancos', async () => {
    const { result } = renderHook(() => useConfirmarSolucaoCancelada());
    await expect(result.current.confirmar('e1', ['COMEX'], ['COMEX'])).resolves.toBe(true);
    expect(bancosQueCobrem).not.toHaveBeenCalled();
  });

  it('solução sai sem banco que a cubra: segue sem aviso', async () => {
    bancosQueCobrem.mockResolvedValue([]);
    const { result } = renderHook(() => useConfirmarSolucaoCancelada());
    await expect(result.current.confirmar('e1', ['COMEX', 'FISCAL'], ['FISCAL'])).resolves.toBe(
      true
    );
    expect(bancosQueCobrem).toHaveBeenCalledWith('e1', ['COMEX']);
    expect(result.current.bancos).toBeNull();
  });

  it('com banco ativo cobrindo: mostra o aviso e segue conforme a resposta', async () => {
    const bancos = [{ banco: 'Banco COMEX', solucao: 'COMEX' }];
    bancosQueCobrem.mockResolvedValue(bancos);
    const { result } = renderHook(() => useConfirmarSolucaoCancelada());

    let resposta: Promise<boolean>;
    act(() => {
      resposta = result.current.confirmar('e1', ['COMEX'], []);
    });
    await waitFor(() => expect(result.current.bancos).toEqual(bancos));
    act(() => result.current.responder(false));
    await expect(resposta!).resolves.toBe(false);
    expect(result.current.bancos).toBeNull();

    act(() => {
      resposta = result.current.confirmar('e1', ['COMEX'], []);
    });
    await waitFor(() => expect(result.current.bancos).toEqual(bancos));
    act(() => result.current.responder(true));
    await expect(resposta!).resolves.toBe(true);
  });

  it('falha ao consultar os bancos não impede salvar (é só um aviso)', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    bancosQueCobrem.mockRejectedValue(new Error('sem rede'));
    const { result } = renderHook(() => useConfirmarSolucaoCancelada());
    await expect(result.current.confirmar('e1', ['COMEX'], [])).resolves.toBe(true);
    expect(erro).toHaveBeenCalledWith('Falha ao verificar os bancos da solução:', 'sem rede');
    erro.mockRestore();
  });
});
