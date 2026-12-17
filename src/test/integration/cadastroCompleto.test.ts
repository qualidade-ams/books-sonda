import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clientesService } from '@/services/clientesService';
import { gruposResponsaveisService } from '@/services/gruposResponsaveisService';
import { supabase } from '@/integrations/supabase/client';
import type { ClienteFormData } from '@/types/clientBooks';

// Mock do Supabase para testes de integração
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => ({
      insert: vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn(),
        })),
      })),
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(),
          order: vi.fn(),
        })),
        order: vi.fn(),
        neq: vi.fn(),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(),
      })),
      upsert: vi.fn(),
    })),
  },
}));

describe('Testes de Integração - Cadastro Completo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Fluxo completo de cadastro de empresa com clientes', () => {
    it('deve falhar ao criar cliente se empresa não existir', async () => {
      const clienteData: ClienteFormData = {
        nomeCompleto: 'João Silva',
        email: 'joao.silva@empresa.com',
        funcao: 'Gerente',
        empresaId: 'empresa-inexistente',
        status: 'ativo',
        principalContato: false,
      };

      // Mock para empresa não encontrada
      const mockEmpresaQuery = {
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: null,
            error: { message: 'Not found' },
          }),
        }),
      };

      (supabase.from as any).mockReturnValue({
        select: vi.fn().mockReturnValue(mockEmpresaQuery),
      });

      await expect(clientesService.criarCliente(clienteData)).rejects.toThrow(
        'Empresa não encontrada'
      );
    });
  });

  describe('Fluxo de atualização com validações cruzadas', () => {
    it('deve validar integridade ao tentar deletar grupo associado a empresa', async () => {
      const grupoId = 'grupo-1';

      // Mock para verificar associações do grupo
      const mockAssociacaoQuery = {
        eq: vi.fn().mockResolvedValue({
          data: [{ empresa_id: 'empresa-1' }],
          error: null,
        }),
      };

      (supabase.from as any).mockReturnValue({
        select: vi.fn().mockReturnValue(mockAssociacaoQuery),
      });

      await expect(gruposResponsaveisService.deletarGrupo(grupoId)).rejects.toThrow(
        'Não é possível deletar grupo associado a empresas'
      );
    });
  });
});
