import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

interface EmpresasStats {
  total: number;
  ativas: number;
  inativas: number;
}

/**
 * Contadores da tela atual de empresas, independentes dos filtros.
 * Fase 7, C1: contam o cadastro novo (`empresas`); "suspensas" saiu (status inexistente, P5).
 */
export const useEmpresasStats = () => {
  return useQuery({
    queryKey: ['empresas-stats'],
    queryFn: async (): Promise<EmpresasStats> => {
      const { data, error } = await supabase.from('empresas').select('status');
      if (error) {
        console.error('Erro ao buscar estatísticas das empresas:', error.message);
        throw error;
      }
      const status = (data || []).map((e: { status: string }) => e.status);
      return {
        total: status.length,
        ativas: status.filter((s) => s === 'ativo').length,
        inativas: status.filter((s) => s === 'inativo').length,
      };
    },
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};
