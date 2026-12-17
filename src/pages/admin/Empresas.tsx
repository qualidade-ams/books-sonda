// Tela Empresas, nova (Especificação v2.0, seções 5.3 e 5.4): lista e criação. Desde a virada
// (Fase 6) a empresa é criada e editada aqui; o detalhe tem a identidade, o contrato e os bancos.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Building2, CheckCircle2, CircleSlash, Plus } from 'lucide-react';
import AdminLayout from '@/components/admin/LayoutAdmin';
import { DsPage } from '@/components/ds/DsPage';
import { FaixaPagina } from '@/components/ds/FaixaPagina';
import { Callout } from '@/components/ds/Callout';
import { Indicador, TituloFaixa } from '@/components/ds/Formulario';
import { atraso } from '@/components/ds/Visual';
import { botaoPrimarioTopo } from '@/components/ds/estilos';
import { MenuExportar } from '@/components/ds/MenuExportar';
import { BotaoImportar, TelaImportacao } from '@/components/ds/TelaImportacao';
import { ListaEmpresas } from '@/components/admin/empresas/ListaEmpresas';
import { EdicaoIdentidade } from '@/components/admin/empresas/EdicaoIdentidade';
import {
  useConferenciaSincronizacao,
  useCriarEmpresa,
  useEmpresasCadastro,
  useImportarEmpresas,
} from '@/hooks/useEmpresasCadastro';
import { useEmpresaAnexos } from '@/hooks/useEmpresaAnexos';
import { useGruposResponsaveis } from '@/hooks/useGruposResponsaveis';
import { useCatalogo } from '@/hooks/useCatalogo';
import { useBookTemplates } from '@/hooks/useBookTemplates';
import { usePermissions } from '@/hooks/usePermissions';
import { useAtualizarAoAbrir } from '@/hooks/useAtualizarAoAbrir';
import { exportarTabela } from '@/utils/exportarTabela';
import { plural } from '@/utils/plural';
import { filtrarEmpresas, SEM_FILTRO_EMPRESAS, type FiltroEmpresas } from '@/utils/empresasTela';
import {
  colunasPlanilhaEmpresas,
  conferirEmpresas,
  empresasImportadas,
  exportacaoEmpresas,
  type ContextoPlanilha,
} from '@/utils/empresasPlanilha';
import type { SalvarEmpresaInput } from '@/types/empresas';

/** Quantas diferenças da conferência aparecem no aviso */
const DIFERENCAS_NO_AVISO = 10;

export default function Empresas() {
  useAtualizarAoAbrir('empresas-cadastro');
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const podeEditar = hasPermission('empresas', 'edit');
  const { empresas, totais, isLoading, error, recarregar } = useEmpresasCadastro();
  const { divergencias } = useConferenciaSincronizacao();
  const { criar } = useCriarEmpresa();
  const anexos = useEmpresaAnexos();
  const { grupos } = useGruposResponsaveis();
  const { solucoes } = useCatalogo();
  const { bookTemplateOptions } = useBookTemplates();
  const { importar } = useImportarEmpresas();
  const [filtro, setFiltro] = useState<FiltroEmpresas>(SEM_FILTRO_EMPRESAS);
  const [criando, setCriando] = useState(false);
  const [importando, setImportando] = useState(false);
  const paraExportar = filtrarEmpresas(empresas, filtro);
  const planilha: ContextoPlanilha = {
    empresas,
    solucoes: solucoes.filter((s) => s.ativo).map((s) => s.codigo),
    templates: bookTemplateOptions.map((o) => ({ valor: o.value, rotulo: o.label })),
    grupos: grupos.map((g) => ({ id: g.id, nome: g.nome })),
  };

  const fecharCriacao = () => {
    anexos.limparPendentes();
    setCriando(false);
  };
  /** Cria; os anexos sobem depois, já com o id, e a tela abre a empresa nova */
  const criarEmpresa = async (input: SalvarEmpresaInput) => {
    const id = await criar(input);
    try {
      await anexos.uploadTodosPendentes(id);
    } finally {
      navigate(`/admin/empresas/${id}`);
    }
  };

  if (importando)
    return (
      <AdminLayout>
        <div className="min-h-screen bg-ds-bg-page">
          <DsPage className="px-4 py-4 md:px-6">
            <TelaImportacao
              voltarPara={t('empresasCadastro.titulo')}
              titulo={t('empresasCadastro.importar.titulo')}
              colunas={colunasPlanilhaEmpresas(t)}
              regras={[
                t('empresasCadastro.importar.regras.chave'),
                t('empresasCadastro.importar.regras.vazia'),
                t('empresasCadastro.importar.regras.solucoes'),
                t('empresasCadastro.importar.regras.foraDaPlanilha'),
              ]}
              modelo={{
                arquivo: t('empresasCadastro.importar.modelo'),
                exemplo: [
                  {
                    abreviado: 'EMPRESA EXEMPLO',
                    completo: 'EMPRESA EXEMPLO LTDA',
                    solucoes: 'COMEX, FISCAIS',
                    ams: 'COMEX',
                    cs: 'cs@sonda.com',
                    vigenciaInicio: '01/01/2027',
                    tipoCobranca: t('empresasCadastro.book.cobranca.banco_horas'),
                    tipoBook: t('empresasCadastro.book.tipo.nao_tem_book'),
                  },
                ],
              }}
              conferir={(linhas) => conferirEmpresas(linhas, planilha, t)}
              onImportar={(linhas) => importar(empresasImportadas(linhas, planilha, t))}
              onFechar={() => setImportando(false)}
            />
          </DsPage>
        </div>
      </AdminLayout>
    );

  if (criando)
    return (
      <AdminLayout>
        <div className="min-h-screen bg-ds-bg-page">
          <DsPage className="px-4 py-4 md:px-6">
            <EdicaoIdentidade
              empresa={null}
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
              onFechar={fecharCriacao}
              onSalvar={criarEmpresa}
            />
          </DsPage>
        </div>
      </AdminLayout>
    );

  return (
    <AdminLayout>
      <div className="min-h-screen bg-ds-bg-page">
        <DsPage className="px-4 py-4 md:px-6">
          <FaixaPagina>
            <div className="pb-24 pt-3 md:pb-28 md:pt-4">
              <div className="ds-surgir max-w-2xl">
                <TituloFaixa texto={t('empresasCadastro.titulo')} />
                <p className="mt-1.5 text-sm text-[#B1B1B1] md:text-[15px]">
                  {t('empresasCadastro.subtitulo')}
                </p>
              </div>
              <div className="ds-surgir mt-5 flex flex-wrap gap-2" style={atraso(100)}>
                {podeEditar && (
                  <button
                    type="button"
                    className={botaoPrimarioTopo}
                    onClick={() => setCriando(true)}
                  >
                    <Plus className="h-4 w-4" /> {t('empresasCadastro.novaEmpresa')}
                  </button>
                )}
                {podeEditar && (
                  <BotaoImportar onClick={() => setImportando(true)} desabilitado={isLoading} />
                )}
                <MenuExportar
                  descricao={plural(t, 'empresasCadastro.exportar.descricao', paraExportar.length)}
                  onExportar={(formato) =>
                    exportarTabela(exportacaoEmpresas(paraExportar, planilha, t), formato)
                  }
                />
              </div>
            </div>
          </FaixaPagina>

          <div className="relative !-mt-16 grid grid-cols-2 gap-3 md:!-mt-20 lg:grid-cols-4">
            <Indicador
              rotulo={t('empresasCadastro.indicadores.total')}
              valor={totais.total}
              icone={<Building2 />}
            />
            <Indicador
              rotulo={t('empresasCadastro.indicadores.ativas')}
              valor={totais.ativas}
              icone={<CheckCircle2 />}
              tom="success"
              atrasoMs={60}
            />
            <Indicador
              rotulo={t('empresasCadastro.indicadores.inativas')}
              valor={totais.inativas}
              icone={<CircleSlash />}
              atrasoMs={120}
            />
            <Indicador
              rotulo={t('empresasCadastro.indicadores.pendentes')}
              valor={totais.pendentes}
              icone={<AlertTriangle />}
              tom="warning"
              atrasoMs={180}
              selecionado={filtro.soPendentes}
              onClick={() => setFiltro((f) => ({ ...f, soPendentes: !f.soPendentes }))}
            />
          </div>

          {divergencias.length > 0 && (
            <Callout
              tom="warning"
              className="mt-6"
              titulo={t('empresasCadastro.conferencia.titulo', { n: divergencias.length })}
            >
              <p>{t('empresasCadastro.conferencia.descricao')}</p>
              <ul className="mt-2 list-disc space-y-0.5 pl-5">
                {divergencias.slice(0, DIFERENCAS_NO_AVISO).map((d) => (
                  <li key={`${d.empresaId}-${d.campo}`}>
                    {t('empresasCadastro.conferencia.item', {
                      empresa: d.nomeAbreviado,
                      campo: d.campo,
                      novo: d.valorNovo ?? '—',
                      atual: d.valorAtual ?? '—',
                    })}
                  </li>
                ))}
              </ul>
              {divergencias.length > DIFERENCAS_NO_AVISO && (
                <p className="mt-1">
                  {t('empresasCadastro.conferencia.mais', {
                    n: divergencias.length - DIFERENCAS_NO_AVISO,
                  })}
                </p>
              )}
            </Callout>
          )}

          <div className="ds-surgir mt-6" style={atraso(240)}>
            <ListaEmpresas
              empresas={empresas}
              carregando={isLoading}
              erro={error}
              filtro={filtro}
              onFiltro={setFiltro}
              onAbrir={(id) => navigate(`/admin/empresas/${id}`)}
              onTentarNovamente={() => recarregar()}
            />
          </div>
        </DsPage>
      </div>
    </AdminLayout>
  );
}
