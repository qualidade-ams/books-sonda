import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { fluxosProcessosService } from '@/services/fluxosProcessosService';
import type {
  AcaoStatusProcesso,
  NovoProcessoInput,
  SalvarProcessoInput,
} from '@/types/fluxosProcessos';

/** Primeiro item de todas as chaves da tela (useAtualizarAoAbrir) */
export const CHAVE_FLUXOS_PROCESSOS = 'fluxos-processos';
const CHAVE_ESTRUTURA = [CHAVE_FLUXOS_PROCESSOS, 'estrutura'];

const AVISO_ACAO: Record<AcaoStatusProcesso, string> = {
  enviar_revisao: 'Enviado para revisão',
  devolver: 'Devolvido para ajustes',
  publicar: 'Aprovado e publicado',
  nova_versao: 'Nova versão em elaboração',
};

/** Tela Fluxos de Processos: árvore, cargos e processos, com criar, salvar e mudar status */
export function useFluxosProcessos() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const recarregar = () => queryClient.invalidateQueries({ queryKey: [CHAVE_FLUXOS_PROCESSOS] });
  const avisarErro = (titulo: string) => (err: Error) =>
    toast({ title: titulo, description: err.message, variant: 'destructive' });

  const query = useQuery({
    queryKey: CHAVE_ESTRUTURA,
    queryFn: () => fluxosProcessosService.carregarEstrutura(),
    staleTime: 5 * 60 * 1000,
  });

  const criar = useMutation({
    mutationFn: (input: NovoProcessoInput) => fluxosProcessosService.criar(input),
    onSuccess: () => {
      recarregar();
      toast({ title: 'Processo criado', description: 'O processo é um rascunho na versão 0.1.' });
    },
    onError: avisarErro('Erro ao criar o processo'),
  });

  const salvar = useMutation({
    mutationFn: ({ id, input }: { id: string; input: SalvarProcessoInput }) =>
      fluxosProcessosService.salvar(id, input),
    onSuccess: () => {
      recarregar();
      toast({ title: 'Alterações salvas' });
    },
    onError: avisarErro('Erro ao salvar o processo'),
  });

  const mudarStatus = useMutation({
    mutationFn: ({
      id,
      acao,
      observacao,
    }: {
      id: string;
      acao: AcaoStatusProcesso;
      observacao?: string;
    }) => fluxosProcessosService.mudarStatus(id, acao, observacao),
    onSuccess: (_, { acao }) => {
      recarregar();
      toast({ title: AVISO_ACAO[acao] });
    },
    onError: avisarErro('Erro ao mudar o status'),
  });

  return {
    grupos: query.data?.grupos ?? [],
    cargos: query.data?.cargos ?? [],
    processos: query.data?.processos ?? [],
    isLoading: query.isLoading,
    error: query.error as Error | null,
    recarregar,
    criar: criar.mutateAsync,
    isCriando: criar.isPending,
    salvar: (id: string, input: SalvarProcessoInput) => salvar.mutateAsync({ id, input }),
    isSalvando: salvar.isPending,
    mudarStatus: (id: string, acao: AcaoStatusProcesso, observacao?: string) =>
      mudarStatus.mutateAsync({ id, acao, observacao }),
    isMudandoStatus: mudarStatus.isPending,
    /** Envia o arquivo ao Storage; o anexo entra na etapa e é gravado ao salvar */
    enviarAnexo: (processoId: string, arquivo: File) =>
      fluxosProcessosService.enviarAnexo(processoId, arquivo),
    abrirAnexo: async (caminho: string) => {
      try {
        const url = await fluxosProcessosService.linkDoAnexo(caminho);
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch (err) {
        avisarErro('Erro ao abrir o anexo')(err as Error);
      }
    },
  };
}

/** Fluxo, mapa mental e versões do processo escolhido */
export function useDetalheProcesso(processoId: string | null) {
  const query = useQuery({
    queryKey: [CHAVE_FLUXOS_PROCESSOS, 'detalhe', processoId],
    queryFn: () => fluxosProcessosService.carregarDetalhe(processoId as string),
    enabled: !!processoId,
  });

  return {
    detalhe: query.data ?? null,
    isLoading: query.isLoading && !!processoId,
    error: query.error as Error | null,
  };
}
