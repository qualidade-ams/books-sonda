/**
 * Fase 6 (B6): a tela atual de Empresas fica só para consulta (Modelagem_Fase6.md, seção 6).
 * Saem Nova empresa, Editar, Excluir e Importar; ficam Visualizar, Exportar e os filtros.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import EmpresasClientes from '../EmpresasClientes';

vi.mock('@/components/admin/LayoutAdmin', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
// Pior caso: quem ainda tem edição na tela atual
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: () => true,
    loading: false,
    error: null,
    retryCount: 0,
    refreshPermissions: vi.fn(),
  }),
}));
const EMPRESA = {
  id: 'e1',
  nome_completo: 'ALFA LTDA',
  nome_abreviado: 'ALFA',
  status: 'ativo',
  email_gestor: 'cs@sonda.com',
  tem_ams: true,
  tipo_book: 'qualidade',
  template_padrao: 'portugues',
  produtos: [{ produto: 'COMEX' }],
  grupos: [],
};
vi.mock('@/hooks/useEmpresas', () => ({
  useEmpresas: () => ({
    empresas: [EMPRESA],
    isLoading: false,
    isCreating: false,
    isUpdating: false,
    isDeleting: false,
    criarEmpresa: vi.fn(),
    atualizarEmpresa: vi.fn(),
    deletarEmpresa: vi.fn(),
    forceRefresh: vi.fn(),
  }),
}));
vi.mock('@/hooks/useGrupos', () => ({ useGrupos: () => ({ grupos: [] }) }));
vi.mock('@/hooks/useEmpresasStats', () => ({
  useEmpresasStats: () => ({ data: { total: 1, ativas: 1, inativas: 0 } }),
}));
vi.mock('@/hooks/useBookTemplates', () => ({
  useBookTemplates: () => ({
    getTemplateById: () => null,
    isDefaultTemplate: () => true,
    bookTemplateOptions: [],
  }),
}));

function TelaNova() {
  const { empresaId } = useParams();
  return <p>tela nova {empresaId ?? 'lista'}</p>;
}

const renderizar = (rota = '/admin/empresas-clientes') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[rota]}>
        <Routes>
          <Route path="/admin/empresas-clientes" element={<EmpresasClientes />} />
          <Route path="/admin/empresas" element={<TelaNova />} />
          <Route path="/admin/empresas/:empresaId" element={<TelaNova />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe('EmpresasClientes (tela atual, só consulta)', () => {
  it('avisa que é só consulta e leva à tela nova', () => {
    renderizar();
    expect(screen.getByText(/Esta tela é só para consulta/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Empresas/ })).toHaveAttribute(
      'href',
      '/admin/empresas'
    );
  });

  it('sem Nova empresa, Importar, Editar e Excluir; ficam Exportar e Visualizar', () => {
    renderizar();
    expect(screen.queryByRole('button', { name: /Nova/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importar/ })).not.toBeInTheDocument();
    expect(screen.queryAllByTitle('Editar')).toHaveLength(0);
    expect(screen.queryAllByTitle('Excluir')).toHaveLength(0);
    expect(screen.getByRole('button', { name: /Exportar/ })).toBeInTheDocument();
    expect(screen.getAllByTitle('Visualizar').length).toBeGreaterThan(0);
  });

  it('sem o contador de suspensas: o status não existe mais (Fase 7, P5)', () => {
    renderizar();
    expect(screen.getByText('Inativas')).toBeInTheDocument();
    expect(screen.queryByText('Suspensas')).not.toBeInTheDocument();
  });

  it('o link antigo ?editar=<id> abre a empresa na tela nova', () => {
    renderizar('/admin/empresas-clientes?editar=e1');
    expect(screen.getByText('tela nova e1')).toBeInTheDocument();
  });
});
