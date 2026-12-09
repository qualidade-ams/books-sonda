import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { fluxosProcessosService } from '@/services/fluxosProcessosService';
import type {
  AcaoLinkPublico,
  AcaoStatusProcesso,
  LinkPublicoPasta,
  NovoProcessoInput,
  SalvarProcessoInput,
} from '@/types/fluxosProcessos';

/** Primeiro item de todas as chaves da tela (useAtualizarAoAbrir) */
export const CHAVE_FLUXOS_PROCESSOS = 'fluxos-processos';
const CHAVE_ESTRUTURA = [CHAVE_FLUXOS_PROCESSOS, 'estrutura'];
const CHAVE_LINKS = [CHAVE_FLUXOS_PROCESSOS, 'links-publicos'];
/** Página pública (sem login): fora da chave da tela administrativa */
const CHAVE_PUBLICO = 'fluxos-processos-publico';

const AVISO_LINK: Record<AcaoLinkPublico, string> = {
  desativar: 'Link público desativado',
  ativar: 'Link público reativado',
  regenerar: 'Novo link público gerado',
};

const AVISO_ACAO: Record<AcaoStatusProcesso, string> = {
  enviar_revisao: 'Enviado para revisão',
  devolver: 'Devolvido para ajustes',
  publicar: 'Publicado',
  nova_versao: 'Nova versão em elaboração',
  descartar_versao: 'Versão descartada',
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

/** Links públicos das pastas principais, por pasta, com desativar, reativar e trocar */
export function useLinksPublicos() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const query = useQuery({
    queryKey: CHAVE_LINKS,
    queryFn: () => fluxosProcessosService.listarLinksPublicos(),
    staleTime: 5 * 60 * 1000,
  });

  const alterar = useMutation({
    mutationFn: ({ grupoId, acao }: { grupoId: string; acao: AcaoLinkPublico }) =>
      fluxosProcessosService.alterarLinkPublico(grupoId, acao),
    onSuccess: (_, { acao }) => {
      queryClient.invalidateQueries({ queryKey: CHAVE_LINKS });
      toast({ title: AVISO_LINK[acao] });
    },
    onError: (err: Error) =>
      toast({
        title: 'Erro ao alterar o link público',
        description: err.message,
        variant: 'destructive',
      }),
  });

  return {
    links: new Map<string, LinkPublicoPasta>((query.data ?? []).map((l) => [l.grupoId, l])),
    alterar: (grupoId: string, acao: AcaoLinkPublico) => alterar.mutateAsync({ grupoId, acao }),
    isAlterando: alterar.isPending,
  };
}

/** Pasta aberta pelo link público; indisponível = link inexistente ou desativado */
export function useProcessosPublicos(token: string) {
  const query = useQuery({
    queryKey: [CHAVE_PUBLICO, token],
    queryFn: () => fluxosProcessosService.carregarPublico(token),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  return {
    estrutura: query.data ?? null,
    isLoading: query.isLoading,
    indisponivel: query.isSuccess && !query.data,
    error: query.error as Error | null,
  };
}

/** Fluxo e mapa do processo escolhido no link público */
export function useDetalhePublico(token: string, processoId: string | null) {
  const query = useQuery({
    queryKey: [CHAVE_PUBLICO, token, 'detalhe', processoId],
    queryFn: () => fluxosProcessosService.carregarDetalhePublico(token, processoId as string),
    enabled: !!processoId,
    staleTime: 5 * 60 * 1000,
  });

  return {
    detalhe: query.data ?? null,
    isLoading: query.isLoading && !!processoId,
    error: query.error as Error | null,
  };
}
