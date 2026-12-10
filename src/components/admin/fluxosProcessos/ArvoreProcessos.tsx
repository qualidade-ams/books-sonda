// Árvore hierárquica de processos (dimensão → grupo → processo) com busca. Na tela de edição,
// a pasta pode ser selecionada (destino do "Novo processo"), renomeada e ordenada de A a Z, e o
// processo é arrastado para outra pasta ou para antes de outro processo.
import { useState, type DragEvent, type ReactNode } from 'react';
import {
  ArrowDownAZ,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Workflow,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GrupoArvore, Processo } from '@/types/fluxosProcessos';
import { BADGE_STATUS } from './utils';

interface ArvoreProcessosProps {
  grupos: GrupoArvore[];
  processos: Processo[];
  selecionadoId: string | null;
  busca: string;
  onSelecionar: (id: string) => void;
  /** Ações ao lado de cada pasta principal (ex.: link público) */
  acoesRaiz?: (grupo: GrupoArvore) => ReactNode;
  /** Com seleção de pasta, o nome seleciona e a seta expande/recolhe; sem, o nome expande/recolhe */
  pastaSelecionadaId?: string | null;
  onSelecionarPasta?: (grupoId: string) => void;
  /**
   * Com permissão de editar: o processo é arrastado para outra pasta. Solto sobre um processo de
   * outra pasta, vem também a ordem da pasta de destino com ele antes desse processo.
   */
  onMover?: (processoId: string, grupoId: string, ordem?: string[]) => void;
  /** Nova ordem dos processos da pasta (arrastar dentro dela ou "Ordenar de A a Z") */
  onReordenar?: (grupoId: string, ids: string[]) => void;
  /** Nova ordem das pastas de um mesmo nível (arrastar uma pasta para antes de outra) */
  onReordenarPastas?: (ids: string[]) => void;
  onRenomearPasta?: (grupoId: string, nome: string) => void;
  /** Cria uma pasta dentro de outra */
  onCriarPasta?: (paiId: string, nome: string) => void;
  /** Dois cliques no processo: caixa de edição (código, nome, pasta, dono) */
  onEditarProcesso?: (processoId: string) => void;
}

/** Tipo do arrasto de processo (não confunde com arquivos ou elementos do diagrama) */
const TIPO_ARRASTO = 'application/x-processo';
const TIPO_PASTA = 'application/x-pasta';

export function caminhoDoGrupo(
  grupos: GrupoArvore[],
  grupoId: string,
  trilha: string[] = []
): string[] | null {
  for (const g of grupos) {
    if (g.id === grupoId) return [...trilha, g.nome];
    const achou = caminhoDoGrupo(g.filhos, grupoId, [...trilha, g.nome]);
    if (achou) return achou;
  }
  return null;
}

/** Ordem natural de A a Z pelo código e nome ("2 ..." antes de "10 ...") */
function ordemAlfabetica(processos: Processo[]): string[] {
  const rotulo = (p: Processo) => `${p.codigo} ${p.nome}`.trim();
  return [...processos]
    .sort((a, b) =>
      rotulo(a).localeCompare(rotulo(b), 'pt-BR', { numeric: true, sensitivity: 'base' })
    )
    .map((p) => p.id);
}

const mesmaOrdem = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** Todas as pastas, do topo às subpastas, na ordem da árvore, com o nível (para recuar na lista) */
export function todasAsPastas(
  grupos: GrupoArvore[],
  nivel = 0
): { id: string; nome: string; nivel: number }[] {
  return grupos.flatMap((g) => [
    { id: g.id, nome: g.nome, nivel },
    ...todasAsPastas(g.filhos, nivel + 1),
  ]);
}

export function ArvoreProcessos({
  grupos,
  processos,
  selecionadoId,
  busca,
  onSelecionar,
  acoesRaiz,
  pastaSelecionadaId,
  onSelecionarPasta,
  onMover,
  onReordenar,
  onRenomearPasta,
  onCriarPasta,
  onEditarProcesso,
  onReordenarPastas,
}: ArvoreProcessosProps) {
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set());
  const [pastaAlvo, setPastaAlvo] = useState<string | null>(null);
  // Pasta sendo arrastada (o dragover não lê o conteúdo do arrasto) e a irmã sob ela
  const [pastaArrastada, setPastaArrastada] = useState<string | null>(null);
  const [pastaAntes, setPastaAntes] = useState<string | null>(null);
  const [processoAlvo, setProcessoAlvo] = useState<string | null>(null);
  const [renomeando, setRenomeando] = useState<{ id: string; nome: string } | null>(null);
  const [novaPasta, setNovaPasta] = useState<{ paiId: string; nome: string } | null>(null);
  const termo = busca.trim().toLowerCase();
  const visiveis = processos.filter(
    (p) => !termo || `${p.codigo} ${p.nome}`.toLowerCase().includes(termo)
  );

  const temProcesso = (g: GrupoArvore): boolean =>
    visiveis.some((p) => p.grupoId === g.id) || g.filhos.some(temProcesso);

  const alternar = (id: string) =>
    setRecolhidos((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(id)) proximo.delete(id);
      else proximo.add(id);
      return proximo;
    });

  const daPasta = (grupoId: string) => processos.filter((p) => p.grupoId === grupoId);

  const limparAlvos = () => {
    setPastaAlvo(null);
    setProcessoAlvo(null);
    setPastaAntes(null);
  };

  const ehArrastoDeProcesso = (e: DragEvent) =>
    Array.from(e.dataTransfer.types).includes(TIPO_ARRASTO);

  /** Soltar um processo sobre outro: vai para antes dele, na mesma pasta ou vindo de outra */
  const soltarSobre = (id: string, alvo: Processo) => {
    const arrastado = processos.find((x) => x.id === id);
    if (!arrastado || id === alvo.id) return;
    const ordem = daPasta(alvo.grupoId)
      .map((p) => p.id)
      .filter((x) => x !== id);
    ordem.splice(ordem.indexOf(alvo.id), 0, id);
    if (arrastado.grupoId !== alvo.grupoId) onMover?.(id, alvo.grupoId, ordem);
    else if (
      !mesmaOrdem(
        ordem,
        daPasta(alvo.grupoId).map((p) => p.id)
      )
    )
      onReordenar?.(alvo.grupoId, ordem);
  };

  const concluirNovaPasta = () => {
    if (!novaPasta) return;
    const nome = novaPasta.nome.trim();
    setNovaPasta(null);
    if (nome) onCriarPasta?.(novaPasta.paiId, nome);
  };

  const concluirRenomear = () => {
    if (!renomeando) return;
    const nome = renomeando.nome.trim();
    const atual = caminhoDoGrupo(grupos, renomeando.id)?.slice(-1)[0];
    setRenomeando(null);
    if (nome && nome !== atual) onRenomearPasta?.(renomeando.id, nome);
  };

  const renderGrupo = (g: GrupoArvore, nivel: number, irmas: GrupoArvore[]) => {
    if (termo && !temProcesso(g)) return null;
    const aberto = termo ? true : !recolhidos.has(g.id);
    const Seta = aberto ? ChevronDown : ChevronRight;
    const Pasta = aberto ? FolderOpen : Folder;

    const selecionada = !!onSelecionarPasta && g.id === pastaSelecionadaId;
    // Pasta irmã arrastada até aqui: vai para antes desta
    const irmaArrastada =
      !!pastaArrastada && pastaArrastada !== g.id && irmas.some((i) => i.id === pastaArrastada);
    // Soltar um processo arrastado sobre a pasta o leva para ela
    const destino =
      onMover || onReordenarPastas
        ? {
            onDragOver: (e: DragEvent) => {
              if (ehArrastoDeProcesso(e) && onMover) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (pastaAlvo !== g.id) setPastaAlvo(g.id);
              } else if (irmaArrastada) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (pastaAntes !== g.id) setPastaAntes(g.id);
              }
            },
            onDragLeave: () => {
              setPastaAlvo((atual) => (atual === g.id ? null : atual));
              setPastaAntes((atual) => (atual === g.id ? null : atual));
            },
            onDrop: (e: DragEvent) => {
              e.preventDefault();
              limparAlvos();
              const arrastada = e.dataTransfer.getData(TIPO_PASTA);
              if (arrastada) {
                setPastaArrastada(null);
                if (arrastada === g.id || !irmas.some((i) => i.id === arrastada)) return;
                const ordem = irmas.map((i) => i.id).filter((id) => id !== arrastada);
                ordem.splice(ordem.indexOf(g.id), 0, arrastada);
                if (
                  !mesmaOrdem(
                    ordem,
                    irmas.map((i) => i.id)
                  )
                )
                  onReordenarPastas?.(ordem);
                return;
              }
              const id = e.dataTransfer.getData(TIPO_ARRASTO);
              const p = processos.find((x) => x.id === id);
              if (p && p.grupoId !== g.id) onMover?.(id, g.id);
            },
          }
        : {};
    // Arrastar a pasta para antes de uma irmã
    const origem = onReordenarPastas
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer.setData(TIPO_PASTA, g.id);
            e.dataTransfer.effectAllowed = 'move';
            setPastaArrastada(g.id);
          },
          onDragEnd: () => {
            setPastaArrastada(null);
            limparAlvos();
          },
        }
      : {};

    const classePasta = cn(
      'flex min-w-0 items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm font-medium text-ds-fg transition-colors hover:bg-ds-bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus',
      selecionada && 'bg-ds-bg-selected text-ds-fg-accent hover:bg-ds-bg-selected',
      pastaAlvo === g.id && 'ring-2 ring-ds-accent',
      pastaAntes === g.id &&
        "relative before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-ds-accent before:content-['']"
    );

    const ordemAtual = daPasta(g.id);
    const classeAcao =
      'shrink-0 rounded-md p-1 text-ds-fg-muted opacity-0 transition hover:bg-ds-bg-subtle hover:text-ds-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus group-hover/pasta:opacity-100';
    const acoesPasta = (
      <>
        {onReordenar && ordemAtual.length > 1 && (
          <button
            type="button"
            onClick={() => {
              const ordem = ordemAlfabetica(ordemAtual);
              if (
                !mesmaOrdem(
                  ordem,
                  ordemAtual.map((p) => p.id)
                )
              )
                onReordenar(g.id, ordem);
            }}
            aria-label={`Ordenar ${g.nome} de A a Z`}
            title="Ordenar os processos de A a Z"
            className={classeAcao}
          >
            <ArrowDownAZ className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        {onCriarPasta && (
          <button
            type="button"
            onClick={() => {
              setNovaPasta({ paiId: g.id, nome: '' });
              if (!aberto) alternar(g.id);
            }}
            aria-label={`Nova pasta em ${g.nome}`}
            title="Nova pasta dentro desta"
            className={classeAcao}
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        {onRenomearPasta && (
          <button
            type="button"
            onClick={() => setRenomeando({ id: g.id, nome: g.nome })}
            aria-label={`Renomear ${g.nome}`}
            title="Renomear a pasta"
            className={classeAcao}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </>
    );

    const campoRenomear = renomeando?.id === g.id && (
      <input
        autoFocus
        aria-label="Nome da pasta"
        value={renomeando.nome}
        onChange={(e) => setRenomeando({ id: g.id, nome: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') concluirRenomear();
          if (e.key === 'Escape') setRenomeando(null);
        }}
        onBlur={concluirRenomear}
        className="min-w-0 flex-1 rounded-md border border-ds-border bg-ds-bg px-2 py-1 text-sm text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
      />
    );

    const botaoPasta = onSelecionarPasta ? (
      <div
        className="group/pasta flex w-full min-w-0 items-center"
        style={{ paddingLeft: nivel * 12 }}
      >
        <button
          type="button"
          onClick={() => alternar(g.id)}
          aria-label={`${aberto ? 'Recolher' : 'Expandir'} ${g.nome}`}
          aria-expanded={aberto}
          className="shrink-0 rounded-md p-1 text-ds-fg-muted transition-colors hover:bg-ds-bg-subtle hover:text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
        >
          <Seta className="h-3.5 w-3.5" aria-hidden />
        </button>
        {campoRenomear || (
          <>
            <button
              type="button"
              onClick={() => {
                onSelecionarPasta(g.id);
                if (!aberto) alternar(g.id);
              }}
              aria-current={selecionada ? 'true' : undefined}
              title={g.nome}
              className={cn(classePasta, 'flex-1 pl-1')}
              {...destino}
              {...origem}
            >
              <Pasta className="h-4 w-4 shrink-0 text-ds-fg-accent" aria-hidden />
              <span className="truncate">{g.nome}</span>
            </button>
            {acoesPasta}
          </>
        )}
      </div>
    ) : (
      <button
        type="button"
        onClick={() => alternar(g.id)}
        className={cn(classePasta, 'w-full')}
        style={{ paddingLeft: nivel * 12 + 4 }}
        {...destino}
      >
        <Seta className="h-3.5 w-3.5 shrink-0 text-ds-fg-muted" aria-hidden />
        <Pasta className="h-4 w-4 shrink-0 text-ds-fg-accent" aria-hidden />
        <span className="truncate">{g.nome}</span>
      </button>
    );

    return (
      <li key={g.id}>
        {nivel === 0 && acoesRaiz ? (
          <div className="flex items-center gap-1">
            {botaoPasta}
            {acoesRaiz(g)}
          </div>
        ) : (
          botaoPasta
        )}
        {aberto && (
          <ul>
            {novaPasta?.paiId === g.id && (
              <li
                className="flex items-center gap-1.5 py-1 pr-2"
                style={{ paddingLeft: (nivel + 1) * 12 + 4 }}
              >
                <Folder className="h-4 w-4 shrink-0 text-ds-fg-accent" aria-hidden />
                <input
                  autoFocus
                  aria-label="Nome da nova pasta"
                  placeholder="Nome da nova pasta"
                  value={novaPasta.nome}
                  onChange={(e) => setNovaPasta({ paiId: g.id, nome: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') concluirNovaPasta();
                    if (e.key === 'Escape') setNovaPasta(null);
                  }}
                  onBlur={concluirNovaPasta}
                  className="min-w-0 flex-1 rounded-md border border-ds-border bg-ds-bg px-2 py-1 text-sm text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
                />
              </li>
            )}
            {g.filhos.map((f) => renderGrupo(f, nivel + 1, g.filhos))}
            {visiveis
              .filter((p) => p.grupoId === g.id)
              .map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSelecionar(p.id)}
                    onDoubleClick={onEditarProcesso ? () => onEditarProcesso(p.id) : undefined}
                    draggable={onMover ? true : undefined}
                    onDragStart={
                      onMover
                        ? (e) => {
                            e.dataTransfer.setData(TIPO_ARRASTO, p.id);
                            e.dataTransfer.effectAllowed = 'move';
                          }
                        : undefined
                    }
                    onDragEnd={onMover ? limparAlvos : undefined}
                    onDragOver={
                      onMover
                        ? (e) => {
                            if (!ehArrastoDeProcesso(e)) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (processoAlvo !== p.id) setProcessoAlvo(p.id);
                          }
                        : undefined
                    }
                    onDragLeave={
                      onMover
                        ? () => setProcessoAlvo((atual) => (atual === p.id ? null : atual))
                        : undefined
                    }
                    onDrop={
                      onMover
                        ? (e) => {
                            e.preventDefault();
                            limparAlvos();
                            soltarSobre(e.dataTransfer.getData(TIPO_ARRASTO), p);
                          }
                        : undefined
                    }
                    // Nome completo, que a árvore corta com reticências
                    title={[p.codigo, p.nome].filter(Boolean).join(' ')}
                    className={cn(
                      processoAlvo === p.id &&
                        "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-ds-accent before:content-['']",
                      'relative flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus',
                      p.id === selecionadoId
                        ? 'bg-ds-bg-selected font-medium text-ds-fg-accent'
                        : 'text-ds-fg-secondary hover:bg-ds-bg-subtle hover:text-ds-fg'
                    )}
                    style={{ paddingLeft: (nivel + 1) * 12 + 22 }}
                  >
                    <Workflow className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="flex-1 truncate">
                      {p.codigo} {p.nome}
                    </span>
                    <span
                      className={cn('h-2 w-2 shrink-0 rounded-full', BADGE_STATUS[p.status].ponto)}
                      title={BADGE_STATUS[p.status].rotulo}
                    />
                  </button>
                </li>
              ))}
          </ul>
        )}
      </li>
    );
  };

  if (termo && visiveis.length === 0) {
    return (
      <p className="px-2 py-6 text-center text-sm text-ds-fg-muted">
        Nenhum processo encontrado para “{busca}”.
      </p>
    );
  }

  return <ul className="space-y-0.5">{grupos.map((g) => renderGrupo(g, 0, grupos))}</ul>;
}
