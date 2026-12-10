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

const GRUPOS = [
  {
    id: 'g1',
    nome: 'Sonda - Sustentação',
    filhos: [{ id: 'g2', nome: 'Financeiro', filhos: [] }],
  },
] as GrupoArvore[];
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
  mover: vi.fn(),
  isMovendo: false,
  reordenar: vi.fn(),
  renomearPasta: vi.fn(),
  criarPasta: vi.fn(),
  transformarEmPasta: vi.fn(),
  alterarCodigo: vi.fn(),
  isAlterandoCodigo: false,
  reordenarPastas: vi.fn(),
  isTransformando: false,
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
    hook.processos = PROCESSOS;
    hook.grupos = GRUPOS;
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

  it('Novo processo abre na pasta selecionada na árvore, inclusive as do topo', async () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Financeiro' }));
    fireEvent.click(screen.getByRole('button', { name: /Novo processo/ }));
    let dialogo = await screen.findByRole('dialog', { name: 'Novo processo' });
    // O botão do Select tem todas as opções; só a escolhida fica visível
    const grupo = within(dialogo).getByLabelText('Grupo');
    const escolhida = () => grupo.querySelector('span:not([aria-hidden="true"])');
    expect(escolhida()).toHaveTextContent(/^Financeiro$/);
    // Todas as pastas alinhadas, sem recuo de árvore
    expect(Array.from(grupo.querySelectorAll('span')).map((s) => s.textContent)).toEqual([
      'Selecione o grupo',
      'Sonda - Sustentação',
      'Financeiro',
    ]);
    fireEvent.keyDown(dialogo, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Pasta do topo (que tem subpastas) também é destino
    fireEvent.click(screen.getByRole('button', { name: 'Sonda - Sustentação' }));
    fireEvent.click(screen.getByRole('button', { name: /Novo processo/ }));
    dialogo = await screen.findByRole('dialog', { name: 'Novo processo' });
    expect(
      within(dialogo).getByLabelText('Grupo').querySelector('span:not([aria-hidden="true"])')
    ).toHaveTextContent(/^Sonda - Sustentação$/);
  });

  it('arrastar um processo para outra pasta move o processo', async () => {
    hook.mover.mockResolvedValue(undefined);
    renderizar();
    const dados: Record<string, string> = {};
    const dt = {
      setData: (tipo: string, valor: string) => (dados[tipo] = valor),
      getData: (tipo: string) => dados[tipo] ?? '',
      get types() {
        return Object.keys(dados);
      },
    };
    fireEvent.dragStart(screen.getByRole('button', { name: /Coordenador/ }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: 'Financeiro' }), { dataTransfer: dt });
    await waitFor(() => expect(hook.mover).toHaveBeenCalledWith('p3', 'g2'));
  });

  it('Novo processo não deixa repetir o código de outro processo', async () => {
    hook.processos = [PROCESSOS[0], PROCESSOS[1], { ...PROCESSOS[2], codigo: 'RG' }];
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Novo processo/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Novo processo' });
    fireEvent.change(within(dialogo).getByLabelText(/Código/), { target: { value: ' rg ' } });
    fireEvent.change(within(dialogo).getByLabelText(/Nome/), { target: { value: 'Outro' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar processo' }));
    expect(
      within(dialogo).getByText('Já existe um processo com o código "RG". Use outro código.')
    ).toBeInTheDocument();
    expect(hook.criar).not.toHaveBeenCalled();
  });

  it('renomeia a pasta pela árvore', async () => {
    hook.renomearPasta.mockResolvedValue(undefined);
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Financeiro' }));
    const campo = screen.getByRole('textbox', { name: 'Nome da pasta' });
    fireEvent.change(campo, { target: { value: 'Financeiro e Fiscal' } });
    fireEvent.keyDown(campo, { key: 'Enter' });
    await waitFor(() =>
      expect(hook.renomearPasta).toHaveBeenCalledWith('g2', 'Financeiro e Fiscal')
    );
  });

  it('ordena a pasta de A a Z', async () => {
    hook.reordenar.mockResolvedValue(undefined);
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Ordenar Sonda - Sustentação de A a Z' }));
    await waitFor(() => expect(hook.reordenar).toHaveBeenCalledWith('g1', ['p3', 'p1', 'p2']));
  });

  it('soltar sobre um processo de outra pasta move e põe antes dele', async () => {
    hook.processos = [PROCESSOS[0], PROCESSOS[1], { ...PROCESSOS[2], grupoId: 'g2' }];
    hook.mover.mockResolvedValue(undefined);
    hook.reordenar.mockResolvedValue(undefined);
    renderizar();
    const dados: Record<string, string> = {};
    const dt = {
      setData: (tipo: string, valor: string) => (dados[tipo] = valor),
      getData: (tipo: string) => dados[tipo] ?? '',
      get types() {
        return Object.keys(dados);
      },
    };
    fireEvent.dragStart(screen.getByRole('button', { name: /Gerente/ }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: /Coordenador/ }), { dataTransfer: dt });
    await waitFor(() => expect(hook.reordenar).toHaveBeenCalledWith('g2', ['p2', 'p3']));
    expect(hook.mover).toHaveBeenCalledWith('p2', 'g2');
  });

  it('cria uma pasta pela árvore', async () => {
    hook.criarPasta.mockResolvedValue('g-nova');
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Nova pasta em Financeiro' }));
    const campo = screen.getByRole('textbox', { name: 'Nome da nova pasta' });
    fireEvent.change(campo, { target: { value: 'Chamados' } });
    fireEvent.keyDown(campo, { key: 'Enter' });
    await waitFor(() => expect(hook.criarPasta).toHaveBeenCalledWith('g2', 'Chamados'));
  });

  it('dois cliques no processo abrem a edição, que grava o novo nome', async () => {
    hook.processos = [PROCESSOS[0], PROCESSOS[1], { ...PROCESSOS[2], codigo: '2.3' }];
    hook.salvar.mockResolvedValue('2026-12-10T10:00:00+00:00');
    renderizar();
    fireEvent.doubleClick(screen.getByRole('button', { name: /Coordenador/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar processo' });
    fireEvent.change(within(dialogo).getByLabelText(/Nome/), {
      target: { value: 'Coordenador de Serviços' },
    });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(hook.salvar).toHaveBeenCalledWith(
        'p3',
        expect.objectContaining({
          dados: expect.objectContaining({ codigo: '2.3', nome: 'Coordenador de Serviços' }),
        })
      )
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('rascunho que nunca foi publicado vira pasta pela edição', async () => {
    hook.transformarEmPasta.mockResolvedValue('g-nova');
    renderizar();
    fireEvent.doubleClick(screen.getByRole('button', { name: /Coordenador/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar processo' });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Transformar em pasta' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, transformar' }));
    await waitFor(() => expect(hook.transformarEmPasta).toHaveBeenCalledWith('p3'));
  });

  it('publicado muda o código pela edição, sem nova versão', async () => {
    hook.alterarCodigo.mockResolvedValue(undefined);
    hook.salvar.mockClear();
    renderizar();
    fireEvent.doubleClick(screen.getByRole('button', { name: /Gerente/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar processo' });
    expect(within(dialogo).getByLabelText(/Nome/)).toBeDisabled();
    fireEvent.change(within(dialogo).getByLabelText(/Código/), { target: { value: '2.7' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(hook.alterarCodigo).toHaveBeenCalledWith('p2', '2.7'));
    expect(hook.salvar).not.toHaveBeenCalled();
  });

  it('arrastar uma pasta para antes de outra do mesmo nível muda a ordem', async () => {
    hook.grupos = [
      {
        id: 'g1',
        nome: 'Sonda - Sustentação',
        filhos: [
          { id: 'g2', nome: 'Financeiro', filhos: [] },
          { id: 'g3', nome: 'Fiscal', filhos: [] },
        ],
      },
    ] as GrupoArvore[];
    hook.reordenarPastas.mockResolvedValue(undefined);
    renderizar();
    const dados: Record<string, string> = {};
    const dt = {
      setData: (tipo: string, valor: string) => (dados[tipo] = valor),
      getData: (tipo: string) => dados[tipo] ?? '',
      get types() {
        return Object.keys(dados);
      },
    };
    fireEvent.dragStart(screen.getByRole('button', { name: 'Fiscal' }), { dataTransfer: dt });
    fireEvent.drop(screen.getByRole('button', { name: 'Financeiro' }), { dataTransfer: dt });
    await waitFor(() => expect(hook.reordenarPastas).toHaveBeenCalledWith(['g3', 'g2']));
  });

  it('publicado não vira pasta', async () => {
    renderizar();
    fireEvent.doubleClick(screen.getByRole('button', { name: /Gerente/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar processo' });
    expect(within(dialogo).queryByRole('button', { name: 'Transformar em pasta' })).toBeNull();
  });

  it('com erro ao carregar, avisa e permite tentar de novo', () => {
    hook.error = new Error('falhou');
    renderizar();
    expect(screen.getByText('Erro ao carregar os processos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(hook.recarregar).toHaveBeenCalled();
  });
});
