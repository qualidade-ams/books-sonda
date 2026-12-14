/**
 * Aviso da tela atual de empresas ao desmarcar um produto: se a solução deixa de ser
 * contratada e um banco ativo cobre produtos dela, pergunta antes de salvar (decisão de
 * 14/12/2026: avisa e deixa seguir). Desmarcar encerra o período da solução na tela nova.
 */
import { useCallback, useRef, useState } from 'react';
import { empresasService } from '@/services/empresasService';
import type { BancoCobrindoSolucao } from '@/types/empresas';

/** Produto da tela atual → solução (mesma regra de sinc_empresa_produtos) */
const solucaoDoProduto = (produto: string) =>
  produto.toUpperCase() === 'COMEX' ? 'COMEX' : 'FISCAIS';

/** Soluções que nenhum produto marcado leva mais */
export function solucoesQueSaem(antes: string[], depois: string[]): string[] {
  const ficam = new Set(depois.map(solucaoDoProduto));
  return [...new Set(antes.map(solucaoDoProduto))].filter((s) => !ficam.has(s));
}

export function useConfirmarSolucaoCancelada() {
  const [bancos, setBancos] = useState<BancoCobrindoSolucao[] | null>(null);
  const resolver = useRef<((seguir: boolean) => void) | null>(null);

  /** true = pode salvar */
  const confirmar = useCallback(
    async (empresaId: string, antes: string[], depois: string[]): Promise<boolean> => {
      const saem = solucoesQueSaem(antes, depois);
      if (saem.length === 0) return true;

      let cobrindo: BancoCobrindoSolucao[];
      try {
        cobrindo = await empresasService.bancosQueCobremSolucoes(empresaId, saem);
      } catch (erro) {
        console.error('Falha ao verificar os bancos da solução:', (erro as Error).message);
        return true;
      }
      if (cobrindo.length === 0) return true;

      return new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setBancos(cobrindo);
      });
    },
    []
  );

  const responder = useCallback((seguir: boolean) => {
    resolver.current?.(seguir);
    resolver.current = null;
    setBancos(null);
  }, []);

  return { confirmar, bancos, responder };
}
