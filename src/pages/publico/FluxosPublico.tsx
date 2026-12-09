// Link público de uma pasta principal de Fluxos de Processos (sem login, só leitura).
// Sem menu, para poder ser incorporada em outros sites: a faixa do topo com o nome da pasta
// (como nas telas do DS v2, pedido de 09/12/2026), a árvore para escolher o processo e o
// diagrama. Mostra a última versão publicada de cada processo.
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChevronRight, Link2Off, Moon, Search, Sun, Workflow } from 'lucide-react';
import {
  ArvoreProcessos,
  caminhoDoGrupo,
} from '@/components/admin/fluxosProcessos/ArvoreProcessos';
import { EditorFluxo } from '@/components/admin/fluxosProcessos/EditorFluxo';
import { gerarMapaMental, MapaMental } from '@/components/admin/fluxosProcessos/MapaMental';
import { Procedimento } from '@/components/admin/fluxosProcessos/Procedimento';
import { formatarData, nomeCargo } from '@/components/admin/fluxosProcessos/utils';
import { Callout } from '@/components/ds/Callout';
import { DsPage } from '@/components/ds/DsPage';
import { EmptyState } from '@/components/ds/EmptyState';
import { FaixaPagina } from '@/components/ds/FaixaPagina';
import { TituloFaixa } from '@/components/ds/Formulario';
import { SegmentedTabs } from '@/components/ds/SegmentedTabs';
import { StatusBadge } from '@/components/ds/StatusBadge';
import { campo } from '@/components/ds/estilos';
import { useDetalhePublico, useProcessosPublicos } from '@/hooks/useFluxosProcessos';
import { useTheme } from '@/hooks/useTheme';
import { cn } from '@/lib/utils';
import type { CargoProcesso, GrupoArvore, Processo } from '@/types/fluxosProcessos';

const ABAS = [
  { valor: 'fluxo', rotulo: 'Fluxo' },
  { valor: 'mapa', rotulo: 'Mapa mental' },
  { valor: 'procedimento', rotulo: 'Procedimento' },
];

const bloco =
  'rounded-xl border border-ds-border bg-ds-bg-surface shadow-[0_8px_24px_-12px_rgba(0,0,0,0.2)]';

const nada = () => undefined;
const SEM_PROCESSOS: Processo[] = [];
const SEM_CARGOS: CargoProcesso[] = [];

function Esqueleto({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-ds-bg-subtle', className)} />;
}

export default function FluxosPublico() {
  const { token = '' } = useParams<{ token: string }>();
  const { estrutura, isLoading, indisponivel, error } = useProcessosPublicos(token);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [aba, setAba] = useState('fluxo');
  const [busca, setBusca] = useState('');
  // Claro/escuro escolhido pelo visitante (guardado no navegador, como no sistema)
  const { resolvedTheme, toggleTheme } = useTheme();

  const processos = estrutura?.processos ?? SEM_PROCESSOS;
  const cargos = estrutura?.cargos ?? SEM_CARGOS;
  // A pasta principal entra na árvore para os processos que ficam direto nela
  const arvore: GrupoArvore[] = useMemo(
    () =>
      estrutura
        ? [{ id: estrutura.raiz.id, nome: estrutura.raiz.nome, filhos: estrutura.grupos }]
        : [],
    [estrutura]
  );
  const processo = processos.find((p) => p.id === selecionadoId) ?? null;
  const {
    detalhe,
    isLoading: carregandoDetalhe,
    error: erroDetalhe,
  } = useDetalhePublico(token, processo ? processo.id : null);
  const fluxo = detalhe?.fluxo ?? { nodes: [], edges: [] };
  const mapa = useMemo(
    () =>
      processo && detalhe
        ? (detalhe.mapaMental ?? gerarMapaMental(processo, detalhe.fluxo, cargos))
        : null,
    [processo, detalhe, cargos]
  );

  useEffect(() => {
    if (estrutura) document.title = estrutura.raiz.nome;
  }, [estrutura]);

  const abrir = (id: string) => {
    if (processos.some((p) => p.id === id)) setSelecionadoId(id);
  };

  const conteudo = () => {
    if (isLoading) {
      return (
        <div className={cn(bloco, 'space-y-4 p-5')} role="status" aria-label="Carregando">
          <Esqueleto className="h-8 w-1/3" />
          <Esqueleto className="h-[560px] w-full" />
        </div>
      );
    }
    if (error) {
      return (
        <Callout tom="danger" titulo="Não foi possível carregar os processos">
          Tente abrir o link de novo em alguns minutos.
        </Callout>
      );
    }
    if (indisponivel || !estrutura) {
      return (
        <div className={bloco}>
          <EmptyState
            icone={<Link2Off />}
            titulo="Link indisponível"
            descricao="Este link foi desativado ou não existe. Peça o link atualizado a quem o enviou."
          />
        </div>
      );
    }
    if (!processos.length) {
      return (
        <div className={bloco}>
          <EmptyState
            icone={<Workflow />}
            titulo="Nenhum processo publicado"
            descricao="Os processos desta pasta aparecem aqui assim que forem publicados."
          />
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <section aria-label="Processos" className={cn(bloco, 'h-fit overflow-hidden')}>
          <div className="border-b border-ds-border p-3">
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
          </div>
          <div className="max-h-[calc(100vh-160px)] overflow-y-auto p-2">
            <ArvoreProcessos
              grupos={arvore}
              processos={processos}
              selecionadoId={selecionadoId}
              busca={busca}
              onSelecionar={abrir}
            />
          </div>
        </section>

        {!processo && (
          <div className={bloco}>
            <EmptyState
              icone={<Workflow />}
              titulo="Escolha um processo"
              descricao="Selecione um processo na árvore para ver o fluxo, o mapa mental e o procedimento."
            />
          </div>
        )}

        {processo && (
          <section aria-labelledby="titulo-processo" className="min-w-0 space-y-4">
            {/* Em cartão: o topo fica sobre a faixa, e o texto precisa de fundo próprio no tema claro */}
            <div className={cn(bloco, 'space-y-1 p-4')}>
              <nav
                aria-label="Caminho do processo"
                className="flex flex-wrap items-center gap-1 text-xs text-ds-fg-muted"
              >
                {(caminhoDoGrupo(arvore, processo.grupoId) ?? []).map((nome, i) => (
                  <span key={`${i}-${nome}`} className="flex items-center gap-1">
                    {i > 0 && <ChevronRight className="h-3 w-3" aria-hidden />}
                    {nome}
                  </span>
                ))}
              </nav>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="titulo-processo"
                  className="font-ds-title text-xl font-semibold tracking-tight text-ds-fg"
                >
                  {[processo.codigo, processo.nome].filter(Boolean).join(' ')}
                </h2>
                <StatusBadge>{`v${processo.versao}`}</StatusBadge>
              </div>
              <p className="text-xs text-ds-fg-muted">
                Dono:{' '}
                <span className="font-medium text-ds-fg-secondary">
                  {nomeCargo(cargos, processo.donoCargoId)}
                </span>{' '}
                · Publicado em {formatarData(processo.atualizadoEm)}
              </p>
            </div>

            <SegmentedTabs rotulo="Seções do processo" itens={ABAS} valor={aba} onChange={setAba} />

            {erroDetalhe ? (
              <Callout tom="danger" titulo="Não foi possível carregar o processo">
                Escolha o processo de novo na árvore.
              </Callout>
            ) : carregandoDetalhe || !detalhe ? (
              <Esqueleto className="h-[600px] w-full rounded-xl" />
            ) : (
              <div key={`${processo.id}-${aba}`}>
                {aba === 'fluxo' && (
                  <EditorFluxo
                    processo={processo}
                    processos={processos}
                    cargos={cargos}
                    fluxo={fluxo}
                    somenteLeitura
                    semAvisoLeitura
                    onFluxoChange={nada}
                    onAlterarProcesso={nada}
                    onAbrirProcesso={abrir}
                  />
                )}
                {aba === 'mapa' && mapa && (
                  <MapaMental
                    key={processo.id}
                    arvore={mapa}
                    somenteLeitura
                    onChange={nada}
                    onRegerar={nada}
                  />
                )}
                {aba === 'procedimento' && (
                  <Procedimento processo={processo} fluxo={fluxo} cargos={cargos} />
                )}
              </div>
            )}
          </section>
        )}
      </div>
    );
  };

  const escuro = resolvedTheme === 'dark';
  const IconeTema = escuro ? Sun : Moon;

  return (
    <DsPage className="min-h-screen space-y-4 bg-ds-bg-page px-4 py-4 md:px-6">
      <FaixaPagina>
        {/* Folga embaixo: a árvore e o processo sobem e ficam sobre a borda da faixa, como os indicadores das telas */}
        <div className="flex items-start justify-between gap-4 pb-24 pt-3 md:pb-28 md:pt-4">
          <div className="ds-surgir max-w-2xl">
            <TituloFaixa texto={estrutura?.raiz.nome ?? 'Fluxos de Processos'} />
            <p className="mt-1.5 text-sm text-[#B1B1B1] md:text-[15px]">
              Fluxos de Processos · versões publicadas
            </p>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={escuro ? 'Modo claro' : 'Modo escuro'}
            title={escuro ? 'Modo claro' : 'Modo escuro'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <IconeTema className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </FaixaPagina>
      <div className="relative !-mt-16 md:!-mt-20">{conteudo()}</div>
    </DsPage>
  );
}
