import { useState } from 'react';
import { fluxoParaGravar, mesmoFluxo } from '@/components/admin/fluxosProcessos/utils';
import type {
  DadosEditaveisProcesso,
  DetalheProcesso,
  FluxoProcesso,
  NoMapa,
  Processo,
  SalvarProcessoInput,
} from '@/types/fluxosProcessos';

interface Conteudo {
  dados: DadosEditaveisProcesso;
  fluxo: FluxoProcesso;
  mapaMental: NoMapa | null;
}

interface Estado {
  processoId: string;
  /** updated_at que a gravação confere (o da última leitura ou gravação) */
  base: string;
  /** updated_at do detalhe na última sincronização com o banco */
  lidoEm: string;
  original: Conteudo;
  atual: Conteudo;
}

const dadosEditaveis = (p: Processo): DadosEditaveisProcesso => ({
  codigo: p.codigo,
  nome: p.nome,
  donoCargoId: p.donoCargoId,
  objetivo: p.objetivo,
  escopo: p.escopo,
  gatilho: p.gatilho,
  indicadores: p.indicadores,
  regras: p.regras,
});

const doBanco = (p: Processo, d: DetalheProcesso): Estado => {
  const conteudo = { dados: dadosEditaveis(p), fluxo: d.fluxo, mapaMental: d.mapaMental };
  return {
    processoId: p.id,
    base: d.atualizadoEm,
    lidoEm: d.atualizadoEm,
    original: conteudo,
    atual: conteudo,
  };
};

const foiAlterado = (e: Estado) =>
  JSON.stringify(e.original.dados) !== JSON.stringify(e.atual.dados) ||
  !mesmoFluxo(e.original.fluxo, e.atual.fluxo) ||
  JSON.stringify(e.original.mapaMental) !== JSON.stringify(e.atual.mapaMental);

/**
 * Edição local do processo escolhido (dados, fluxo e mapa mental) até salvar. Parte do banco; se
 * o banco mudar sem edição local pendente, acompanha. Com edição pendente, mantém a edição e a
 * gravação confere o updated_at lido antes, para não sobrescrever o que outra pessoa salvou.
 */
export function useRascunhoProcesso(
  processo: Processo | undefined,
  detalhe: DetalheProcesso | null
) {
  const [estado, setEstado] = useState<Estado | null>(null);

  let atual: Estado | null = null;
  if (processo && detalhe) {
    const reiniciar =
      !estado ||
      estado.processoId !== processo.id ||
      (estado.lidoEm !== detalhe.atualizadoEm && !foiAlterado(estado));
    atual = reiniciar ? doBanco(processo, detalhe) : estado;
    if (reiniciar) setEstado(atual);
  }

  const mudar = (fn: (c: Conteudo) => Conteudo) =>
    setEstado((e) => (e ? { ...e, atual: fn(e.atual) } : e));

  return {
    /** Processo com os dados editados (status, versão e autoria vêm sempre do banco) */
    processo: atual && processo ? { ...processo, ...atual.atual.dados } : null,
    fluxo: atual?.atual.fluxo ?? { nodes: [], edges: [] },
    mapaMental: atual?.atual.mapaMental ?? null,
    alterado: atual ? foiAlterado(atual) : false,
    alterarDados: (campos: Partial<Processo>) =>
      mudar((c) => {
        const dados = { ...c.dados };
        (Object.keys(dados) as (keyof DadosEditaveisProcesso)[]).forEach((k) => {
          if (k in campos) (dados as Record<string, unknown>)[k] = campos[k];
        });
        return { ...c, dados };
      }),
    alterarFluxo: (fn: (f: FluxoProcesso) => FluxoProcesso) =>
      mudar((c) => ({ ...c, fluxo: fn(c.fluxo) })),
    alterarMapa: (mapaMental: NoMapa | null) => mudar((c) => ({ ...c, mapaMental })),
    paraGravar: (): SalvarProcessoInput => ({
      dados: atual?.atual.dados as DadosEditaveisProcesso,
      fluxo: fluxoParaGravar(atual?.atual.fluxo ?? { nodes: [], edges: [] }),
      mapaMental: atual?.atual.mapaMental ?? null,
      atualizadoEmEsperado: atual?.base as string,
    }),
    // lidoEm fica: quando a recarga do detalhe chegar, o rascunho (sem alteração) acompanha o banco
    marcarSalvo: (novoAtualizadoEm: string) =>
      setEstado((e) => (e ? { ...e, base: novoAtualizadoEm, original: e.atual } : e)),
    descartar: () => setEstado(processo && detalhe ? doBanco(processo, detalhe) : null),
  };
}
