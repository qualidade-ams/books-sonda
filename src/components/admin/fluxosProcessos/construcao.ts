// Peças do fluxo criadas pelo editor: documentação vazia, raia e conexão com o estilo padrão.
import { MarkerType } from '@xyflow/react';
import type {
  ArestaFluxo,
  CargoProcesso,
  DocumentacaoEtapa,
  NoFluxo,
} from '@/types/fluxosProcessos';

export function docVazia(parcial: Partial<DocumentacaoEtapa> = {}): DocumentacaoEtapa {
  return {
    descricao: '',
    raci: {},
    prazo: '',
    entradas: [],
    saidas: [],
    sistemas: [],
    anexos: [],
    ...parcial,
  };
}

export const raia = (
  id: string,
  cargo: CargoProcesso | undefined,
  x: number,
  y: number,
  width: number,
  height: number
): NoFluxo => ({
  id,
  type: 'raia',
  position: { x, y },
  width,
  height,
  zIndex: -1,
  draggable: false,
  data: { rotulo: cargo?.nome ?? 'Nova raia', ...(cargo ? { cargoId: cargo.id } : {}) },
});

export const ESTILO_ARESTA: Partial<ArestaFluxo> = {
  type: 'smoothstep',
  markerEnd: { type: MarkerType.ArrowClosed, color: '#6b7280' },
  labelStyle: { fontSize: 11, fontWeight: 600, fill: '#374151' },
  labelBgStyle: { fill: '#ffffff' },
  labelBgPadding: [4, 2],
  labelBgBorderRadius: 4,
};

export const conexao = (
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  label?: string
): ArestaFluxo => ({
  ...ESTILO_ARESTA,
  id: `e-${source}-${target}`,
  source,
  sourceHandle,
  target,
  targetHandle,
  label,
});
