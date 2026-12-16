import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/hooks/use-toast';
import { textoDoErro } from '@/errors/erroTraduzivel';
import { empresasService, totaisEmpresas } from '@/services/empresasService';
import { plural } from '@/utils/plural';
import type {
  EmpresaImportada,
  PeriodoSolucao,
  PeriodoSolucaoInput,
  SalvarEmpresaInput,
  SalvarInformacoesInput,
  SolucaoAmsInput,
} from '@/types/empresas';

/** Tela nova de Empresas; o legado (useEmpresas) usa a chave 'empresas' */
const CHAVE = ['empresas-cadastro'];

/** Lista da tela Empresas, com os totais dos cartões */
export function useEmpresasCadastro() {
  const query = useQuery({
    queryKey: [...CHAVE, 'lista'],
    queryFn: () => empresasService.listar(),
    staleTime: 5 * 60 * 1000,
  });
  const empresas = useMemo(() => query.data ?? [], [query.data]);

  return {
    empresas,
    totais: useMemo(() => totaisEmpresas(empresas), [empresas]),
    isLoading: query.isLoading,
    error: query.error as Error | null,
    recarregar: query.refetch,
  };
}

/** Detalhe de uma empresa e o que a transição permite editar nesta tela */
export function useEmpresaCadastro(empresaId: string | undefined) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation();

  const query = useQuery({
    queryKey: [...CHAVE, 'detalhe', empresaId],
    queryFn: () => empresasService.carregar(empresaId!),
    enabled: !!empresaId,
    staleTime: 5 * 60 * 1000,
  });

  // A gravação é feita em partes: com erro, parte pode ter sido gravada
  const recarregar = () => queryClient.invalidateQueries({ queryKey: CHAVE });
  const avisarErro = (titulo: string) => (err: Error) =>
    toast({ title: titulo, description: textoDoErro(err, t), variant: 'destructive' });

  const salvarSolucoes = useMutation({
    mutationFn: (solucoes: SolucaoAmsInput[]) => empresasService.salvarSolucoes(solucoes),
    onSuccess: () => toast({ title: t('avisos.empresas.amsSalvos') }),
    onError: avisarErro(t('avisos.empresas.erroAms')),
    onSettled: recarregar,
  });

  const salvarInformacoes = useMutation({
    mutationFn: (input: SalvarInformacoesInput) =>
      empresasService.salvarInformacoes(empresaId!, input),
    onSuccess: () => toast({ title: t('avisos.empresas.informacoesSalvas') }),
    onError: avisarErro(t('avisos.empresas.erroInformacoes')),
    onSettled: recarregar,
  });

  const salvarEmpresa = useMutation({
    mutationFn: (input: SalvarEmpresaInput) => empresasService.salvarEmpresa(empresaId!, input),
    onSuccess: () => toast({ title: t('avisos.empresas.empresaSalva') }),
    onError: avisarErro(t('avisos.empresas.erroSalvarEmpresa')),
    onSettled: recarregar,
  });

  const alterarStatus = useMutation({
    mutationFn: ({
      status,
      justificativa,
    }: {
      status: 'ativo' | 'inativo';
      justificativa: string | null;
    }) => empresasService.alterarStatus(empresaId!, status, justificativa),
    onSuccess: (_r, { status }) =>
      toast({
        title: t(
          status === 'inativo'
            ? 'avisos.empresas.empresaInativada'
            : 'avisos.empresas.empresaReativada'
        ),
      }),
    onError: avisarErro(t('avisos.empresas.erroStatus')),
    onSettled: recarregar,
  });

  const salvarPeriodoSolucao = useMutation({
    mutationFn: ({
      original,
      alteracao,
    }: {
      original: PeriodoSolucao;
      alteracao: PeriodoSolucaoInput;
    }) => empresasService.salvarPeriodoSolucao(original, alteracao),
    onSuccess: () => toast({ title: t('avisos.empresas.periodoSalvo') }),
    onError: avisarErro(t('avisos.empresas.erroPeriodo')),
    onSettled: recarregar,
  });

  return {
    empresa: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error as Error | null,
    salvarSolucoes: salvarSolucoes.mutateAsync,
    salvarInformacoes: salvarInformacoes.mutateAsync,
    salvarPeriodoSolucao: salvarPeriodoSolucao.mutateAsync,
    salvarEmpresa: salvarEmpresa.mutateAsync,
    alterarStatus: alterarStatus.mutateAsync,
    recarregar,
    isSalvando:
      salvarSolucoes.isPending ||
      salvarInformacoes.isPending ||
      salvarPeriodoSolucao.isPending ||
      salvarEmpresa.isPending ||
      alterarStatus.isPending,
  };
}

/** Nova empresa pela tela nova (nasce no modelo múltiplo); devolve o id */
export function useCriarEmpresa() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation();

  const criar = useMutation({
    mutationFn: (input: SalvarEmpresaInput) => empresasService.salvarEmpresa(null, input),
    onSuccess: () => {
      toast({ title: t('avisos.empresas.empresaCriada') });
      return queryClient.invalidateQueries({ queryKey: CHAVE });
    },
    onError: (err: Error) =>
      toast({
        title: t('avisos.empresas.erroCriarEmpresa'),
        description: textoDoErro(err, t),
        variant: 'destructive',
      }),
  });

  return { criar: criar.mutateAsync, isCriando: criar.isPending };
}

/** Importação da planilha de empresas (Fase 6, seção 7) */
export function useImportarEmpresas() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation();

  const importar = useMutation({
    mutationFn: (itens: EmpresaImportada[]) => empresasService.importar(itens),
    onSuccess: (_r, itens) =>
      toast({ title: plural(t, 'avisos.empresas.importadas', itens.length) }),
    onError: (err: Error) =>
      toast({
        title: t('avisos.empresas.erroImportar'),
        description: textoDoErro(err, t),
        variant: 'destructive',
      }),
    // No erro, as linhas anteriores ficam gravadas
    onSettled: () => queryClient.invalidateQueries({ queryKey: CHAVE }),
  });

  return { importar: importar.mutateAsync };
}

/** Diferenças entre o cadastro novo e o atual (aviso da tela; P8) */
export function useConferenciaSincronizacao() {
  const query = useQuery({
    queryKey: [...CHAVE, 'conferencia'],
    queryFn: () => empresasService.conferirSincronizacao(),
    staleTime: 5 * 60 * 1000,
  });
  return {
    divergencias: useMemo(() => query.data ?? [], [query.data]),
    error: query.error as Error | null,
  };
}
