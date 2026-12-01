import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useDetalheProcesso, useFluxosProcessos } from '../useFluxosProcessos';
import { fluxosProcessosService } from '@/services/fluxosProcessosService';

const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

vi.mock('@/services/fluxosProcessosService', () => ({
  fluxosProcessosService: {
    carregarEstrutura: vi.fn(),
    carregarDetalhe: vi.fn(),
    criar: vi.fn(),
    salvar: vi.fn(),
    mudarStatus: vi.fn(),
    enviarAnexo: vi.fn(),
    linkDoAnexo: vi.fn(),
  },
}));

const service = fluxosProcessosService as unknown as Record<string, ReturnType<typeof vi.fn>>;

function criarWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

const estrutura = {
  grupos: [{ id: 'g', nome: 'Grupo', filhos: [] }],
  cargos: [{ id: 'c', nome: 'Analista' }],
  processos: [{ id: 'p-1', codigo: '1.1', nome: 'Atendimento', versao: '0.1', status: 'rascunho' }],
};

const detalhe = {
  fluxo: { nodes: [], edges: [] },
  mapaMental: null,
  versoes: [],
  atualizadoEm: '2026-12-01T10:00:00+00:00',
};

describe('useFluxosProcessos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.carregarEstrutura.mockResolvedValue(estrutura);
    service.carregarDetalhe.mockResolvedValue(detalhe);
  });

  it('carrega grupos, cargos e processos', async () => {
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.grupos).toEqual(estrutura.grupos);
    expect(result.current.cargos).toEqual(estrutura.cargos);
    expect(result.current.processos).toEqual(estrutura.processos);
    expect(result.current.error).toBeNull();
  });

  it('sem dados ainda, as listas vêm vazias; o erro fica exposto', async () => {
    service.carregarEstrutura.mockRejectedValue(new Error('Sem permissão'));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });

    expect(result.current.processos).toEqual([]);
    await waitFor(() => expect(result.current.error?.message).toBe('Sem permissão'));
  });

  it('criar devolve o id, recarrega a lista e avisa', async () => {
    service.criar.mockResolvedValue('p-novo');
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let id: string | undefined;
    await act(async () => {
      id = await result.current.criar({
        codigo: '2.10',
        nome: 'Novo',
        grupoId: 'g',
        donoCargoId: '',
      });
    });
    expect(id).toBe('p-novo');
    expect(service.carregarEstrutura).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Processo criado' }));
  });

  it('erro ao criar avisa com a mensagem e repassa o erro', async () => {
    service.criar.mockRejectedValue(new Error('Informe o código e o nome do processo.'));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await expect(
        result.current.criar({ codigo: '', nome: '', grupoId: 'g', donoCargoId: '' })
      ).rejects.toThrow();
    });
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Informe o código e o nome do processo.',
        variant: 'destructive',
      })
    );
  });

  it('salvar grava, recarrega lista e detalhe e devolve o novo updated_at', async () => {
    service.salvar.mockResolvedValue('2026-12-01T11:00:00+00:00');
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const input = {
      dados: {} as any,
      fluxo: detalhe.fluxo,
      mapaMental: null,
      atualizadoEmEsperado: detalhe.atualizadoEm,
    };
    let novo: string | undefined;
    await act(async () => {
      novo = await result.current.salvar('p-1', input);
    });
    expect(service.salvar).toHaveBeenCalledWith('p-1', input);
    expect(novo).toBe('2026-12-01T11:00:00+00:00');
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['fluxos-processos'] });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Alterações salvas' }));
  });

  it('mudar status chama o service e avisa com a versão e o novo status', async () => {
    service.mudarStatus.mockResolvedValue(undefined);
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.mudarStatus('p-1', 'publicar');
    });
    expect(service.mudarStatus).toHaveBeenCalledWith('p-1', 'publicar', undefined);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Aprovado e publicado' }));
  });

  it('erro ao mudar status avisa', async () => {
    service.mudarStatus.mockRejectedValue(
      new Error('Falha ao mudar o status do processo: sem permissão')
    );
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await expect(result.current.mudarStatus('p-1', 'devolver')).rejects.toThrow();
    });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });
});

describe('useFluxosProcessos anexos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.carregarEstrutura.mockResolvedValue(estrutura);
  });

  it('enviar anexo repassa ao service e devolve o anexo', async () => {
    const anexo = { id: 'a', nome: 'x.pdf', tamanho: '1 KB', caminho: 'p-1/a/x.pdf' };
    service.enviarAnexo.mockResolvedValue(anexo);
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });
    const arquivo = new File(['x'], 'x.pdf');

    await expect(result.current.enviarAnexo('p-1', arquivo)).resolves.toEqual(anexo);
    expect(service.enviarAnexo).toHaveBeenCalledWith('p-1', arquivo);
  });

  it('abrir anexo abre o link temporário em outra aba', async () => {
    service.linkDoAnexo.mockResolvedValue('https://assinada');
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });

    await act(() => result.current.abrirAnexo('p-1/a/x.pdf'));
    expect(abrir).toHaveBeenCalledWith('https://assinada', '_blank', 'noopener,noreferrer');
    abrir.mockRestore();
  });

  it('erro ao abrir anexo avisa', async () => {
    service.linkDoAnexo.mockRejectedValue(new Error('Falha ao abrir o anexo: not found'));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useFluxosProcessos(), { wrapper });

    await act(() => result.current.abrirAnexo('p-1/a/x.pdf'));
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Falha ao abrir o anexo: not found',
        variant: 'destructive',
      })
    );
  });
});

describe('useDetalheProcesso', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.carregarDetalhe.mockResolvedValue(detalhe);
  });

  it('carrega o detalhe do processo escolhido', async () => {
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useDetalheProcesso('p-1'), { wrapper });

    await waitFor(() => expect(result.current.detalhe).toEqual(detalhe));
    expect(service.carregarDetalhe).toHaveBeenCalledWith('p-1');
  });

  it('sem processo escolhido não busca', async () => {
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useDetalheProcesso(null), { wrapper });

    expect(result.current.detalhe).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(service.carregarDetalhe).not.toHaveBeenCalled();
  });
});
