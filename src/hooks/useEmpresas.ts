import { useQuery } from '@tanstack/react-query';
import { empresasClientesService } from '@/services/empresasClientesService';
import { clientBooksCacheService } from '@/services/clientBooksCache';
import type { EmpresaClienteCompleta, EmpresaFiltros } from '@/types/clientBooks';

/** Mesma referência enquanto carrega: telas usam a lista em dependências de efeito */
const SEM_EMPRESAS: EmpresaClienteCompleta[] = [];

/**
 * Lista compartilhada de empresas (filtros e selects de ~20 telas), só leitura.
 *
 * Fase 7, C1: a lista vem do cadastro novo pelo service, no formato antigo. As escritas do
 * cadastro antigo e a paginação, sem tela que as chamasse, saíram (P9); o cadastro de
 * empresas é a tela nova (`useEmpresasCadastro`).
 */
export const useEmpresas = (filtros?: EmpresaFiltros) => {
  const temFiltro = !!(
    filtros &&
    (filtros.busca?.trim() ||
      (filtros.produtos && filtros.produtos.length > 0) ||
      (filtros.status && filtros.status.length > 0) ||
      filtros.temAms !== undefined ||
      filtros.emProjeto !== undefined)
  );

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [
      'empresas',
      filtros?.busca || '',
      filtros?.status || [],
      filtros?.produtos || [],
      filtros?.temAms,
      filtros?.emProjeto,
    ],
    queryFn: async (): Promise<EmpresaClienteCompleta[]> => {
      // A lista completa (sem filtro) é compartilhada pelo cache do Client Books
      if (!temFiltro) {
        const emCache = await clientBooksCacheService.getTodasEmpresas();
        if (emCache) return emCache;
      }

      const empresas = await empresasClientesService.listarEmpresas(filtros);

      if (!temFiltro) {
        await clientBooksCacheService.cacheTodasEmpresas(empresas);
      }
      return empresas;
    },
    staleTime: temFiltro ? 0 : 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnMount: true,
  });

  return {
    empresas: data ?? SEM_EMPRESAS,
    isLoading,
    error,
    refetch,
  };
};
