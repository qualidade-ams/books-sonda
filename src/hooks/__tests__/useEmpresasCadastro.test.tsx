import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  useConferenciaSincronizacao,
  useCriarEmpresa,
  useEmpresaCadastro,
  useEmpresasCadastro,
  useImportarEmpresas,
} from '../useEmpresasCadastro';
import { empresasService } from '@/services/empresasService';

const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
    i18n: { language: 'pt-BR' },
  }),
}));

vi.mock('@/services/empresasService', async (original) => ({
  ...(await original<typeof import('@/services/empresasService')>()),
  empresasService: {
    listar: vi.fn(),
    carregar: vi.fn(),
    salvarSolucoes: vi.fn(),
    salvarInformacoes: vi.fn(),
    salvarPeriodoSolucao: vi.fn(),
    salvarEmpresa: vi.fn(),
    alterarStatus: vi.fn(),
    conferirSincronizacao: vi.fn(),
    importar: vi.fn(),
  },
}));

const service = empresasService as unknown as Record<string, ReturnType<typeof vi.fn>>;

function criarWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('useEmpresasCadastro', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.listar.mockResolvedValue([
      { id: 'e1', status: 'ativo', pendencias: ['ramo'] },
      { id: 'e2', status: 'inativo', pendencias: [] },
    ]);
  });

  it('carrega a lista com os totais', async () => {
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useEmpresasCadastro(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.empresas).toHaveLength(2);
    expect(result.current.totais).toEqual({ total: 2, ativas: 1, inativas: 1, pendentes: 1 });
  });

  it('expõe o erro de carregamento', async () => {
    service.listar.mockRejectedValue(new Error('Falha ao carregar as empresas: sem rede'));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useEmpresasCadastro(), { wrapper });

    await waitFor(() =>
      expect(result.current.error?.message).toBe('Falha ao carregar as empresas: sem rede')
    );
  });
});

describe('useEmpresaCadastro', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.carregar.mockResolvedValue({ id: 'e1', nomeAbreviado: 'EMPRESA ALFA' });
  });

  it('não carrega sem id', () => {
    const { wrapper } = criarWrapper();
    renderHook(() => useEmpresaCadastro(undefined), { wrapper });
    expect(service.carregar).not.toHaveBeenCalled();
  });

  it('carrega o detalhe', async () => {
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

    await waitFor(() => expect(result.current.empresa?.nomeAbreviado).toBe('EMPRESA ALFA'));
    expect(service.carregar).toHaveBeenCalledWith('e1');
  });

  it('recarregar atualiza empresa e lista (ex.: depois de enviar anexos)', async () => {
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

    await act(() => result.current.recarregar());

    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
  });

  it('salvar AMS e projetos recarrega empresa e lista, e avisa', async () => {
    service.salvarSolucoes.mockResolvedValue(undefined);
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });
    const solucoes = [{ id: 'es1', temAms: true, emProjeto: false, justificativaProjeto: null }];

    await act(() => result.current.salvarSolucoes(solucoes));

    expect(service.salvarSolucoes).toHaveBeenCalledWith(solucoes);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledWith({ title: 'avisos.empresas.amsSalvos' });
  });

  it('salvar informações grava pela empresa aberta e avisa', async () => {
    service.salvarInformacoes.mockResolvedValue(undefined);
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });
    const input = { idAranda: null, organizacoes: ['ALFA'], informacoes: {} as any };

    await act(() => result.current.salvarInformacoes(input));

    expect(service.salvarInformacoes).toHaveBeenCalledWith('e1', input);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledWith({ title: 'avisos.empresas.informacoesSalvas' });
  });

  it('salvar o período de uma solução grava, recarrega e avisa', async () => {
    service.salvarPeriodoSolucao.mockResolvedValue(undefined);
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });
    const original = { id: 'es1', dataCancelamento: '2025-06-30' } as any;
    const alteracao = { dataInicio: '2024-01-01', dataCancelamento: '2025-05-31', motivo: null };

    await act(() => result.current.salvarPeriodoSolucao({ original, alteracao }));

    expect(service.salvarPeriodoSolucao).toHaveBeenCalledWith(original, alteracao);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledWith({ title: 'avisos.empresas.periodoSalvo' });
  });

  it('erro ao salvar o período avisa com a mensagem', async () => {
    service.salvarPeriodoSolucao.mockRejectedValue(
      new Error('A data de cancelamento não pode ser futura.')
    );
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

    await act(() =>
      result.current
        .salvarPeriodoSolucao({ original: {} as any, alteracao: {} as any })
        .catch(() => undefined)
    );

    expect(toast).toHaveBeenCalledWith({
      title: 'avisos.empresas.erroPeriodo',
      description: 'A data de cancelamento não pode ser futura.',
      variant: 'destructive',
    });
  });

  it('erro ao salvar recarrega (parte pode ter sido gravada) e avisa', async () => {
    service.salvarInformacoes.mockRejectedValue(
      new Error('A organização EMPRESA BETA LTDA já pertence à EMPRESA BETA.')
    );
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

    await act(() =>
      result.current
        .salvarInformacoes({ idAranda: null, organizacoes: [], informacoes: {} as any })
        .catch(() => undefined)
    );

    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledWith({
      title: 'avisos.empresas.erroInformacoes',
      description: 'A organização EMPRESA BETA LTDA já pertence à EMPRESA BETA.',
      variant: 'destructive',
    });
  });

  it('salvar a empresa grava pela empresa aberta, recarrega e avisa', async () => {
    service.salvarEmpresa.mockResolvedValue('e1');
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });
    const input = { dados: { observacao: 'x' } };

    await act(() => result.current.salvarEmpresa(input));

    expect(service.salvarEmpresa).toHaveBeenCalledWith('e1', input);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledWith({ title: 'avisos.empresas.empresaSalva' });
  });

  it('erro ao salvar a empresa avisa com a mensagem', async () => {
    service.salvarEmpresa.mockRejectedValue(
      new Error('Já existe uma empresa com o nome abreviado "ALFA".')
    );
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

    await act(() => result.current.salvarEmpresa({ dados: {} }).catch(() => undefined));

    expect(toast).toHaveBeenCalledWith({
      title: 'avisos.empresas.erroSalvarEmpresa',
      description: 'Já existe uma empresa com o nome abreviado "ALFA".',
      variant: 'destructive',
    });
  });

  it.each([
    ['inativo', 'Contrato encerrado', 'avisos.empresas.empresaInativada'],
    ['ativo', null, 'avisos.empresas.empresaReativada'],
  ] as const)(
    'mudar o status para %s grava, recarrega e avisa',
    async (status, justificativa, aviso) => {
      service.alterarStatus.mockResolvedValue(undefined);
      const { wrapper, client } = criarWrapper();
      const invalidar = vi.spyOn(client, 'invalidateQueries');
      const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

      await act(() => result.current.alterarStatus({ status, justificativa }));

      expect(service.alterarStatus).toHaveBeenCalledWith('e1', status, justificativa);
      expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
      expect(toast).toHaveBeenCalledWith({ title: aviso });
    }
  );

  it('erro ao mudar o status avisa', async () => {
    service.alterarStatus.mockRejectedValue(new Error('Informe a justificativa da inativação.'));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useEmpresaCadastro('e1'), { wrapper });

    await act(() =>
      result.current.alterarStatus({ status: 'inativo', justificativa: '' }).catch(() => undefined)
    );

    expect(toast).toHaveBeenCalledWith({
      title: 'avisos.empresas.erroStatus',
      description: 'Informe a justificativa da inativação.',
      variant: 'destructive',
    });
  });
});

describe('useCriarEmpresa', () => {
  beforeEach(() => vi.clearAllMocks());

  it('cria, devolve o id, recarrega a lista e avisa', async () => {
    service.salvarEmpresa.mockResolvedValue('nova');
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useCriarEmpresa(), { wrapper });
    const input = {
      dados: { nomeCompleto: 'NOVA LTDA', nomeAbreviado: 'NOVA', emailCs: 'cs@x.com' },
    };

    let id: string | undefined;
    await act(async () => {
      id = await result.current.criar(input);
    });

    expect(id).toBe('nova');
    expect(service.salvarEmpresa).toHaveBeenCalledWith(null, input);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledWith({ title: 'avisos.empresas.empresaCriada' });
  });

  it('erro ao criar avisa', async () => {
    service.salvarEmpresa.mockRejectedValue(new Error('Informe o e-mail do Customer Success.'));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useCriarEmpresa(), { wrapper });

    await act(() => result.current.criar({ dados: {} }).catch(() => undefined));

    expect(toast).toHaveBeenCalledWith({
      title: 'avisos.empresas.erroCriarEmpresa',
      description: 'Informe o e-mail do Customer Success.',
      variant: 'destructive',
    });
  });
});

describe('useImportarEmpresas', () => {
  beforeEach(() => vi.clearAllMocks());
  const itens = [
    { empresaId: 'e1', nome: 'ALFA', input: { dados: { observacao: 'x' } } },
    { empresaId: null, nome: 'NOVA', input: { dados: { nomeAbreviado: 'NOVA' } } },
  ];

  it('grava as linhas, recarrega e dá um aviso só', async () => {
    service.importar.mockResolvedValue(undefined);
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useImportarEmpresas(), { wrapper });

    await act(() => result.current.importar(itens));

    expect(service.importar).toHaveBeenCalledWith(itens);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ title: 'avisos.empresas.importadas.varios {"n":2}' });
  });

  it('erro avisa e recarrega (as anteriores ficam gravadas)', async () => {
    service.importar.mockRejectedValue(new Error('NOVA: sem permissão'));
    const { wrapper, client } = criarWrapper();
    const invalidar = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useImportarEmpresas(), { wrapper });

    await act(() => result.current.importar(itens).catch(() => undefined));

    expect(toast).toHaveBeenCalledWith({
      title: 'avisos.empresas.erroImportar',
      description: 'NOVA: sem permissão',
      variant: 'destructive',
    });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['empresas-cadastro'] });
  });
});

describe('useConferenciaSincronizacao', () => {
  beforeEach(() => vi.clearAllMocks());

  it('traz as divergências entre o cadastro novo e o atual', async () => {
    const divergencias = [
      {
        empresaId: 'e1',
        nomeAbreviado: 'ALFA',
        campo: 'email_gestor',
        valorNovo: 'a',
        valorAtual: 'b',
      },
    ];
    service.conferirSincronizacao.mockResolvedValue(divergencias);
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useConferenciaSincronizacao(), { wrapper });

    await waitFor(() => expect(result.current.divergencias).toEqual(divergencias));
  });

  it('sem resposta ainda, a lista fica vazia', () => {
    service.conferirSincronizacao.mockReturnValue(new Promise(() => undefined));
    const { wrapper } = criarWrapper();
    const { result } = renderHook(() => useConferenciaSincronizacao(), { wrapper });
    expect(result.current.divergencias).toEqual([]);
  });
});
