import { render, screen, fireEvent, within } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import FluxosPublico from '../FluxosPublico';
import type { EstruturaPublica, Processo } from '@/types/fluxosProcessos';

// O canvas e as outras abas têm testes próprios
vi.mock('@/components/admin/fluxosProcessos/EditorFluxo', () => ({
  EditorFluxo: ({
    somenteLeitura,
    semAvisoLeitura,
  }: {
    somenteLeitura: boolean;
    semAvisoLeitura?: boolean;
  }) => (
    <div>
      editor do fluxo {somenteLeitura ? 'só leitura' : 'editável'}
      {semAvisoLeitura ? ' sem aviso' : ''}
    </div>
  ),
}));
vi.mock('@/components/admin/fluxosProcessos/MapaMental', () => ({
  MapaMental: () => <div>mapa mental</div>,
  gerarMapaMental: () => ({ id: 'raiz', rotulo: 'Mapa', filhos: [] }),
}));
vi.mock('@/components/admin/fluxosProcessos/Procedimento', () => ({
  Procedimento: () => <div>procedimento</div>,
}));
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
window.matchMedia = ((media: string) => ({
  matches: false,
  media,
  onchange: null,
  addListener: vi.fn(),
  removeListener: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(),
})) as unknown as typeof window.matchMedia;

const TOKEN = '0123456789abcdef0123456789abcdef';
const processo = (id: string, nome: string, versao: string): Processo => ({
  id,
  codigo: '',
  nome,
  grupoId: 'g-sub',
  status: 'publicado',
  versao,
  donoCargoId: 'c1',
  objetivo: '',
  escopo: '',
  gatilho: '',
  indicadores: [],
  regras: [],
  atualizadoEm: '2026-12-08T10:00:00+00:00',
  atualizadoPor: null,
});
const ESTRUTURA: EstruturaPublica = {
  raiz: { id: 'g-raiz', nome: 'Sonda - Sustentação' },
  grupos: [{ id: 'g-sub', nome: '01.1 Processos', filhos: [] }],
  cargos: [{ id: 'c1', nome: 'Coordenador' }],
  processos: [processo('p1', 'Diretor', '1.0'), processo('p2', 'Gerente', '1.2')],
};

let publico: {
  estrutura: EstruturaPublica | null;
  isLoading: boolean;
  indisponivel: boolean;
  error: Error | null;
};
const detalhePedido = vi.fn();
vi.mock('@/hooks/useFluxosProcessos', () => ({
  useProcessosPublicos: () => publico,
  useDetalhePublico: (token: string, id: string | null) => {
    detalhePedido(token, id);
    return {
      detalhe: id ? { versao: '1.0', fluxo: { nodes: [], edges: [] }, mapaMental: null } : null,
      isLoading: false,
      error: null,
    };
  },
}));

const renderizar = () =>
  render(
    <MemoryRouter initialEntries={[`/publico/fluxos/${TOKEN}`]}>
      <Routes>
        <Route path="/publico/fluxos/:token" element={<FluxosPublico />} />
      </Routes>
    </MemoryRouter>
  );

/** O link abre sem processo escolhido: o visitante escolhe na árvore */
const abrirDiretor = () => fireEvent.click(screen.getByRole('button', { name: /Diretor/ }));

describe('FluxosPublico (link público da pasta)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    publico = { estrutura: ESTRUTURA, isLoading: false, indisponivel: false, error: null };
  });

  it('abre sem nenhum processo escolhido e pede para escolher na árvore', () => {
    renderizar();
    expect(screen.getByText('Escolha um processo')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Diretor' })).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(detalhePedido).not.toHaveBeenCalledWith(TOKEN, 'p1');
  });

  it('mostra a pasta, a árvore e abre o processo escolhido em só leitura', () => {
    renderizar();
    abrirDiretor();
    expect(screen.getByRole('heading', { name: 'Sonda - Sustentação' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Diretor/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Diretor' })).toBeInTheDocument();
    expect(screen.getByText('v1.0')).toBeInTheDocument();
    expect(screen.getByText(/Coordenador/)).toBeInTheDocument();
    expect(screen.getByText('editor do fluxo só leitura sem aviso')).toBeInTheDocument();
    expect(detalhePedido).toHaveBeenCalledWith(TOKEN, 'p1');
  });

  it('só tem as abas Fluxo, Mapa mental e Procedimento, sem ações de edição', () => {
    renderizar();
    abrirDiretor();
    const abas = within(screen.getByRole('tablist', { name: 'Seções do processo' }));
    expect(abas.getAllByRole('tab').map((a) => a.textContent)).toEqual([
      'Fluxo',
      'Mapa mental',
      'Procedimento',
    ]);
    expect(
      screen.queryByRole('button', { name: /Exportar|Salvar|Publicar|Nova versão/ })
    ).toBeNull();
  });

  it('trocar de processo na árvore abre o outro com a versão dele', () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Gerente/ }));
    expect(screen.getByRole('heading', { name: 'Gerente' })).toBeInTheDocument();
    expect(screen.getByText('v1.2')).toBeInTheDocument();
    expect(detalhePedido).toHaveBeenLastCalledWith(TOKEN, 'p2');
  });

  it('abas Mapa mental e Procedimento', () => {
    renderizar();
    abrirDiretor();
    fireEvent.click(screen.getByRole('tab', { name: 'Mapa mental' }));
    expect(screen.getByText('mapa mental')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Procedimento' }));
    expect(screen.getByText('procedimento')).toBeInTheDocument();
  });

  it('o nome da pasta fica na faixa do topo com a foto, no estilo do título das telas', () => {
    const { container } = renderizar();
    const titulo = screen.getByRole('heading', { level: 1, name: 'Sonda - Sustentação' });
    expect(container.querySelector('.ds-faixa-topo')).toContainElement(titulo);
    expect(within(titulo).getByText('Sonda')).toHaveClass('bg-clip-text');
    expect(container.querySelector('.ds-faixa-topo')).toContainElement(
      screen.getByRole('button', { name: /Modo (claro|escuro)/ })
    );
  });

  it('alterna entre modo claro e escuro e lembra a escolha', () => {
    localStorage.removeItem('theme');
    document.documentElement.classList.remove('dark');
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Modo escuro' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Modo claro' }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('theme')).toBe('light');
  });

  it('a página inteira usa os tokens do design system (fundo no claro e no escuro)', () => {
    const { container } = renderizar();
    expect(container.firstElementChild).toHaveAttribute('data-ds', 'v2');
  });

  it('link inexistente ou desativado avisa que está indisponível', () => {
    publico = { estrutura: null, isLoading: false, indisponivel: true, error: null };
    renderizar();
    expect(screen.getByText('Link indisponível')).toBeInTheDocument();
  });

  it('pasta sem processo publicado', () => {
    publico = {
      ...publico,
      estrutura: { ...ESTRUTURA, processos: [] },
    };
    renderizar();
    expect(screen.getByText('Nenhum processo publicado')).toBeInTheDocument();
  });

  it('erro ao carregar', () => {
    publico = {
      estrutura: null,
      isLoading: false,
      indisponivel: false,
      error: new Error('falhou'),
    };
    renderizar();
    expect(screen.getByText(/Não foi possível carregar/)).toBeInTheDocument();
  });
});
