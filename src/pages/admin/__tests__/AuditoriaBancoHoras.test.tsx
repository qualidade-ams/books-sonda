/**
 * Auditoria do banco de horas (tela antiga): o filtro de empresa mostra o nome da empresa.
 * Antes lia `empresa.nome`, campo que não existe na lista compartilhada, e as opções saíam
 * em branco (achado no levantamento da Fase 7, C1).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/components/admin/LayoutAdmin', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/ui/select', () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => (
    <div data-testid={`opcao-${value}`}>{children}</div>
  ),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useEmpresas', () => ({
  useEmpresas: () => ({
    empresas: [
      { id: 'e1', nome_abreviado: 'ALFA', nome_completo: 'Empresa Alfa Ltda' },
      { id: 'e2', nome_abreviado: '', nome_completo: 'Empresa Beta Ltda' },
    ],
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useBancoHorasAuditLog', () => ({
  useBancoHorasAuditLog: () => ({
    data: { logs: [], totalCount: 0, totalPages: 0 },
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAcoesDisponiveis: () => ({ data: [], isLoading: false }),
  formatarAcao: (a: string) => a,
  getCorAcao: () => '',
}));

import AuditoriaBancoHoras from '../AuditoriaBancoHoras';

describe('AuditoriaBancoHoras: filtro de empresa', () => {
  it('mostra o nome abreviado da empresa, ou o completo quando não há abreviado', () => {
    render(<AuditoriaBancoHoras />);
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }));

    expect(screen.getByTestId('opcao-e1')).toHaveTextContent('ALFA');
    expect(screen.getByTestId('opcao-e2')).toHaveTextContent('Empresa Beta Ltda');
  });
});
