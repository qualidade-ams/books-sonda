// Fluxos de Processos: árvore de grupos, cargos, processos (fluxo BPMN, documentação, RACI e
// mapa mental) e versões. Tabelas processos_grupos, processos_cargos, processos e processos_versoes.
import type { Edge, Node } from '@xyflow/react';

export type PapelRaci = 'R' | 'A' | 'C' | 'I';
export type StatusProcesso = 'rascunho' | 'em_revisao' | 'publicado';
export type TipoNo =
  | 'inicio'
  | 'fim'
  | 'link'
  | 'intermediario'
  | 'tarefa'
  | 'decisao'
  | 'paralelo'
  | 'inclusivo'
  | 'raia';
export type PosicaoRotulo = 'acima' | 'esquerda' | 'abaixo' | 'direita';

/** Ação do fluxo de aprovação (processo_mudar_status) */
export type AcaoStatusProcesso =
  'enviar_revisao' | 'devolver' | 'publicar' | 'nova_versao' | 'descartar_versao';

export interface CargoProcesso {
  id: string;
  nome: string;
}

export interface AnexoEtapa {
  id: string;
  nome: string;
  tamanho: string;
  /** Caminho no bucket processos-anexos */
  caminho?: string;
}

export interface DocumentacaoEtapa {
  descricao: string;
  /** Chave: id do cargo */
  raci: Record<string, PapelRaci>;
  prazo: string;
  entradas: string[];
  saidas: string[];
  sistemas: string[];
  anexos: AnexoEtapa[];
}

export interface DadosNo {
  [chave: string]: unknown;
  rotulo: string;
  posicaoRotulo?: PosicaoRotulo;
  processoVinculadoId?: string;
  cargoId?: string;
  doc?: DocumentacaoEtapa;
}

export type NoFluxo = Node<DadosNo>;
export type ArestaFluxo = Edge;

export interface FluxoProcesso {
  nodes: NoFluxo[];
  edges: ArestaFluxo[];
}

/** Nó do mapa mental (árvore livre) */
export interface NoMapa {
  id: string;
  rotulo: string;
  filhos: NoMapa[];
}

export interface VersaoProcesso {
  versao: string;
  status: StatusProcesso;
  autor: string;
  data: string;
  observacao: string;
}

/** Dados do processo (sem o fluxo e o mapa, que vêm no detalhe) */
export interface Processo {
  id: string;
  /** Vazio nos processos do ARPO sem código */
  codigo: string;
  nome: string;
  grupoId: string;
  status: StatusProcesso;
  versao: string;
  /** Vazio = sem dono */
  donoCargoId: string;
  objetivo: string;
  escopo: string;
  gatilho: string;
  indicadores: string[];
  regras: string[];
  atualizadoEm: string;
  /** Nome de quem alterou por último; nulo na carga do ARPO */
  atualizadoPor: string | null;
}

export interface GrupoArvore {
  id: string;
  nome: string;
  filhos: GrupoArvore[];
}

export interface EstruturaProcessos {
  grupos: GrupoArvore[];
  cargos: CargoProcesso[];
  processos: Processo[];
}

export interface DetalheProcesso {
  fluxo: FluxoProcesso;
  /** Nulo = gerado do fluxo ao abrir a aba */
  mapaMental: NoMapa | null;
  versoes: VersaoProcesso[];
  /** updated_at da linha: controle de edição simultânea */
  atualizadoEm: string;
}

/** Campos do processo que a tela edita */
export type DadosEditaveisProcesso = Pick<
  Processo,
  'codigo' | 'nome' | 'donoCargoId' | 'objetivo' | 'escopo' | 'gatilho' | 'indicadores' | 'regras'
>;

export interface SalvarProcessoInput {
  dados: DadosEditaveisProcesso;
  fluxo: FluxoProcesso;
  mapaMental: NoMapa | null;
  /** atualizadoEm lido no detalhe; se a linha mudou desde então, a gravação é recusada */
  atualizadoEmEsperado: string;
}

export interface NovoProcessoInput {
  codigo: string;
  nome: string;
  grupoId: string;
  donoCargoId: string;
}

/** Link público de uma pasta principal (sem login, só leitura) */
export type AcaoLinkPublico = 'desativar' | 'ativar' | 'regenerar';

export interface LinkPublicoPasta {
  grupoId: string;
  token: string;
  ativo: boolean;
}

/** O que o link público mostra: a pasta, as subpastas e os processos na última versão publicada */
export interface EstruturaPublica {
  raiz: { id: string; nome: string };
  grupos: GrupoArvore[];
  cargos: CargoProcesso[];
  processos: Processo[];
}

export interface DetalhePublico {
  versao: string;
  fluxo: FluxoProcesso;
  mapaMental: NoMapa | null;
}
