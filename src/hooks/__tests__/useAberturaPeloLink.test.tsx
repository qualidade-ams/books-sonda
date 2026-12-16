import { renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useAberturaPeloLink } from '../useAberturaPeloLink';

// Desde a virada (Fase 6, B6) a tela atual é só consulta: os links antigos dela abrem a tela nova
const abrir = (rota: string) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[rota]}>{children}</MemoryRouter>
  );
  return renderHook(
    () => {
      useAberturaPeloLink();
      return useLocation();
    },
    { wrapper }
  );
};

describe('useAberturaPeloLink', () => {
  it('?editar=<id> abre a empresa na tela nova, sem voltar para o link antigo', () => {
    const { result } = abrir('/admin/empresas-clientes?editar=e2');
    expect(result.current.pathname).toBe('/admin/empresas/e2');
    expect(result.current.search).toBe('');
  });

  it('?nova=1 abre a tela nova, onde se cria a empresa', () => {
    const { result } = abrir('/admin/empresas-clientes?nova=1');
    expect(result.current.pathname).toBe('/admin/empresas');
  });

  it('sem parâmetro, fica na tela atual', () => {
    const { result } = abrir('/admin/empresas-clientes');
    expect(result.current.pathname).toBe('/admin/empresas-clientes');
  });
});
