// Edição da identidade da empresa e criação de empresa nova (Fase 6, Modelagem_Fase6.md, seção
// 4): nomes, contrato e soluções, responsáveis e grupos, observação e anexos. As regras valem
// também no servidor (salvar_empresa); aqui elas só evitam a ida ao banco com o erro óbvio.
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Paperclip, Upload } from 'lucide-react';
import { Button } from '@/components/ds/Button';
import { Callout } from '@/components/ds/Callout';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { Select } from '@/components/ds/Select';
import {
  Ajuda,
  CampoTexto,
  ChaveCompacta,
  Chip,
  Rotulo,
  Secao,
  TelaEdicao,
} from '@/components/ds/Formulario';
import { areaTexto } from '@/components/ds/estilos';
import type {
  DadosEmpresaInput,
  EmpresaDetalhe,
  GrupoResponsavel,
  SalvarEmpresaInput,
  SolucaoContratoInput,
} from '@/types/empresas';
import type { Solucao } from '@/types/catalogo';

const LIMITE_OBSERVACAO = 500;
const LIMITE_ANEXOS = 5;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FISCAIS = 'FISCAIS';

export interface AnexoPendente {
  id: string;
  nome: string;
  tamanhoBytes: number;
}

interface SolucaoForm {
  codigo: string;
  contratada: boolean;
  /** Já contratada ao abrir: desligar pede o motivo do cancelamento */
  original: boolean;
  motivoCancelamento: string | null;
}

const opcional = (v: string) => v.trim() || null;
const megabytes = (bytes: number) =>
  (bytes / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export function EdicaoIdentidade({
  empresa,
  solucoes: catalogo,
  gruposDisponiveis,
  anexosPendentes,
  onAdicionarArquivos,
  onRemoverPendente,
  onFechar,
  onSalvar,
}: {
  /** Nulo: empresa nova */
  empresa: EmpresaDetalhe | null;
  /** Soluções ativas do catálogo */
  solucoes: Solucao[];
  gruposDisponiveis: GrupoResponsavel[];
  /** Arquivos escolhidos e ainda não enviados (sobem depois de salvar) */
  anexosPendentes: AnexoPendente[];
  onAdicionarArquivos: (arquivos: File[]) => void;
  onRemoverPendente: (id: string) => void;
  onFechar: () => void;
  /**
   * Grava e, depois, a tela decide o que fazer (voltar ou abrir a empresa criada). O erro já
   * é avisado pelo hook: aqui a tela só continua aberta.
   */
  onSalvar: (input: SalvarEmpresaInput, anexosRemovidos: string[]) => Promise<void>;
}) {
  const { t } = useTranslation();
  const e = (chave: string, valores?: Record<string, unknown>) =>
    t(`empresasCadastro.edicao.${chave}`, valores);
  const r = (chave: string) => t(`empresasCadastro.identidade.${chave}`);
  const nova = !empresa;

  const [f, setF] = useState({
    nomeCompleto: empresa?.nomeCompleto ?? '',
    nomeAbreviado: empresa?.nomeAbreviado ?? '',
    grupoEmpresarial: empresa?.grupoEmpresarial ?? '',
    vigenciaInicio: empresa?.vigenciaInicio ?? '',
    vigenciaFim: empresa?.vigenciaFim ?? '',
    emailCs: empresa?.emailCs ?? '',
    emailComercial: empresa?.emailComercial ?? '',
    emailTm: empresa?.emailTm ?? '',
    observacao: empresa?.observacao ?? '',
    taxaGallery: empresa?.taxaGallery ?? false,
    taxaFiscal: empresa?.taxaFiscal ?? false,
  });
  const [solucoes, setSolucoes] = useState<SolucaoForm[]>(() =>
    catalogo.map((s) => {
      const tem = !!empresa?.solucoes.some((x) => x.codigo === s.codigo);
      return { codigo: s.codigo, contratada: tem, original: tem, motivoCancelamento: null };
    })
  );
  const [grupos, setGrupos] = useState<GrupoResponsavel[]>(empresa?.grupos ?? []);
  const [removidos, setRemovidos] = useState<string[]>([]);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  const mudar = (campo: keyof typeof f) => (v: string | boolean) =>
    setF((x) => ({ ...x, [campo]: v }));
  const emailInvalido = (v: string) =>
    v.trim() && !EMAIL.test(v.trim()) ? e('emailInvalido') : null;

  const fiscaisContratada = solucoes.some((s) => s.codigo === FISCAIS && s.contratada);
  const erros = {
    nomeCompleto: !f.nomeCompleto.trim() ? t('erros.empresas.nomeCompletoVazio') : null,
    nomeAbreviado: !f.nomeAbreviado.trim() ? t('erros.empresas.nomeAbreviadoVazio') : null,
    emailCs: !f.emailCs.trim() ? t('erros.empresas.emailCsVazio') : emailInvalido(f.emailCs),
    emailComercial: emailInvalido(f.emailComercial),
    emailTm: emailInvalido(f.emailTm),
    vigenciaFim:
      f.vigenciaInicio && f.vigenciaFim && f.vigenciaFim < f.vigenciaInicio
        ? e('fimAntesInicio')
        : null,
    solucoes: nova && !solucoes.some((s) => s.contratada) ? e('semSolucao') : null,
    // A FISCAIS precisa da taxa FISCAL (e-docs), da GALLERY ou das duas
    taxas: fiscaisContratada && !f.taxaFiscal && !f.taxaGallery ? e('fiscaisSemTaxa') : null,
  };
  const valido = Object.values(erros).every((x) => !x);
  const erro = (k: keyof typeof erros) => (tentou ? erros[k] : null);
  const renomeou = !nova && f.nomeCompleto.trim() !== empresa.nomeCompleto;
  const gruposLivres = gruposDisponiveis.filter((g) => !grupos.some((x) => x.id === g.id));
  const anexosSalvos = (empresa?.anexos ?? []).filter((a) => !removidos.includes(a.id));
  const podeAnexar = anexosSalvos.length + anexosPendentes.length < LIMITE_ANEXOS;

  const alternarSolucao = (s: SolucaoForm) => {
    if (s.contratada && s.original) return setCancelando(s.codigo);
    setSolucoes((ss) =>
      ss.map((x) =>
        x.codigo === s.codigo ? { ...x, contratada: !x.contratada, motivoCancelamento: null } : x
      )
    );
  };

  const salvar = async () => {
    setTentou(true);
    if (!valido) return;
    const dados: DadosEmpresaInput = {
      nomeCompleto: f.nomeCompleto.trim(),
      nomeAbreviado: f.nomeAbreviado.trim(),
      grupoEmpresarial: opcional(f.grupoEmpresarial),
      emailCs: f.emailCs.trim().toLowerCase(),
      emailComercial: opcional(f.emailComercial.toLowerCase()),
      emailTm: opcional(f.emailTm.toLowerCase()),
      vigenciaInicio: f.vigenciaInicio || null,
      vigenciaFim: f.vigenciaFim || null,
      observacao: opcional(f.observacao),
      taxaGallery: fiscaisContratada && f.taxaGallery,
      taxaFiscal: fiscaisContratada && f.taxaFiscal,
    };
    // Só o que mudou: a solução já contratada e mantida não precisa ir
    const mudancas: SolucaoContratoInput[] = solucoes
      .filter((s) => s.contratada !== s.original)
      .map((s) =>
        s.contratada
          ? { codigo: s.codigo, contratada: true }
          : { codigo: s.codigo, contratada: false, motivoCancelamento: s.motivoCancelamento }
      );
    setSalvando(true);
    try {
      await onSalvar({ dados, solucoes: mudancas, grupos: grupos.map((g) => g.id) }, removidos);
    } catch {
      // O hook já avisou; a tela continua aberta para corrigir
    } finally {
      setSalvando(false);
    }
  };

  return (
    <TelaEdicao
      voltarPara={nova ? t('empresasCadastro.detalhe.voltar') : empresa.nomeAbreviado}
      titulo={nova ? e('novaTitulo') : e('editarTitulo')}
      podeSalvar={!salvando && (!tentou || valido)}
      rotuloSalvar={nova ? e('criar') : undefined}
      onFechar={onFechar}
      onSalvar={salvar}
    >
      {nova && (
        <div className="px-4 pt-5 md:px-6">
          <Callout tom="info">{e('novaAviso')}</Callout>
        </div>
      )}

      <Secao titulo={r('grupoEmpresa')}>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <CampoTexto
              id="nome-completo"
              rotulo={r('nomeCompleto')}
              obrigatorio
              maiusculas
              valor={f.nomeCompleto}
              onChange={mudar('nomeCompleto')}
              erro={erro('nomeCompleto')}
            />
            {renomeou && (
              <Callout tom="warning" className="mt-2">
                {e('renomeouAviso')}
              </Callout>
            )}
          </div>
          <CampoTexto
            id="nome-abreviado"
            rotulo={r('nomeAbreviado')}
            obrigatorio
            maiusculas
            valor={f.nomeAbreviado}
            onChange={mudar('nomeAbreviado')}
            erro={erro('nomeAbreviado')}
          />
          <CampoTexto
            id="grupo-empresarial"
            rotulo={r('grupoEmpresarial')}
            maiusculas
            valor={f.grupoEmpresarial}
            onChange={mudar('grupoEmpresarial')}
          />
        </div>
      </Secao>

      <Secao titulo={r('grupoContrato')}>
        <div className="grid gap-4 md:grid-cols-2">
          <CampoTexto
            id="vigencia-inicio"
            rotulo={e('vigenciaInicio')}
            tipo="date"
            valor={f.vigenciaInicio}
            onChange={mudar('vigenciaInicio')}
          />
          <CampoTexto
            id="vigencia-fim"
            rotulo={e('vigenciaFim')}
            tipo="date"
            valor={f.vigenciaFim}
            onChange={mudar('vigenciaFim')}
            erro={tentou || (f.vigenciaInicio && f.vigenciaFim) ? erros.vigenciaFim : null}
          />
        </div>
        <div>
          <Rotulo obrigatorio={nova}>{r('solucoes')}</Rotulo>
          <ul className="divide-y divide-ds-border rounded-lg border border-ds-border">
            {solucoes.map((s) => (
              <li key={s.codigo} className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
                <span className="flex-1 text-sm font-medium">{s.codigo}</span>
                {s.codigo === FISCAIS && s.contratada && (
                  <>
                    <span className="flex items-center gap-2 text-sm text-ds-fg-secondary">
                      {e('taxaFiscal')}
                      <ChaveCompacta
                        ligado={f.taxaFiscal}
                        rotulo={e('taxaFiscalDe')}
                        onClick={() => mudar('taxaFiscal')(!f.taxaFiscal)}
                      />
                    </span>
                    <span className="flex items-center gap-2 text-sm text-ds-fg-secondary">
                      {e('taxaGallery')}
                      <ChaveCompacta
                        ligado={f.taxaGallery}
                        rotulo={e('taxaGalleryDe')}
                        onClick={() => mudar('taxaGallery')(!f.taxaGallery)}
                      />
                    </span>
                  </>
                )}
                <span className="flex items-center gap-2 text-sm text-ds-fg-secondary">
                  {e('contratada')}
                  <ChaveCompacta
                    ligado={s.contratada}
                    rotulo={e('contratadaDe', { solucao: s.codigo })}
                    onClick={() => alternarSolucao(s)}
                  />
                </span>
                {!s.contratada && s.motivoCancelamento && (
                  <p className="w-full text-xs text-ds-fg-muted">
                    {e('cancelaHoje', { motivo: s.motivoCancelamento })}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {erro('solucoes') && (
            <p className="mt-1.5 text-xs text-ds-danger-fg">{erro('solucoes')}</p>
          )}
          {erro('taxas') && <p className="mt-1.5 text-xs text-ds-danger-fg">{erro('taxas')}</p>}
          <Ajuda>{e('amsNaTela')}</Ajuda>
        </div>
      </Secao>

      <Secao titulo={r('grupoResponsaveis')}>
        <div className="grid gap-4 md:grid-cols-3">
          <CampoTexto
            id="email-cs"
            rotulo={r('emailCs')}
            obrigatorio
            tipo="email"
            valor={f.emailCs}
            onChange={mudar('emailCs')}
            erro={tentou ? erros.emailCs : emailInvalido(f.emailCs)}
          />
          <CampoTexto
            id="email-comercial"
            rotulo={r('emailComercial')}
            tipo="email"
            valor={f.emailComercial}
            onChange={mudar('emailComercial')}
            erro={erros.emailComercial}
          />
          <CampoTexto
            id="email-tm"
            rotulo={r('emailTm')}
            tipo="email"
            valor={f.emailTm}
            onChange={mudar('emailTm')}
            erro={erros.emailTm}
          />
        </div>
        <div>
          <Rotulo>{e('gruposResponsaveis')}</Rotulo>
          <div className="flex flex-wrap items-center gap-2">
            {grupos.map((g) => (
              <Chip key={g.id} onRemover={() => setGrupos((gs) => gs.filter((x) => x.id !== g.id))}>
                {g.nome}
              </Chip>
            ))}
            {gruposLivres.length > 0 && (
              <div className="w-56">
                <Select
                  value=""
                  aria-label={e('adicionarGrupo')}
                  onChange={(ev) => {
                    const g = gruposDisponiveis.find((x) => x.id === ev.target.value);
                    if (g) setGrupos((gs) => [...gs, g]);
                  }}
                >
                  <option value="">{e('adicionarGrupo')}</option>
                  {gruposLivres.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <Ajuda>{e('gruposAjuda')}</Ajuda>
        </div>
      </Secao>

      <Secao titulo={r('grupoObservacao')}>
        <div>
          <Rotulo htmlFor="observacao">{r('observacao')}</Rotulo>
          <textarea
            id="observacao"
            rows={3}
            maxLength={LIMITE_OBSERVACAO}
            value={f.observacao}
            onChange={(ev) => mudar('observacao')(ev.target.value)}
            className={areaTexto}
          />
          <p className="mt-1 text-right text-xs tabular-nums text-ds-fg-muted">
            {f.observacao.length}/{LIMITE_OBSERVACAO}
          </p>
        </div>
        <div>
          <Rotulo>{r('anexos')}</Rotulo>
          {anexosSalvos.length + anexosPendentes.length > 0 && (
            <ul className="mb-2 divide-y divide-ds-border rounded-lg border border-ds-border">
              {[
                ...anexosSalvos.map((a) => ({
                  ...a,
                  remover: () => setRemovidos((rs) => [...rs, a.id]),
                })),
                ...anexosPendentes.map((a) => ({ ...a, remover: () => onRemoverPendente(a.id) })),
              ].map((a) => (
                <li key={a.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-ds-fg-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                  <span className="text-xs tabular-nums text-ds-fg-muted">
                    {megabytes(a.tamanhoBytes)} MB
                  </span>
                  <Button
                    tamanho="sm"
                    variante="fantasma"
                    aria-label={e('removerAnexo', { nome: a.nome })}
                    onClick={a.remover}
                  >
                    {e('remover')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <input
            ref={arquivo}
            type="file"
            multiple
            hidden
            aria-label={e('adicionarArquivo')}
            onChange={(ev) => {
              const escolhidos = Array.from(ev.target.files ?? []);
              if (escolhidos.length) onAdicionarArquivos(escolhidos);
              ev.target.value = '';
            }}
          />
          <Button tamanho="sm" disabled={!podeAnexar} onClick={() => arquivo.current?.click()}>
            <Upload /> {e('adicionarArquivo')}
          </Button>
          <Ajuda>{e('anexosAjuda')}</Ajuda>
        </div>
      </Secao>

      <ConfirmDialog
        aberto={!!cancelando}
        onOpenChange={(v) => !v && setCancelando(null)}
        titulo={e('cancelarTitulo', { solucao: cancelando ?? '' })}
        descricao={e('cancelarDescricao')}
        rotuloConfirmar={e('cancelarSolucao')}
        tom="perigo"
        justificativa={{ rotulo: e('motivoCancelamento'), placeholder: e('motivoPlaceholder') }}
        onConfirmar={(motivo) => {
          setSolucoes((ss) =>
            ss.map((x) =>
              x.codigo === cancelando
                ? { ...x, contratada: false, motivoCancelamento: motivo?.trim() || null }
                : x
            )
          );
          setCancelando(null);
        }}
      />
    </TelaEdicao>
  );
}
