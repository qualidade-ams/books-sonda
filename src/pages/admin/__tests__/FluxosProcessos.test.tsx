import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import FluxosProcessos from '../FluxosProcessos';
import type { DetalheProcesso, GrupoArvore, Processo } from '@/types/fluxosProcessos';

vi.mock('@/hooks/useAtualizarAoAbrir', () => ({ useAtualizarAoAbrir: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (chave: string) => chave, i18n: { language: 'pt-BR' } }),
}));
vi.mock('@/components/admin/LayoutAdmin', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
// O canvas e as outras abas têm testes próprios
vi.mock('@/components/admin/fluxosProcessos/EditorFluxo', () => ({
  EditorFluxo: () => <div>editor do fluxo</div>,
}));
vi.mock('@/components/admin/fluxosProcessos/Procedimento', () => ({
  Procedimento: () => <div>procedimento</div>,
}));
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
// Tela de desktop e "menos movimento": os indicadores mostram o valor sem animar
window.matchMedia = ((media: string) => ({
  matches: true,
  media,
  onchange: null,
  addListener: vi.fn(),
  removeListener: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(),
})) as unknown as typeof window.matchMedia;

const GRUPOS = [{ id: 'g1', nome: 'Sonda - Sustentação', filhos: [] }] as GrupoArvore[];
const processo = (id: string, nome: string, status: Processo['status']): Processo =>
  ({
    id,
    codigo: '',
    nome,
    grupoId: 'g1',
    status,
    versao: status === 'publicado' ? '1.0' : '0.1',
    donoCargoId: '',
    objetivo: '',
    escopo: '',
    gatilho: '',
    indicadores: [],
    regras: [],
    atualizadoEm: '2026-12-08T10:00:00+00:00',
    atualizadoPor: null,
  }) as Processo;
const PROCESSOS = [
  processo('p1', 'Diretor', 'publicado'),
  processo('p2', 'Gerente', 'publicado'),
  processo('p3', 'Coordenador', 'rascunho'),
];
const DETALHE: DetalheProcesso = {
  fluxo: { nodes: [], edges: [] },
  mapaMental: null,
  versoes: [
    {
      versao: '1.0',
      status: 'publicado',
      autor: 'Carga',
      data: '2026-12-08T10:00:00+00:00',
      observacao: 'Importado do ARPO',
    },
  ],
  atualizadoEm: '2026-12-08T10:00:00+00:00',
};

let detalheAtual = DETALHE;

const hook = {
  grupos: GRUPOS,
  cargos: [],
  processos: PROCESSOS,
  isLoading: false,
  error: null as Error | null,
  recarregar: vi.fn(),
  criar: vi.fn(),
  isCriando: false,
  salvar: vi.fn(),
  isSalvando: false,
  mudarStatus: vi.fn(),
  isMudandoStatus: false,
};
const TOKEN = '0123456789abcdef0123456789abcdef';
const links = {
  links: new Map([['g1', { grupoId: 'g1', token: TOKEN, ativo: true }]]),
  alterar: vi.fn().mockResolvedValue(undefined),
  isAlterando: false,
};
vi.mock('@/hooks/useFluxosProcessos', () => ({
  CHAVE_FLUXOS_PROCESSOS: 'fluxos-processos',
  useFluxosProcessos: () => hook,
  useLinksPublicos: () => links,
  useDetalheProcesso: (id: string | null) => ({
    detalhe: id ? detalheAtual : null,
    isLoading: false,
    error: null,
  }),
}));
let permissoes: string[] = [];
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (tela: string, nivel: string) => permissoes.includes(`${tela}:${nivel}`),
  }),
}));

const renderizar = () =>
  render(
    <TooltipProvider>
      <FluxosProcessos />
    </TooltipProvider>
  );

describe('FluxosProcessos (design system novo)', () => {
  beforeEach(() => {
    permissoes = ['fluxos_processos:edit'];
    hook.isLoading = false;
    hook.error = null;
    detalheAtual = DETALHE;
  });

  it('usa a raiz do design system novo, com o título na faixa do topo', () => {
    const { container } = renderizar();
    expect(container.querySelector('[data-ds="v2"]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fluxos de Processos');
  });

  it('mostra os indicadores de processos por status', async () => {
    renderizar();
    const publicados = screen.getByText('Publicados').closest('div')!;
    await waitFor(() => expect(publicados).toHaveTextContent('Publicados2'));
    expect(screen.getByText('Processos mapeados')).toBeInTheDocument();
    expect(screen.getByText('Em revisão')).toBeInTheDocument();
    expect(screen.getByText('Rascunhos')).toBeInTheDocument();
  });

  it('abre o primeiro processo com as seções em abas do design system novo', () => {
    renderizar();
    expect(screen.getByRole('heading', { level: 2, name: 'Diretor' })).toBeInTheDocument();
    const abas = screen.getByRole('tablist', { name: 'Seções do processo' });
    expect(within(abas).getByRole('tab', { name: 'Fluxo' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByText('editor do fluxo')).toBeInTheDocument();
  });

  it('mostra o histórico na aba Versões', () => {
    renderizar();
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' }));
    const tabela = screen.getByRole('table', { name: 'Versões do processo' });
    expect(within(tabela).getByText('v1.0')).toBeInTheDocument();
    expect(within(tabela).getByText('Importado do ARPO')).toBeInTheDocument();
  });

  it('abre outro processo pela árvore', () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Gerente/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'Gerente' })).toBeInTheDocument();
  });

  it('sem permissão de edição, não mostra Novo processo', () => {
    permissoes = ['fluxos_processos:view'];
    renderizar();
    expect(screen.queryByRole('button', { name: /Novo processo/i })).toBeNull();
  });

  it('pasta principal tem o link público; quem só visualiza vê e copia, sem alterar', () => {
    permissoes = ['fluxos_processos:view'];
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Link público de Sonda - Sustentação' }));
    const dialogo = screen.getByRole('dialog', { name: /Link público · Sonda - Sustentação/ });
    expect(within(dialogo).getByLabelText('Link público')).toHaveValue(
      `${window.location.origin}/publico/fluxos/${TOKEN}`
    );
    expect(within(dialogo).queryByRole('button', { name: 'Desativar link' })).toBeNull();
  });

  it('quem edita desativa o link da pasta', () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Link público de Sonda - Sustentação' }));
    fireEvent.click(screen.getByRole('button', { name: 'Desativar link' }));
    expect(links.alterar).toHaveBeenCalledWith('g1', 'desativar');
  });

  it('rascunho é publicado direto, sem enviar para revisão, depois de confirmar', async () => {
    hook.mudarStatus.mockResolvedValue(undefined);
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Coordenador/ }));
    expect(screen.queryByRole('button', { name: /Enviar para revisão/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    const confirmacao = await screen.findByRole('alertdialog');
    expect(within(confirmacao).getByText(/link público/)).toBeInTheDocument();
    expect(hook.mudarStatus).not.toHaveBeenCalled();

    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Publicar' }));
    await waitFor(() => expect(hook.mudarStatus).toHaveBeenCalledWith('p3', 'publicar'));
  });

  it('rascunho de nova versão tem um só Descartar, que volta à última publicada depois de confirmar', async () => {
    hook.mudarStatus.mockReset().mockResolvedValue(undefined);
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Coordenador/ }));

    expect(screen.getAllByRole('button', { name: /Descartar/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    const confirmacao = await screen.findByRole('alertdialog');
    expect(within(confirmacao).getByText(/v1\.0/)).toBeInTheDocument();
    expect(hook.mudarStatus).not.toHaveBeenCalled();

    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(hook.mudarStatus).toHaveBeenCalledWith('p3', 'descartar_versao'));
  });

  it('rascunho que nunca foi publicado, sem alterações, não tem Descartar', () => {
    detalheAtual = {
      ...DETALHE,
      versoes: [{ ...DETALHE.versoes[0], versao: '0.1', status: 'rascunho' }],
    };
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Coordenador/ }));
    expect(screen.getByRole('button', { name: 'Publicar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Descartar/ })).toBeNull();
  });

  it('com erro ao carregar, avisa e permite tentar de novo', () => {
    hook.error = new Error('falhou');
    renderizar();
    expect(screen.getByText('Erro ao carregar os processos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(hook.recarregar).toHaveBeenCalled();
  });
});
