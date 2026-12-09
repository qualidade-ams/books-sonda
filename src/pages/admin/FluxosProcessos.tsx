// Fluxos de Processos: desenho BPMN, mapa mental, procedimento e versões de cada processo.
// Design System v2 (pedido de 08/12/2026): faixa do topo, indicadores, árvore à esquerda e o
// processo à direita, como nas telas novas.
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  CopyPlus,
  Download,
  FileText,
  Image,
  Link2,
  Link2Off,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Send,
  Undo2,
  Workflow,
} from 'lucide-react';
import AdminLayout from '@/components/admin/LayoutAdmin';
import {
  ArvoreProcessos,
  caminhoDoGrupo,
  gruposFolha,
} from '@/components/admin/fluxosProcessos/ArvoreProcessos';
import { EditorFluxo } from '@/components/admin/fluxosProcessos/EditorFluxo';
import {
  baixarDataUrl,
  documentoDiagrama,
  documentoProcedimento,
  nomeArquivoProcesso,
} from '@/components/admin/fluxosProcessos/exportacao';
import { LinkPublicoDialog } from '@/components/admin/fluxosProcessos/LinkPublicoDialog';
import { gerarMapaMental, MapaMental } from '@/components/admin/fluxosProcessos/MapaMental';
import { Procedimento } from '@/components/admin/fluxosProcessos/Procedimento';
import { BADGE_STATUS, formatarData, nomeCargo } from '@/components/admin/fluxosProcessos/utils';
import { Button } from '@/components/ds/Button';
import { Callout } from '@/components/ds/Callout';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { DsPage } from '@/components/ds/DsPage';
import { EmptyState } from '@/components/ds/EmptyState';
import { FaixaPagina } from '@/components/ds/FaixaPagina';
import { Indicador, Rotulo, TituloFaixa } from '@/components/ds/Formulario';
import { SegmentedTabs } from '@/components/ds/SegmentedTabs';
import { Select } from '@/components/ds/Select';
import { StatusBadge } from '@/components/ds/StatusBadge';
import { atraso } from '@/components/ds/Visual';
import { botaoPrimarioTopo, campo, itemMenu } from '@/components/ds/estilos';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAtualizarAoAbrir } from '@/hooks/useAtualizarAoAbrir';
import {
  CHAVE_FLUXOS_PROCESSOS,
  useDetalheProcesso,
  useFluxosProcessos,
  useLinksPublicos,
} from '@/hooks/useFluxosProcessos';
import { usePermissions } from '@/hooks/usePermissions';
import { useRascunhoProcesso } from '@/hooks/useRascunhoProcesso';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import type {
  AcaoStatusProcesso,
  GrupoArvore,
  NoMapa,
  StatusProcesso,
} from '@/types/fluxosProcessos';

const NOVO_VAZIO = { codigo: '', nome: '', grupoId: '', donoCargoId: '' };

const ABAS = [
  { valor: 'fluxo', rotulo: 'Fluxo' },
  { valor: 'mapa', rotulo: 'Mapa mental' },
  { valor: 'procedimento', rotulo: 'Procedimento' },
  { valor: 'versoes', rotulo: 'Versões' },
];

/** Bloco branco sobre o fundo da página, com a sombra das telas novas */
const bloco =
  'rounded-xl border border-ds-border bg-ds-bg-surface shadow-[0_8px_24px_-12px_rgba(0,0,0,0.2)]';

/** Espera alguns quadros até o editor (aba Fluxo) registrar a captura */
async function aguardarCaptura(ref: { current: (() => Promise<string>) | null }) {
  for (let i = 0; i < 30 && !ref.current; i++) {
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
  return ref.current;
}

function Esqueleto({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-ds-bg-subtle', className)} />;
}

export default function FluxosProcessos() {
  useAtualizarAoAbrir(CHAVE_FLUXOS_PROCESSOS);
  const { toast } = useToast();
  const { hasPermission } = usePermissions();
  const podeEditar = hasPermission('fluxos_processos', 'edit');

  const {
    grupos,
    cargos,
    processos,
    isLoading,
    error,
    recarregar,
    criar,
    isCriando,
    salvar,
    isSalvando,
    mudarStatus,
    isMudandoStatus,
  } = useFluxosProcessos();

  const linksPublicos = useLinksPublicos();
  const [pastaDoLink, setPastaDoLink] = useState<GrupoArvore | null>(null);
  const [confirmarPublicar, setConfirmarPublicar] = useState(false);
  const [confirmarDescartarVersao, setConfirmarDescartarVersao] = useState(false);

  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [aba, setAba] = useState('fluxo');
  const [busca, setBusca] = useState('');
  const [novoAberto, setNovoAberto] = useState(false);
  const [novo, setNovo] = useState(NOVO_VAZIO);
  const [tentouCriar, setTentouCriar] = useState(false);
  const [trocarPara, setTrocarPara] = useState<string | null>(null);
  const [mapaGerado, setMapaGerado] = useState<NoMapa | null>(null);
  const [exportando, setExportando] = useState(false);
  const capturaRef = useRef<(() => Promise<string>) | null>(null);

  const processoDoBanco = processos.find((p) => p.id === selecionadoId);
  const {
    detalhe,
    isLoading: carregandoDetalhe,
    error: erroDetalhe,
  } = useDetalheProcesso(processoDoBanco ? selecionadoId : null);
  const rascunho = useRascunhoProcesso(processoDoBanco, detalhe);
  const processo = rascunho.processo;
  const fluxo = rascunho.fluxo;
  const somenteLeitura = !podeEditar || processo?.status === 'publicado';

  // Primeiro processo da lista ao abrir a tela
  useEffect(() => {
    if (!selecionadoId && processos.length) setSelecionadoId(processos[0].id);
  }, [processos, selecionadoId]);

  // Mapa mental gerado do fluxo enquanto não houver um salvo (não conta como alteração)
  useEffect(() => {
    setMapaGerado(null);
  }, [selecionadoId]);
  useEffect(() => {
    if (aba === 'mapa' && processo && !rascunho.mapaMental && !mapaGerado) {
      setMapaGerado(gerarMapaMental(processo, fluxo, cargos));
    }
  }, [aba, processo, rascunho.mapaMental, mapaGerado, fluxo, cargos]);
  const mapaExibido = rascunho.mapaMental ?? mapaGerado;

  // Aviso do navegador ao sair com alteração não salva
  useEffect(() => {
    if (!rascunho.alterado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [rascunho.alterado]);

  const selecionar = (id: string) => {
    if (id === selecionadoId) return;
    if (rascunho.alterado) setTrocarPara(id);
    else setSelecionadoId(id);
  };

  const salvarAlteracoes = async () => {
    if (!processo) return;
    try {
      const novoAtualizadoEm = await salvar(processo.id, rascunho.paraGravar());
      rascunho.marcarSalvo(novoAtualizadoEm);
    } catch {
      // O hook já avisou
    }
  };

  const executarAcao = async (acao: AcaoStatusProcesso) => {
    if (!processo) return;
    try {
      await mudarStatus(processo.id, acao);
    } catch {
      // O hook já avisou
    }
  };

  const exportar = async (formato: 'png' | 'pdf-diagrama' | 'pdf-procedimento') => {
    if (!processo) return;
    setExportando(true);
    try {
      if (formato === 'pdf-procedimento') {
        documentoProcedimento(processo, fluxo, cargos).save(
          nomeArquivoProcesso(processo, 'Procedimento', 'pdf')
        );
      } else {
        // O diagrama é capturado da aba Fluxo, tanto para o PNG quanto para o PDF
        if (aba !== 'fluxo') setAba('fluxo');
        const capturar = await aguardarCaptura(capturaRef);
        if (!capturar) throw new Error('Abra a aba Fluxo e tente de novo.');
        const imagem = await capturar();
        if (formato === 'png') baixarDataUrl(imagem, nomeArquivoProcesso(processo, 'Fluxo', 'png'));
        else
          documentoDiagrama(processo, imagem).save(nomeArquivoProcesso(processo, 'Fluxo', 'pdf'));
      }
    } catch (e) {
      toast({
        title: 'Erro ao exportar',
        description: e instanceof Error ? e.message : 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setExportando(false);
    }
  };

  const abrirNovo = () => {
    const folhas = gruposFolha(grupos);
    setNovo({
      ...NOVO_VAZIO,
      grupoId: processoDoBanco?.grupoId ?? folhas[0]?.id ?? '',
    });
    setTentouCriar(false);
    setNovoAberto(true);
  };

  const criarProcesso = async () => {
    setTentouCriar(true);
    if (!novo.nome.trim() || !novo.codigo.trim() || !novo.grupoId) return;
    try {
      const id = await criar(novo);
      setNovoAberto(false);
      setSelecionadoId(id);
      setAba('fluxo');
    } catch {
      // O hook já avisou
    }
  };

  const contar = (s: StatusProcesso) => processos.filter((p) => p.status === s).length;
  const ocupado = isSalvando || isMudandoStatus;
  const semGrupos = gruposFolha(grupos).length === 0;

  // Versão publicada para onde "Descartar versão" volta (só existe depois de "Nova versão")
  const ultimaPublicada = (detalhe?.versoes ?? [])
    .filter((v) => v.status === 'publicado' && v.versao !== processo?.versao)
    .map((v) => v.versao)
    .sort((a, b) => {
      const [aMaior, aMenor] = a.split('.').map(Number);
      const [bMaior, bMenor] = b.split('.').map(Number);
      return bMaior - aMaior || bMenor - aMenor;
    })[0];

  // Um só "Descartar": no rascunho aberto por "Nova versão" ele desiste da versão inteira (volta à
  // publicada); no processo que nunca foi publicado, desfaz só o que não foi salvo.
  const descartaVersao =
    podeEditar &&
    (processo?.status === 'rascunho' || processo?.status === 'em_revisao') &&
    !!ultimaPublicada;

  const descartarVersao = async () => {
    if (!processo) return;
    try {
      await mudarStatus(processo.id, 'descartar_versao');
      rascunho.descartar();
      setConfirmarDescartarVersao(false);
    } catch {
      // O hook já avisou
    }
  };

  const botoesStatus = () => {
    if (!processo || !podeEditar) return null;
    const bloqueado = ocupado || rascunho.alterado;
    const dica = rascunho.alterado ? 'Salve as alterações antes de mudar o status' : undefined;
    // Sem aprovador: quem edita publica o rascunho direto. "Em revisão" só sobra de antes.
    if (processo.status === 'rascunho' || processo.status === 'em_revisao') {
      return (
        <>
          {processo.status === 'em_revisao' && (
            <Button disabled={bloqueado} title={dica} onClick={() => executarAcao('devolver')}>
              <RotateCcw /> Devolver
            </Button>
          )}
          <Button
            variante="primario"
            disabled={bloqueado}
            title={dica}
            onClick={() => setConfirmarPublicar(true)}
          >
            <CheckCircle2 /> Publicar
          </Button>
        </>
      );
    }
    return (
      <Button variante="primario" disabled={ocupado} onClick={() => executarAcao('nova_versao')}>
        <CopyPlus /> Nova versão
      </Button>
    );
  };

  const menuExportar = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button disabled={exportando}>
          {exportando ? <Loader2 className="animate-spin" /> : <Download />}
          Exportar
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-ds="v2"
        align="end"
        className="min-w-52 border-ds-border bg-ds-bg-raised p-1 font-ds-sans text-ds-fg"
      >
        <DropdownMenuItem
          className={itemMenu}
          disabled={fluxo.nodes.length === 0}
          onSelect={() => exportar('png')}
        >
          <Image className="h-4 w-4" aria-hidden /> Diagrama (PNG)
        </DropdownMenuItem>
        <DropdownMenuItem
          className={itemMenu}
          disabled={fluxo.nodes.length === 0}
          onSelect={() => exportar('pdf-diagrama')}
        >
          <FileText className="h-4 w-4" aria-hidden /> Diagrama (PDF)
        </DropdownMenuItem>
        <DropdownMenuItem className={itemMenu} onSelect={() => exportar('pdf-procedimento')}>
          <FileText className="h-4 w-4" aria-hidden /> Procedimento (PDF)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const painelProcesso = () => {
    if (erroDetalhe) {
      return (
        <div className={cn(bloco, 'space-y-3 p-4')}>
          <Callout tom="danger" titulo="Erro ao carregar o processo">
            {erroDetalhe.message}
          </Callout>
          <Button onClick={recarregar}>Tentar novamente</Button>
        </div>
      );
    }

    if (!processo || carregandoDetalhe) {
      if (!selecionadoId) {
        return (
          <div className={bloco}>
            <EmptyState
              icone={<Workflow />}
              titulo="Selecione um processo"
              descricao="Escolha um processo na árvore ao lado para ver o fluxo e a documentação."
            />
          </div>
        );
      }
      return (
        <div
          className={cn(bloco, 'space-y-4 p-5')}
          role="status"
          aria-label="Carregando o processo"
        >
          <Esqueleto className="h-8 w-1/3" />
          <Esqueleto className="h-4 w-1/2" />
          <Esqueleto className="h-[560px] w-full" />
        </div>
      );
    }

    const status = BADGE_STATUS[processo.status];
    return (
      <section aria-labelledby="titulo-processo" className="min-w-0 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-1">
            <nav
              aria-label="Caminho do processo"
              className="flex flex-wrap items-center gap-1 text-xs text-ds-fg-muted"
            >
              {(caminhoDoGrupo(grupos, processo.grupoId) ?? []).map((nome, i) => (
                <span key={`${i}-${nome}`} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight className="h-3 w-3" aria-hidden />}
                  {nome}
                </span>
              ))}
            </nav>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                key={processo.id}
                id="titulo-processo"
                className="ds-surgir font-ds-title text-xl font-semibold tracking-tight text-ds-fg"
              >
                {[processo.codigo, processo.nome].filter(Boolean).join(' ')}
              </h2>
              <StatusBadge tom={status.tom}>{status.rotulo}</StatusBadge>
              <StatusBadge>v{processo.versao}</StatusBadge>
              {rascunho.alterado && <StatusBadge tom="warning">Alterações não salvas</StatusBadge>}
            </div>
            <p className="text-xs text-ds-fg-muted">
              Dono:{' '}
              <span className="font-medium text-ds-fg-secondary">
                {nomeCargo(cargos, processo.donoCargoId)}
              </span>{' '}
              · Atualizado em {formatarData(processo.atualizadoEm)}
              {processo.atualizadoPor && <> por {processo.atualizadoPor}</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(descartaVersao || (podeEditar && rascunho.alterado)) && (
              <Button
                disabled={ocupado}
                onClick={
                  descartaVersao ? () => setConfirmarDescartarVersao(true) : rascunho.descartar
                }
              >
                <Undo2 /> Descartar
              </Button>
            )}
            {podeEditar && rascunho.alterado && (
              <>
                <Button variante="primario" disabled={ocupado} onClick={salvarAlteracoes}>
                  {isSalvando ? <Loader2 className="animate-spin" /> : <Save />}
                  Salvar
                </Button>
              </>
            )}
            {menuExportar}
            {botoesStatus()}
          </div>
        </div>

        <SegmentedTabs rotulo="Seções do processo" itens={ABAS} valor={aba} onChange={setAba} />

        <div key={`${processo.id}-${aba}`} className="ds-surgir">
          {aba === 'fluxo' && (
            <EditorFluxo
              processo={processo}
              processos={processos}
              cargos={cargos}
              fluxo={fluxo}
              somenteLeitura={somenteLeitura}
              onFluxoChange={rascunho.alterarFluxo}
              onAlterarProcesso={rascunho.alterarDados}
              onAbrirProcesso={selecionar}
              capturaRef={capturaRef}
            />
          )}

          {aba === 'mapa' &&
            (mapaExibido ? (
              <MapaMental
                key={processo.id}
                arvore={mapaExibido}
                somenteLeitura={somenteLeitura}
                onChange={rascunho.alterarMapa}
                onRegerar={() => rascunho.alterarMapa(gerarMapaMental(processo, fluxo, cargos))}
              />
            ) : (
              <Esqueleto className="h-[680px] w-full rounded-xl" />
            ))}

          {aba === 'procedimento' && (
            <Procedimento processo={processo} fluxo={fluxo} cargos={cargos} />
          )}

          {aba === 'versoes' && (
            <div className={cn(bloco, 'overflow-x-auto')}>
              <table className="w-full text-sm">
                <caption className="sr-only">Versões do processo</caption>
                <thead>
                  <tr className="border-b border-ds-border text-left text-xs font-medium text-ds-fg-muted">
                    <th className="px-4 py-3 font-medium">Versão</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Autor</th>
                    <th className="px-4 py-3 font-medium">Data</th>
                    <th className="px-4 py-3 font-medium">Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {[...(detalhe?.versoes ?? [])].reverse().map((v) => (
                    <tr
                      key={v.versao}
                      className="border-b border-ds-border last:border-b-0 hover:bg-ds-bg-subtle"
                    >
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="font-ds-mono font-semibold">v{v.versao}</span>
                        {v.versao === processo.versao && (
                          <StatusBadge tom="novo" className="ml-2">
                            Atual
                          </StatusBadge>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tom={BADGE_STATUS[v.status].tom}>
                          {BADGE_STATUS[v.status].rotulo}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3">{v.autor}</td>
                      <td className="whitespace-nowrap px-4 py-3">{formatarData(v.data)}</td>
                      <td className="px-4 py-3 text-ds-fg-secondary">{v.observacao}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    );
  };

  const conteudo = () => {
    if (isLoading) {
      return (
        <div
          className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[300px_minmax(0,1fr)]"
          role="status"
          aria-label="Carregando os processos"
        >
          <div className={cn(bloco, 'space-y-3 p-4')}>
            {Array.from({ length: 10 }).map((_, i) => (
              <Esqueleto key={i} className="h-4" />
            ))}
          </div>
          <div className={cn(bloco, 'space-y-4 p-5')}>
            <Esqueleto className="h-8 w-1/3" />
            <Esqueleto className="h-4 w-1/2" />
            <Esqueleto className="h-[560px] w-full" />
          </div>
        </div>
      );
    }

    if (error) {
      return (
        <div className={cn(bloco, 'mt-6 space-y-3 p-4')}>
          <Callout tom="danger" titulo="Erro ao carregar os processos">
            Não foi possível buscar os fluxos de processos. Tente novamente.
          </Callout>
          <Button onClick={recarregar}>Tentar novamente</Button>
        </div>
      );
    }

    if (processos.length === 0) {
      return (
        <div className={cn(bloco, 'mt-6')}>
          <EmptyState
            icone={<Workflow />}
            titulo="Nenhum processo mapeado"
            descricao="Cadastre o primeiro processo para começar a desenhar o fluxo e documentar as responsabilidades."
            acao={
              podeEditar && !semGrupos ? (
                <Button variante="primario" onClick={abrirNovo}>
                  <Workflow /> Novo processo
                </Button>
              ) : undefined
            }
          />
        </div>
      );
    }

    return (
      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <section
          aria-labelledby="titulo-arvore"
          className={cn(bloco, 'ds-surgir h-fit overflow-hidden')}
          style={atraso(240)}
        >
          <header className="space-y-3 border-b border-ds-border px-4 py-4">
            <h2
              id="titulo-arvore"
              className="text-xs font-bold uppercase tracking-[0.06em] text-ds-fg"
            >
              Processos <span className="font-normal text-ds-fg-muted">· {processos.length}</span>
            </h2>
            <label className="relative block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ds-fg-muted"
                aria-hidden
              />
              <input
                type="search"
                aria-label="Buscar processo"
                placeholder="Buscar processo"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className={cn(campo, 'pl-9')}
              />
            </label>
          </header>
          <div className="max-h-[720px] overflow-y-auto p-2">
            <ArvoreProcessos
              grupos={grupos}
              processos={processos}
              selecionadoId={selecionadoId}
              busca={busca}
              onSelecionar={selecionar}
              acoesRaiz={(g) => {
                const inativo = linksPublicos.links.get(g.id)?.ativo === false;
                const Icone = inativo ? Link2Off : Link2;
                return (
                  <button
                    type="button"
                    aria-label={`Link público de ${g.nome}`}
                    title={inativo ? 'Link público desativado' : 'Link público'}
                    onClick={() => setPastaDoLink(g)}
                    className="shrink-0 rounded-md p-1.5 text-ds-fg-muted transition-colors hover:bg-ds-bg-subtle hover:text-ds-fg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
                  >
                    <Icone className="h-4 w-4" aria-hidden />
                  </button>
                );
              }}
            />
          </div>
        </section>

        {painelProcesso()}
      </div>
    );
  };

  const erroNovo = tentouCriar && (!novo.nome.trim() || !novo.codigo.trim());

  return (
    <AdminLayout>
      <div className="min-h-screen bg-ds-bg-page">
        <DsPage className="px-4 py-4 md:px-6">
          <FaixaPagina>
            <div className="pb-24 pt-3 md:pb-28 md:pt-4">
              <div className="ds-surgir max-w-2xl">
                <TituloFaixa texto="Fluxos de Processos" />
                <p className="mt-1.5 text-sm text-[#B1B1B1] md:text-[15px]">
                  Desenhe, documente e versione os processos com as responsabilidades de cada cargo
                </p>
              </div>
              {podeEditar && (
                <div className="ds-surgir mt-5 flex flex-wrap gap-2" style={atraso(100)}>
                  <button
                    type="button"
                    className={cn(
                      botaoPrimarioTopo,
                      'disabled:cursor-not-allowed disabled:opacity-50'
                    )}
                    onClick={abrirNovo}
                    disabled={isLoading || !!error || semGrupos}
                  >
                    <Workflow className="h-4 w-4" aria-hidden /> Novo processo
                  </button>
                </div>
              )}
            </div>
          </FaixaPagina>

          <div className="relative !-mt-16 grid grid-cols-2 gap-3 md:!-mt-20 lg:grid-cols-4">
            <Indicador rotulo="Processos mapeados" valor={processos.length} icone={<Workflow />} />
            <Indicador
              rotulo="Publicados"
              valor={contar('publicado')}
              icone={<CheckCircle2 />}
              tom="success"
              atrasoMs={60}
            />
            <Indicador
              rotulo="Em revisão"
              valor={contar('em_revisao')}
              icone={<Send />}
              tom="warning"
              atrasoMs={120}
            />
            <Indicador
              rotulo="Rascunhos"
              valor={contar('rascunho')}
              icone={<FileText />}
              atrasoMs={180}
            />
          </div>

          {conteudo()}
        </DsPage>
      </div>

      <ConfirmDialog
        aberto={!!trocarPara}
        onOpenChange={(aberto) => !aberto && setTrocarPara(null)}
        titulo="Descartar alterações?"
        descricao="Há alterações não salvas neste processo. Se abrir outro processo agora, elas serão perdidas."
        rotuloConfirmar="Descartar e abrir"
        tom="perigo"
        onConfirmar={() => {
          rascunho.descartar();
          setSelecionadoId(trocarPara);
          setTrocarPara(null);
        }}
      />

      <ConfirmDialog
        aberto={confirmarPublicar}
        onOpenChange={setConfirmarPublicar}
        titulo={`Publicar a versão ${processo?.versao ?? ''}?`}
        descricao="A versão passa a aparecer no link público da pasta e não pode mais ser alterada. Para mudar depois, crie uma nova versão."
        rotuloConfirmar="Publicar"
        processando={isMudandoStatus}
        onConfirmar={async () => {
          await executarAcao('publicar');
          setConfirmarPublicar(false);
        }}
      />

      <ConfirmDialog
        aberto={confirmarDescartarVersao}
        onOpenChange={setConfirmarDescartarVersao}
        titulo={`Descartar a versão ${processo?.versao ?? ''}?`}
        descricao={`O processo volta para a v${ultimaPublicada ?? ''} publicada e tudo o que foi feito nesta versão, salvo ou não, é perdido.`}
        rotuloConfirmar="Descartar"
        tom="perigo"
        processando={isMudandoStatus}
        onConfirmar={descartarVersao}
      />

      <LinkPublicoDialog
        aberto={!!pastaDoLink}
        onOpenChange={(aberto) => !aberto && setPastaDoLink(null)}
        nomePasta={pastaDoLink?.nome ?? ''}
        link={pastaDoLink ? linksPublicos.links.get(pastaDoLink.id) : undefined}
        podeEditar={podeEditar}
        alterando={linksPublicos.isAlterando}
        onAlterar={(acao) => linksPublicos.alterar(pastaDoLink!.id, acao)}
      />

      <Dialog open={novoAberto} onOpenChange={setNovoAberto}>
        <DialogContent
          data-ds="v2"
          className="border-ds-border bg-ds-bg-raised font-ds-sans text-ds-fg shadow-[var(--ds-shadow-lg)] sm:max-w-lg sm:rounded-xl"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-ds-fg">Novo processo</DialogTitle>
            <DialogDescription className="text-sm text-ds-fg-secondary">
              O processo é criado como rascunho na versão 0.1.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div>
                <Rotulo obrigatorio htmlFor="novo-codigo">
                  Código
                </Rotulo>
                <input
                  id="novo-codigo"
                  value={novo.codigo}
                  onChange={(e) => setNovo((n) => ({ ...n, codigo: e.target.value }))}
                  placeholder="2.10"
                  aria-invalid={tentouCriar && !novo.codigo.trim()}
                  className={cn(campo, tentouCriar && !novo.codigo.trim() && 'border-ds-danger-fg')}
                />
              </div>
              <div className="col-span-2">
                <Rotulo obrigatorio htmlFor="novo-nome">
                  Nome
                </Rotulo>
                <input
                  id="novo-nome"
                  value={novo.nome}
                  onChange={(e) => setNovo((n) => ({ ...n, nome: e.target.value }))}
                  placeholder="Nome do processo"
                  aria-invalid={tentouCriar && !novo.nome.trim()}
                  className={cn(campo, tentouCriar && !novo.nome.trim() && 'border-ds-danger-fg')}
                />
              </div>
            </div>
            {erroNovo && (
              <p className="text-xs text-ds-danger-fg">Informe o código e o nome do processo.</p>
            )}
            <div>
              <Rotulo htmlFor="novo-grupo">Grupo</Rotulo>
              <Select
                id="novo-grupo"
                value={novo.grupoId}
                onChange={(e) => setNovo((n) => ({ ...n, grupoId: e.target.value }))}
              >
                <option value="">Selecione o grupo</option>
                {gruposFolha(grupos).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nome}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Rotulo htmlFor="novo-dono">Dono do processo</Rotulo>
              <Select
                id="novo-dono"
                value={novo.donoCargoId}
                onChange={(e) => setNovo((n) => ({ ...n, donoCargoId: e.target.value }))}
              >
                <option value="">Selecione o cargo (opcional)</option>
                {cargos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button onClick={() => setNovoAberto(false)}>Cancelar</Button>
            <Button variante="primario" disabled={isCriando} onClick={criarProcesso}>
              {isCriando && <Loader2 className="animate-spin" />}
              Criar processo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
