// Detalhe da empresa na tela nova de Empresas. Desde a virada (Fase 6) toda a empresa é editada
// aqui: identidade, soluções, grupos, anexos, Book, status, contrato e bancos.
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Power,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import AdminLayout from '@/components/admin/LayoutAdmin';
import { DsPage } from '@/components/ds/DsPage';
import { FaixaPagina } from '@/components/ds/FaixaPagina';
import { Callout } from '@/components/ds/Callout';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { EmptyState } from '@/components/ds/EmptyState';
import { DicasContext } from '@/components/ds/Dicas';
import { atraso } from '@/components/ds/Visual';
import { botaoVidro, faixaDasAbas } from '@/components/ds/estilos';
import { IdentidadeEmpresa } from '@/components/admin/empresas/IdentidadeEmpresa';
import { EdicaoAmsProjetos } from '@/components/admin/empresas/EdicaoAmsProjetos';
import { HistoricoSolucoes } from '@/components/admin/empresas/HistoricoSolucoes';
import { AbaInformacoes } from '@/components/admin/empresas/AbaInformacoes';
import { AbaBancos } from '@/components/admin/empresas/AbaBancos';
import { EdicaoBanco } from '@/components/admin/empresas/EdicaoBanco';
import { AbaContatos } from '@/components/admin/empresas/AbaContatos';
import { AbaBook } from '@/components/admin/empresas/AbaBook';
import { EdicaoIdentidade } from '@/components/admin/empresas/EdicaoIdentidade';
import { EdicaoBook } from '@/components/admin/empresas/EdicaoBook';
import { SegmentedTabs } from '@/components/ds/SegmentedTabs';
import { useEmpresaCadastro, useEmpresasCadastro } from '@/hooks/useEmpresasCadastro';
import { useEmpresaAnexos } from '@/hooks/useEmpresaAnexos';
import { useGruposResponsaveis } from '@/hooks/useGruposResponsaveis';
import { useRamosAtividade } from '@/hooks/useRamosAtividade';
import { useBancosHorasCadastro } from '@/hooks/useBancosHorasCadastro';
import { useCatalogo } from '@/hooks/useCatalogo';
import { useBookTemplates } from '@/hooks/useBookTemplates';
import { usePermissions } from '@/hooks/usePermissions';
import { useAtualizarAoAbrir } from '@/hooks/useAtualizarAoAbrir';
import { cn } from '@/lib/utils';
import type { Anexo, ModeloEmpresa, SalvarEmpresaInput } from '@/types/empresas';
import type { BancoCadastro } from '@/types/bancosHorasCadastro';
import type { Catalogo } from '@/types/catalogo';
import type { EmpresaAnexo } from '@/services/empresaAnexosService';

type Edicao =
  | { tipo: 'identidade' }
  | { tipo: 'book' }
  | { tipo: 'ams' }
  | { tipo: 'historico' }
  | { tipo: 'banco'; banco: BancoCadastro | null }
  | null;

/** Rótulo do campo (traduzido) → chave do texto do "i" */
const DICAS: [string, string][] = [
  ['empresasCadastro.identidade.nomeCompleto', 'nomeCompleto'],
  ['empresasCadastro.identidade.nomeAbreviado', 'nomeAbreviado'],
  ['empresasCadastro.identidade.grupoEmpresarial', 'grupoEmpresarial'],
  ['empresasCadastro.identidade.vigencia', 'vigencia'],
  ['empresasCadastro.identidade.solucoes', 'solucoes'],
  ['empresasCadastro.identidade.emailCs', 'emailCs'],
  ['empresasCadastro.identidade.emailComercial', 'emailComercial'],
  ['empresasCadastro.identidade.emailTm', 'emailTm'],
  ['empresasCadastro.identidade.gruposResponsaveis', 'gruposResponsaveis'],
  ['empresasCadastro.book.tipoCobranca', 'tipoCobranca'],
  ['empresasCadastro.identidade.observacao', 'observacao'],
  ['empresasCadastro.identidade.anexos', 'anexos'],
  ['empresasCadastro.informacoes.idAranda', 'idAranda'],
  ['empresasCadastro.informacoes.nomesOrganizacoes', 'nomesOrganizacoes'],
  ['empresasCadastro.informacoes.ramo', 'ramo'],
  ['empresasCadastro.informacoes.ramoSecundario', 'ramoSecundario'],
  ['empresasCadastro.informacoes.descricaoAtividade', 'descricaoAtividade'],
  ['empresasCadastro.informacoes.modalidade', 'modalidade'],
  ['empresasCadastro.informacoes.edocs', 'edocs'],
  ['empresasCadastro.informacoes.atualizacao', 'atualizacao'],
  ['empresasCadastro.informacoes.atualizacoesAno', 'atualizacoesAno'],
  ['empresasCadastro.informacoes.dba', 'dba'],
  ['empresasCadastro.informacoes.horasAtendimento', 'horasAtendimento'],
  ['empresasCadastro.informacoes.horasMonitoramento', 'horasMonitoramento'],
  ['empresasCadastro.informacoes.bancoDados', 'bancoDados'],
  ['empresasCadastro.bancos.baseline', 'baseline'],
  ['empresasCadastro.bancos.repasse', 'repasse'],
  ['empresasCadastro.edicaoBanco.nome', 'nomeBanco'],
  ['empresasCadastro.edicaoBanco.descricao', 'descricaoBanco'],
  ['empresasCadastro.edicaoBanco.tipoContrato', 'tipoContrato'],
  ['empresasCadastro.edicaoBanco.periodoApuracao', 'periodoApuracao'],
  ['empresasCadastro.edicaoBanco.inicioVigencia', 'inicioVigencia'],
  ['empresasCadastro.edicaoBanco.fimVigencia', 'fimVigencia'],
  ['empresasCadastro.edicaoBanco.diaInicio', 'diaInicio'],
  ['empresasCadastro.edicaoBanco.diaFim', 'diaFim'],
  ['empresasCadastro.edicaoBanco.regras', 'regras'],
  ['empresasCadastro.edicaoBanco.baseline', 'baseline'],
  ['empresasCadastro.edicaoBanco.repasse', 'repasse'],
  ['empresasCadastro.edicaoBanco.credito', 'credito'],
  ['empresasCadastro.edicaoBanco.repassePorPeriodo', 'repassePorPeriodo'],
  ['empresasCadastro.edicaoBanco.mesesPorPeriodo', 'mesesPorPeriodo'],
  ['empresasCadastro.edicaoBanco.periodosAteZerar', 'periodosAteZerar'],
  ['empresasCadastro.edicaoBanco.dentroPeriodo', 'dentroPeriodo'],
  ['empresasCadastro.edicaoBanco.entrePeriodos', 'entrePeriodos'],
  ['empresasCadastro.edicaoBanco.taxa', 'taxa'],
  ['empresasCadastro.edicaoBanco.tipoHora', 'tipoHora'],
  ['empresasCadastro.edicaoBanco.escopo', 'escopo'],
  ['empresasCadastro.edicaoBanco.itemConfiguracao', 'itemConfiguracao'],
  ['empresasCadastro.edicaoBanco.valor', 'valor'],
  ['empresasCadastro.edicaoBanco.consome', 'consome'],
  ['empresasCadastro.book.tipoBook', 'tipoBook'],
  ['empresasCadastro.book.templatePadrao', 'templatePadrao'],
  ['empresasCadastro.book.linkSharepoint', 'linkSharepoint'],
  ['empresasCadastro.book.personalizado', 'bookPersonalizado'],
  ['empresasCadastro.book.anexo', 'anexoBook'],
  ['empresasCadastro.book.consolidadora', 'consolidadora'],
  ['empresasCadastro.book.metaSla', 'metaSla'],
  ['empresasCadastro.book.minimoSla', 'minimoSla'],
];

const TOM_DO_MODELO: Record<ModeloEmpresa, 'neutral' | 'warning' | 'info'> = {
  legado: 'neutral',
  multiplo: 'warning',
  liberada: 'info',
};

/** Selo em vidro, para a faixa escura */
function SeloTopo({
  tom,
  children,
}: {
  tom: 'success' | 'warning' | 'info' | 'neutral' | 'danger';
  children: ReactNode;
}) {
  const cores = {
    success: 'border-[#4CC77A]/35 bg-[#4CC77A]/10 text-[#4CC77A]',
    warning: 'border-[#F0A43A]/35 bg-[#F0A43A]/10 text-[#F0A43A]',
    info: 'border-[#00D4E8]/35 bg-[#00D4E8]/10 text-[#00D4E8]',
    danger: 'border-[#FF8A80]/35 bg-[#FF8A80]/10 text-[#FF8A80]',
    neutral: 'border-white/20 bg-white/[0.06] text-white/80',
  }[tom];
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium',
        cores
      )}
    >
      {children}
    </span>
  );
}

export default function EmpresaDetalhe() {
  useAtualizarAoAbrir(
    'empresas-cadastro',
    'bancos-horas-cadastro',
    'empresa-anexos',
    'catalogo',
    'grupos-aranda',
    'ramos-atividade'
  );
  const { t } = useTranslation();
  const { empresaId } = useParams();
  const { hasPermission } = usePermissions();
  const podeEditarEmpresa = hasPermission('empresas', 'edit');
  const podeEditarBancos = hasPermission('bancos_horas_parametros', 'edit');
  const soLeitura = !podeEditarEmpresa && !podeEditarBancos;
  const {
    empresa,
    isLoading,
    error,
    salvarSolucoes,
    salvarInformacoes,
    salvarPeriodoSolucao,
    salvarEmpresa,
    alterarStatus,
    recarregar,
  } = useEmpresaCadastro(empresaId);
  const { ramos } = useRamosAtividade();
  const bancosHook = useBancosHorasCadastro(empresaId);
  const { solucoes, produtos, modulos } = useCatalogo();
  const catalogo = useMemo<Catalogo>(
    () => ({ solucoes, produtos, modulos }),
    [solucoes, produtos, modulos]
  );
  // Sem id, o hook não busca a lista: os anexos salvos vêm com a empresa; aqui só o download e
  // os arquivos escolhidos na edição, que sobem depois de salvar
  const anexos = useEmpresaAnexos();
  const { grupos } = useGruposResponsaveis();
  const { empresas } = useEmpresasCadastro();
  const { bookTemplateOptions, getTemplateById } = useBookTemplates();
  const [editando, setEditando] = useState<Edicao>(null);
  const [aba, setAba] = useState('informacoes');
  const [status, setStatus] = useState<'inativar' | 'reativar' | null>(null);

  const dicas = useMemo(
    () =>
      Object.fromEntries(
        DICAS.map(([rotulo, dica]) => [t(rotulo), t(`empresasCadastro.dicas.${dica}`)])
      ),
    [t]
  );
  const baixar = (a: Anexo) =>
    anexos.downloadAnexo({ storage_path: a.storagePath, nome_original: a.nome } as EmpresaAnexo);

  const fecharIdentidade = () => {
    anexos.limparPendentes();
    setEditando(null);
  };
  /** Grava a empresa; só então mexe nos anexos (o erro da gravação mantém a edição aberta) */
  const salvarIdentidade = async (input: SalvarEmpresaInput, removidos: string[]) => {
    await salvarEmpresa(input);
    try {
      for (const id of removidos) await anexos.excluirAnexoSalvo(id);
      await anexos.uploadTodosPendentes(empresaId!);
    } finally {
      await recarregar();
      setEditando(null);
    }
  };
  const mudarStatus = async (novo: 'ativo' | 'inativo', justificativa: string | null) => {
    setStatus(null);
    try {
      await alterarStatus({ status: novo, justificativa });
    } catch {
      // O hook já avisou
    }
  };

  const voltar = (
    <Link to="/admin/empresas" className={cn(botaoVidro, 'h-9 md:h-8')}>
      <ArrowLeft className="h-4 w-4" /> {t('empresasCadastro.detalhe.voltar')}
    </Link>
  );

  const conteudo = () => {
    if (isLoading)
      return (
        <div
          className="space-y-4"
          role="status"
          aria-label={t('empresasCadastro.detalhe.carregando')}
        >
          <div className="h-40 animate-pulse rounded-2xl bg-ds-bg-subtle" />
          <div className="h-80 animate-pulse rounded-xl bg-ds-bg-surface" />
        </div>
      );
    if (error || !empresa)
      return (
        <>
          <FaixaPagina>
            <div className="pb-8 pt-1">{voltar}</div>
          </FaixaPagina>
          <div className="mt-4 rounded-xl border border-ds-border bg-ds-bg-surface p-4">
            {error ? (
              <Callout tom="danger" titulo={t('empresasCadastro.detalhe.erro')}>
                {t('fase3Comum.verifiqueConexao')}
              </Callout>
            ) : (
              <EmptyState
                icone={<AlertTriangle />}
                titulo={t('empresasCadastro.detalhe.naoEncontrada')}
              />
            )}
          </div>
        </>
      );

    // Um nível a mais: a edição ocupa a tela; "voltar" retorna para a empresa
    if (editando?.tipo === 'identidade')
      return (
        <EdicaoIdentidade
          empresa={empresa}
          solucoes={solucoes.filter((s) => s.ativo)}
          gruposDisponiveis={grupos.map((g) => ({
            id: g.id,
            nome: g.nome,
            descricao: g.descricao ?? null,
          }))}
          anexosPendentes={anexos.anexosPendentes.map((a) => ({
            id: a.id,
            nome: a.arquivo.name,
            tamanhoBytes: a.arquivo.size,
          }))}
          onAdicionarArquivos={anexos.adicionarArquivos}
          onRemoverPendente={anexos.removerAnexoPendente}
          onFechar={fecharIdentidade}
          onSalvar={salvarIdentidade}
        />
      );
    if (editando?.tipo === 'book')
      return (
        <EdicaoBook
          empresa={empresa}
          templates={bookTemplateOptions.map((o) => ({ valor: o.value, rotulo: o.label }))}
          consolidadoras={empresas.filter((e) => e.status === 'ativo')}
          onFechar={() => setEditando(null)}
          onSalvar={async (dados) => {
            await salvarEmpresa({ dados });
            setEditando(null);
          }}
        />
      );
    if (editando?.tipo === 'ams')
      return (
        <EdicaoAmsProjetos
          empresa={empresa}
          onFechar={() => setEditando(null)}
          onSalvar={salvarSolucoes}
        />
      );
    if (editando?.tipo === 'historico')
      return (
        <HistoricoSolucoes
          empresa={empresa}
          podeEditar={podeEditarEmpresa}
          onFechar={() => setEditando(null)}
          onSalvar={(original, alteracao) => salvarPeriodoSolucao({ original, alteracao })}
        />
      );
    if (editando?.tipo === 'banco')
      return (
        <EdicaoBanco
          key={editando.banco?.id ?? 'novo'}
          empresa={empresa}
          // A versão da lista, que recarrega depois de cada gravação (vigência nova ou corrigida)
          banco={
            editando.banco &&
            (bancosHook.bancos.find((b) => b.id === editando.banco!.id) ?? editando.banco)
          }
          bancos={bancosHook.bancos}
          catalogo={catalogo}
          onFechar={() => setEditando(null)}
          onCriar={async (input) => {
            await bancosHook.criar(input);
          }}
          onSalvar={(bancoId, parametros) => bancosHook.salvar({ bancoId, parametros })}
          onNovaVigencia={bancosHook.novaVigencia}
          onEditarVigencia={bancosHook.editarVigencia}
          onExcluirVigencia={bancosHook.excluirVigencia}
          onEncerrarEscopo={bancosHook.encerrarEscopo}
          onNovaVigenciaEscopo={bancosHook.novaVigenciaEscopo}
        />
      );

    const ativa = empresa.status === 'ativo';
    return (
      <>
        <FaixaPagina>
          <div className="pb-24 pt-1 md:pb-28">
            {voltar}
            <div className="ds-surgir mt-4 flex flex-wrap items-end justify-between gap-3">
              <h1 className="max-w-3xl font-ds-title text-[26px] font-semibold leading-8 tracking-tight md:text-[34px] md:leading-[42px]">
                {empresa.nomeAbreviado}
              </h1>
              {podeEditarEmpresa && (
                <button
                  type="button"
                  className={botaoVidro}
                  onClick={() => setStatus(ativa ? 'inativar' : 'reativar')}
                >
                  {ativa ? <Power className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                  {ativa
                    ? t('empresasCadastro.detalhe.inativar')
                    : t('empresasCadastro.detalhe.reativar')}
                </button>
              )}
            </div>
            <div className="ds-surgir mt-3 flex flex-wrap gap-2" style={atraso(100)}>
              <SeloTopo tom={ativa ? 'success' : 'danger'}>
                {ativa ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {ativa
                  ? t('empresasCadastro.situacao.ativa')
                  : t('empresasCadastro.situacao.inativa')}
              </SeloTopo>
              <SeloTopo tom={TOM_DO_MODELO[empresa.modelo]}>
                {t(`empresasCadastro.detalhe.seloModelo.${empresa.modelo}`)}
              </SeloTopo>
              {soLeitura && (
                <SeloTopo tom="neutral">
                  <Eye className="h-3.5 w-3.5" />{' '}
                  {t('empresasCadastro.detalhe.somenteVisualizacao')}
                </SeloTopo>
              )}
            </div>
          </div>
        </FaixaPagina>

        <IdentidadeEmpresa
          empresa={empresa}
          podeEditar={podeEditarEmpresa}
          onEditar={() => setEditando({ tipo: 'identidade' })}
          onEditarAms={() => setEditando({ tipo: 'ams' })}
          onVerHistorico={() => setEditando({ tipo: 'historico' })}
          onBaixarAnexo={baixar}
        />

        {!ativa && empresa.descricaoStatus && (
          <Callout tom="warning" className="mt-4" titulo={t('empresasCadastro.situacao.inativa')}>
            {empresa.descricaoStatus}
          </Callout>
        )}

        <ConfirmDialog
          aberto={status === 'inativar'}
          onOpenChange={(v) => !v && setStatus(null)}
          titulo={t('empresasCadastro.detalhe.inativarTitulo', { nome: empresa.nomeAbreviado })}
          consequencias={[
            t('empresasCadastro.detalhe.inativarContatos', {
              n: empresa.contatos.filter((c) => c.ativo).length,
            }),
            t('empresasCadastro.detalhe.inativarTaxas'),
            t('empresasCadastro.detalhe.inativarBooks'),
          ]}
          rotuloConfirmar={t('empresasCadastro.detalhe.inativarConfirmar')}
          tom="perigo"
          justificativa={{
            rotulo: t('empresasCadastro.detalhe.justificativa'),
            placeholder: t('empresasCadastro.detalhe.justificativaPlaceholder'),
          }}
          onConfirmar={(j) => mudarStatus('inativo', j?.trim() || null)}
        />
        <ConfirmDialog
          aberto={status === 'reativar'}
          onOpenChange={(v) => !v && setStatus(null)}
          titulo={t('empresasCadastro.detalhe.reativarTitulo', { nome: empresa.nomeAbreviado })}
          consequencias={[t('empresasCadastro.detalhe.reativarContatos')]}
          rotuloConfirmar={t('empresasCadastro.detalhe.reativarConfirmar')}
          onConfirmar={() => mudarStatus('ativo', null)}
        />

        <div className="mt-6 space-y-4">
          <div className={cn(faixaDasAbas, 'flex justify-center')}>
            <SegmentedTabs
              rotulo={t('empresasCadastro.detalhe.abas')}
              itens={[
                { valor: 'informacoes', rotulo: t('empresasCadastro.abas.informacoes') },
                {
                  valor: 'bancos',
                  rotulo: t('empresasCadastro.abas.bancos'),
                  contador: bancosHook.bancos.filter((b) => b.ativo).length,
                },
                {
                  valor: 'contatos',
                  rotulo: t('empresasCadastro.abas.contatos'),
                  contador: empresa.contatos.filter((c) => c.ativo).length,
                },
                { valor: 'book', rotulo: t('empresasCadastro.abas.book') },
              ]}
              valor={aba}
              onChange={setAba}
            />
          </div>
          <div key={aba} className="ds-surgir">
            {aba === 'bancos' ? (
              <AbaBancos
                bancos={bancosHook.bancos}
                catalogo={catalogo}
                carregando={bancosHook.isLoading}
                erro={bancosHook.error}
                podeEditar={podeEditarBancos}
                onNovo={() => setEditando({ tipo: 'banco', banco: null })}
                onEditar={(banco) => setEditando({ tipo: 'banco', banco })}
                onReordenar={bancosHook.reordenar}
                onInativar={(banco, motivo) => bancosHook.inativar({ bancoId: banco.id, motivo })}
                onReativar={(banco) => bancosHook.reativar(banco.id)}
                onExcluir={(banco, motivo) => bancosHook.excluir({ bancoId: banco.id, motivo })}
                onTentarNovamente={bancosHook.recarregar}
              />
            ) : aba === 'contatos' ? (
              <AbaContatos contatos={empresa.contatos} podeEditar={podeEditarEmpresa} />
            ) : aba === 'book' ? (
              <AbaBook
                book={empresa.book}
                tipoCobranca={empresa.tipoCobranca}
                onEditar={() => setEditando({ tipo: 'book' })}
                temAms={empresa.solucoes.some((s) => s.temAms)}
                nomeTemplate={
                  empresa.book.templatePadrao
                    ? getTemplateById(empresa.book.templatePadrao)?.label
                    : undefined
                }
                podeEditar={podeEditarEmpresa}
              />
            ) : (
              <AbaInformacoes
                empresa={empresa}
                ramos={ramos}
                podeEditar={podeEditarEmpresa}
                onSalvar={salvarInformacoes}
              />
            )}
          </div>
        </div>
      </>
    );
  };

  return (
    <AdminLayout>
      <DicasContext.Provider value={dicas}>
        <div className="min-h-screen bg-ds-bg-page">
          <DsPage className="px-4 py-4 md:px-6">{conteudo()}</DsPage>
        </div>
      </DicasContext.Provider>
    </AdminLayout>
  );
}
