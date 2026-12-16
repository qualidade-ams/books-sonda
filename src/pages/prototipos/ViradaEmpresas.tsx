// Protótipo da virada do cadastro de empresas (Fase 6, Modelagem_Fase6.md, seções 4, 6 e 7): a tela
// nova de Empresas passa a criar e editar a identidade, as soluções, o Book, os grupos e os anexos;
// a tela atual fica só leitura. Validação visual: sem dados reais, sem service.
import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  CircleSlash,
  ExternalLink,
  Eye,
  Paperclip,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Upload,
  XCircle,
} from 'lucide-react';
import AdminLayout from '@/components/admin/LayoutAdmin';
import { DsPage } from '@/components/ds/DsPage';
import { FaixaPagina } from '@/components/ds/FaixaPagina';
import { Card } from '@/components/ds/Card';
import { Callout } from '@/components/ds/Callout';
import { Button } from '@/components/ds/Button';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { Select } from '@/components/ds/Select';
import { SegmentedTabs } from '@/components/ds/SegmentedTabs';
import { MenuExportar } from '@/components/ds/MenuExportar';
import { BotaoImportar, TelaImportacao } from '@/components/ds/TelaImportacao';
import {
  Ajuda,
  CampoNumero,
  CampoTexto,
  ChaveCompacta,
  Chip,
  Escolha,
  Indicador,
  Interruptor,
  Rotulo,
  Secao,
  TelaEdicao,
  TituloFaixa,
  ValorCopiavel,
  Vazio,
} from '@/components/ds/Formulario';
import {
  areaTexto,
  botaoPrimarioTopo,
  botaoVidro,
  campo,
  faixaDasAbas,
} from '@/components/ds/estilos';
import { atraso } from '@/components/ds/Visual';
import { ListaEmpresas } from '@/components/admin/empresas/ListaEmpresas';
import { EdicaoAmsProjetos } from '@/components/admin/empresas/EdicaoAmsProjetos';
import { Button as BotaoAtual } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SEM_FILTRO_EMPRESAS, type FiltroEmpresas } from '@/utils/empresasTela';
import type { LinhaImportacao } from '@/utils/importarPlanilha';
import type { PrototipoProps } from '@/utils/prototipos';
import type { Anexo, BookEmpresa, GrupoResponsavel, SolucaoDaEmpresa } from '@/types/empresas';
import {
  EMPRESA_MOCK,
  EMPRESA_NOVA_MOCK,
  GRUPOS_EMPRESARIAIS_MOCK,
  GRUPOS_RESPONSAVEIS_MOCK,
  LISTA_MOCK,
  TEMPLATES_MOCK,
  type EmpresaVirada,
  type TipoCobranca,
} from './mocks/viradaEmpresas';

type Vista =
  'lista' | 'detalhe' | 'identidade' | 'nova' | 'book' | 'ams' | 'importar' | 'telaAtual';

const SOLUCOES_DO_CATALOGO = [
  { solucaoId: 'comex', codigo: 'COMEX', nome: 'Comércio Exterior' },
  { solucaoId: 'fiscais', codigo: 'FISCAIS', nome: 'Soluções Fiscais' },
  { solucaoId: 'financeiras', codigo: 'FINANCEIRAS', nome: 'Soluções Financeiras' },
];

const COBRANCAS: { valor: TipoCobranca; rotulo: string }[] = [
  { valor: 'banco_horas', rotulo: 'Banco de horas' },
  { valor: 'ticket', rotulo: 'Ticket' },
  { valor: 'outros', rotulo: 'Outros' },
];

const TIPOS_BOOK: { valor: BookEmpresa['tipoBook']; rotulo: string }[] = [
  { valor: 'nao_tem_book', rotulo: 'Não tem Book' },
  { valor: 'qualidade', rotulo: 'Qualidade' },
  { valor: 'outros', rotulo: 'Outros' },
];

const LIMITE_OBSERVACAO = 500;
const LIMITE_ANEXOS = 5;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const formatarData = (iso: string | null) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR') : null;

// ---------------------------------------------------------------------------------------------
// Peças de leitura
// ---------------------------------------------------------------------------------------------

function Item({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ds-fg-muted">{rotulo}</dt>
      <dd className="mt-0.5 break-words text-sm text-ds-fg">{children}</dd>
    </div>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0 xl:px-6 xl:first:pl-0 xl:last:pr-0">
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-ds-fg-secondary">
        {titulo}
      </h3>
      <dl className="space-y-3">{children}</dl>
    </div>
  );
}

function SeloTopo({ tom, children }: { tom: 'success' | 'danger' | 'info'; children: ReactNode }) {
  const cores = {
    success: 'border-[#4CC77A]/35 bg-[#4CC77A]/10 text-[#4CC77A]',
    info: 'border-[#00D4E8]/35 bg-[#00D4E8]/10 text-[#00D4E8]',
    danger: 'border-[#FF8A80]/35 bg-[#FF8A80]/10 text-[#FF8A80]',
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

const copiavel = (valor: string | null, rotulo: string) =>
  valor ? <ValorCopiavel valor={valor} rotulo={rotulo} /> : <Vazio />;

/** Identidade com os botões de edição no lugar de "Editar na tela atual" */
function Identidade({
  empresa,
  onEditar,
  onEditarAms,
}: {
  empresa: EmpresaVirada;
  onEditar: () => void;
  onEditarAms: () => void;
}) {
  return (
    <section className="ds-surgir relative !-mt-16 rounded-xl border border-ds-border bg-ds-bg-surface p-4 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.2)] md:!-mt-20 md:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-ds-fg">Identidade</h2>
        <div className="flex flex-wrap items-center gap-1">
          <Button tamanho="sm" variante="fantasma" onClick={onEditarAms}>
            <Pencil /> AMS e projetos
          </Button>
          <Button tamanho="sm" variante="fantasma" onClick={onEditar}>
            <Pencil /> Editar
          </Button>
        </div>
      </div>
      <div className="grid gap-x-6 gap-y-6 md:grid-cols-2 xl:grid-cols-4 xl:gap-x-0 xl:divide-x xl:divide-ds-border">
        <Grupo titulo="Empresa">
          <Item rotulo="Nome completo">{copiavel(empresa.nomeCompleto, 'Nome completo')}</Item>
          <Item rotulo="Nome abreviado">{copiavel(empresa.nomeAbreviado, 'Nome abreviado')}</Item>
          <Item rotulo="Grupo empresarial">
            {copiavel(empresa.grupoEmpresarial, 'Grupo empresarial')}
          </Item>
        </Grupo>
        <Grupo titulo="Contrato">
          <Item rotulo="Vigência">
            {empresa.vigenciaInicio ? (
              `${formatarData(empresa.vigenciaInicio)} até ${formatarData(empresa.vigenciaFim) ?? 'sem fim'}`
            ) : (
              <Vazio />
            )}
          </Item>
          <Item rotulo="Soluções">
            {empresa.solucoes.length ? (
              <ul className="mt-1 space-y-1.5">
                {empresa.solucoes.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{s.codigo}</span>
                    {s.temAms ? (
                      <span className="rounded-full bg-ds-accent-subtle px-1.5 text-[11px] font-medium text-ds-fg-accent">
                        AMS
                      </span>
                    ) : (
                      <span className="text-xs text-ds-fg-muted">sem AMS</span>
                    )}
                    {s.codigo === 'FISCAIS' && empresa.taxaGallery && (
                      <span className="rounded-full border border-ds-border px-1.5 text-[11px] text-ds-fg-secondary">
                        Taxa GALLERY
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Vazio />
            )}
          </Item>
        </Grupo>
        <Grupo titulo="Responsáveis">
          <Item rotulo="E-mail do CS">{copiavel(empresa.emailCs, 'E-mail do CS')}</Item>
          <Item rotulo="E-mail do Comercial">
            {copiavel(empresa.emailComercial, 'E-mail do Comercial')}
          </Item>
          <Item rotulo="E-mail do T&M">{copiavel(empresa.emailTm, 'E-mail do T&M')}</Item>
          <Item rotulo="Grupos de responsáveis">
            {empresa.grupos.length ? empresa.grupos.map((g) => g.nome).join(', ') : <Vazio />}
          </Item>
        </Grupo>
        <Grupo titulo="Observação">
          <Item rotulo="Observação">{empresa.observacao || <Vazio />}</Item>
          <Item rotulo="Anexos">
            {empresa.anexos.length ? (
              <span className="mt-0.5 flex flex-col gap-1">
                {empresa.anexos.map((a) => (
                  <span key={a.id} className="inline-flex items-center gap-1.5 text-ds-fg-accent">
                    <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{a.nome}</span>
                  </span>
                ))}
              </span>
            ) : (
              <Vazio />
            )}
          </Item>
        </Grupo>
      </div>
    </section>
  );
}

function AbaBook({ empresa, onEditar }: { empresa: EmpresaVirada; onEditar: () => void }) {
  const { book } = empresa;
  const temAms = empresa.solucoes.some((s) => s.temAms);
  const temBook = temAms && book.tipoBook !== 'nao_tem_book';
  const qualidade = temAms && book.tipoBook === 'qualidade';
  const simNao = (v: boolean) => (v ? 'Sim' : 'Não');
  return (
    <Card
      titulo="Book"
      acoes={
        <Button tamanho="sm" variante="fantasma" onClick={onEditar}>
          <Pencil /> Editar
        </Button>
      }
    >
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        <Item rotulo="Tipo de cobrança">
          {temAms ? COBRANCAS.find((c) => c.valor === empresa.tipoCobranca)?.rotulo : 'Sem AMS'}
        </Item>
        <Item rotulo="Tipo de Book">
          {temAms ? TIPOS_BOOK.find((t) => t.valor === book.tipoBook)?.rotulo : 'Sem AMS'}
        </Item>
        {temBook && (
          <>
            <Item rotulo="Template padrão">
              {TEMPLATES_MOCK.find((t) => t.valor === book.templatePadrao)?.rotulo ?? <Vazio />}
            </Item>
            <Item rotulo="Link do SharePoint">
              {book.linkSharepoint ? (
                <span className="break-all text-ds-fg-accent">{book.linkSharepoint}</span>
              ) : (
                <Vazio />
              )}
            </Item>
          </>
        )}
        {qualidade && (
          <>
            <Item rotulo="Book personalizado">{simNao(book.bookPersonalizado)}</Item>
            <Item rotulo="Anexo no envio">{simNao(book.bookAnexo)}</Item>
            <Item rotulo="Empresa consolidadora">
              {book.consolidadora?.nomeAbreviado ?? 'Nenhuma'}
            </Item>
          </>
        )}
        <Item rotulo="Meta de SLA">
          {book.metaSlaPercentual !== null ? `${book.metaSlaPercentual}%` : <Vazio />}
        </Item>
        <Item rotulo="Mínimo de chamados para o SLA">
          {book.quantidadeMinimaChamadosSla ?? <Vazio />}
        </Item>
      </dl>
    </Card>
  );
}

function AbaContatos({ empresa }: { empresa: EmpresaVirada }) {
  return (
    <Card
      titulo="Contatos"
      acoes={
        <a
          href="/admin/clientes"
          onClick={(e) => e.preventDefault()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-ds-fg-accent hover:bg-ds-accent-subtle"
        >
          <ExternalLink className="h-3.5 w-3.5" /> Editar em Cadastro de Clientes
        </a>
      }
    >
      <ul className="divide-y divide-ds-border">
        {empresa.contatos.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="text-sm">
              {c.nome}
              {c.principal && (
                <span className="ml-2 rounded-full bg-ds-accent-subtle px-1.5 text-[11px] text-ds-fg-accent">
                  Principal
                </span>
              )}
            </span>
            <span className="text-sm text-ds-fg-secondary">{c.email}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Edição da identidade (e nova empresa)
// ---------------------------------------------------------------------------------------------

interface SolucaoForm {
  solucaoId: string;
  codigo: string;
  contratada: boolean;
  /** Já contratada ao abrir: desmarcar pede o motivo do cancelamento */
  original: boolean;
  motivoCancelamento: string | null;
}

function EdicaoIdentidade({
  empresa,
  nova,
  onFechar,
  onSalvar,
}: {
  empresa: EmpresaVirada;
  nova: boolean;
  onFechar: () => void;
  onSalvar: (e: EmpresaVirada) => void;
}) {
  const [f, setF] = useState({
    nomeCompleto: empresa.nomeCompleto,
    nomeAbreviado: empresa.nomeAbreviado,
    grupoEmpresarial: empresa.grupoEmpresarial ?? '',
    vigenciaInicio: empresa.vigenciaInicio ?? '',
    vigenciaFim: empresa.vigenciaFim ?? '',
    emailCs: empresa.emailCs ?? '',
    emailComercial: empresa.emailComercial ?? '',
    emailTm: empresa.emailTm ?? '',
    observacao: empresa.observacao ?? '',
    taxaGallery: empresa.taxaGallery,
  });
  const [solucoes, setSolucoes] = useState<SolucaoForm[]>(
    SOLUCOES_DO_CATALOGO.map((s) => {
      const tem = empresa.solucoes.some((x) => x.solucaoId === s.solucaoId);
      return { ...s, contratada: tem, original: tem, motivoCancelamento: null };
    })
  );
  const [grupos, setGrupos] = useState<GrupoResponsavel[]>(empresa.grupos);
  const [anexos, setAnexos] = useState<Anexo[]>(empresa.anexos);
  const [cancelando, setCancelando] = useState<SolucaoForm | null>(null);
  const [tentou, setTentou] = useState(false);

  const mudar = (campo: keyof typeof f) => (v: string | boolean) =>
    setF((x) => ({ ...x, [campo]: v }));

  const erros = {
    nomeCompleto: !f.nomeCompleto.trim()
      ? 'Informe o nome completo.'
      : f.nomeCompleto.trim().toUpperCase() === 'EMPRESA BETA LOGÍSTICA LTDA.'
        ? 'Já existe uma empresa com este nome completo.'
        : null,
    nomeAbreviado: !f.nomeAbreviado.trim() ? 'Informe o nome abreviado.' : null,
    emailCs: !f.emailCs.trim()
      ? 'Informe o e-mail do CS.'
      : !EMAIL.test(f.emailCs)
        ? 'E-mail inválido.'
        : null,
    emailComercial: f.emailComercial && !EMAIL.test(f.emailComercial) ? 'E-mail inválido.' : null,
    emailTm: f.emailTm && !EMAIL.test(f.emailTm) ? 'E-mail inválido.' : null,
    vigenciaFim:
      f.vigenciaInicio && f.vigenciaFim && f.vigenciaFim < f.vigenciaInicio
        ? 'O fim não pode ser antes do início.'
        : null,
    solucoes: !solucoes.some((s) => s.contratada) ? 'Contrate pelo menos uma solução.' : null,
  };
  const valido = Object.values(erros).every((e) => !e);
  const erro = (k: keyof typeof erros) => (tentou ? erros[k] : null);
  const renomeou = !nova && f.nomeCompleto.trim() !== empresa.nomeCompleto;
  const fiscaisContratada = solucoes.find((s) => s.codigo === 'FISCAIS')?.contratada;
  const gruposLivres = GRUPOS_RESPONSAVEIS_MOCK.filter((g) => !grupos.some((x) => x.id === g.id));

  const alternarSolucao = (s: SolucaoForm) => {
    if (s.contratada && s.original) return setCancelando(s);
    setSolucoes((ss) =>
      ss.map((x) =>
        x.solucaoId === s.solucaoId
          ? { ...x, contratada: !x.contratada, motivoCancelamento: null }
          : x
      )
    );
  };

  const salvar = () => {
    setTentou(true);
    if (!valido) return;
    const contratadas: SolucaoDaEmpresa[] = solucoes
      .filter((s) => s.contratada)
      .map(
        (s) =>
          empresa.solucoes.find((x) => x.solucaoId === s.solucaoId) ?? {
            id: `n-${s.solucaoId}`,
            solucaoId: s.solucaoId,
            codigo: s.codigo,
            nome: s.codigo,
            // Solução nova entra com AMS (regra da Fase 3)
            temAms: true,
            emProjeto: false,
            justificativaProjeto: null,
          }
      );
    onSalvar({
      ...empresa,
      id: nova ? 'e9' : empresa.id,
      nomeCompleto: f.nomeCompleto.trim(),
      nomeAbreviado: f.nomeAbreviado.trim(),
      grupoEmpresarial: f.grupoEmpresarial.trim() || null,
      vigenciaInicio: f.vigenciaInicio || null,
      vigenciaFim: f.vigenciaFim || null,
      emailCs: f.emailCs.trim().toLowerCase(),
      emailComercial: f.emailComercial.trim().toLowerCase() || null,
      emailTm: f.emailTm.trim().toLowerCase() || null,
      observacao: f.observacao.trim() || null,
      taxaGallery: fiscaisContratada ? f.taxaGallery : false,
      solucoes: contratadas,
      grupos,
      anexos,
      modelo: 'liberada',
    });
  };

  return (
    <TelaEdicao
      voltarPara={nova ? 'Empresas' : empresa.nomeAbreviado}
      titulo={nova ? 'Nova empresa' : 'Editar identidade'}
      podeSalvar={!tentou || valido}
      rotuloSalvar={nova ? 'Criar empresa' : undefined}
      onFechar={onFechar}
      onSalvar={salvar}
    >
      {nova && (
        <div className="px-4 pt-5 md:px-6">
          <Callout tom="info">
            A empresa nasce no modelo de bancos múltiplos. Depois de criar, cadastre o banco na aba
            Bancos e as organizações do Aranda na aba Informações.
          </Callout>
        </div>
      )}

      <Secao titulo="Empresa">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <CampoTexto
              id="nome-completo"
              rotulo="Nome completo"
              obrigatorio
              maiusculas
              valor={f.nomeCompleto}
              onChange={mudar('nomeCompleto')}
              erro={erro('nomeCompleto')}
            />
            {renomeou && (
              <Callout tom="warning" className="mt-2">
                Volumetria, SLA, backlog e pesquisas do Book ainda acham os chamados no Aranda por
                este nome. Confira as organizações do Aranda na aba Informações.
              </Callout>
            )}
          </div>
          <CampoTexto
            id="nome-abreviado"
            rotulo="Nome abreviado"
            obrigatorio
            maiusculas
            valor={f.nomeAbreviado}
            onChange={mudar('nomeAbreviado')}
            erro={erro('nomeAbreviado')}
          />
          <div>
            <Rotulo htmlFor="grupo-empresarial">Grupo empresarial</Rotulo>
            <input
              id="grupo-empresarial"
              list="grupos-empresariais"
              value={f.grupoEmpresarial}
              onChange={(e) => mudar('grupoEmpresarial')(e.target.value.toUpperCase())}
              className={campo}
            />
            <datalist id="grupos-empresariais">
              {GRUPOS_EMPRESARIAIS_MOCK.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>
        </div>
      </Secao>

      <Secao titulo="Contrato">
        <div className="grid gap-4 md:grid-cols-2">
          <CampoTexto
            id="vigencia-inicio"
            rotulo="Início da vigência"
            tipo="date"
            valor={f.vigenciaInicio}
            onChange={mudar('vigenciaInicio')}
          />
          <CampoTexto
            id="vigencia-fim"
            rotulo="Fim da vigência"
            tipo="date"
            valor={f.vigenciaFim}
            onChange={mudar('vigenciaFim')}
            erro={erro('vigenciaFim')}
          />
        </div>
        <div>
          <Rotulo obrigatorio>Soluções contratadas</Rotulo>
          <ul className="divide-y divide-ds-border rounded-lg border border-ds-border">
            {solucoes.map((s) => (
              <li
                key={s.solucaoId}
                className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2"
              >
                <span className="flex-1 text-sm font-medium">{s.codigo}</span>
                {s.codigo === 'FISCAIS' && s.contratada && (
                  <span className="flex items-center gap-2 text-sm text-ds-fg-secondary">
                    Taxa GALLERY
                    <ChaveCompacta
                      ligado={f.taxaGallery}
                      rotulo="Usa a taxa GALLERY"
                      onClick={() => mudar('taxaGallery')(!f.taxaGallery)}
                    />
                  </span>
                )}
                <span className="flex items-center gap-2 text-sm text-ds-fg-secondary">
                  Contratada
                  <ChaveCompacta
                    ligado={s.contratada}
                    rotulo={`${s.codigo} contratada`}
                    onClick={() => alternarSolucao(s)}
                  />
                </span>
                {!s.contratada && s.motivoCancelamento && (
                  <p className="w-full text-xs text-ds-fg-muted">
                    Cancela a partir de hoje: {s.motivoCancelamento}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {erro('solucoes') && (
            <p className="mt-1.5 text-xs text-ds-danger-fg">{erro('solucoes')}</p>
          )}
          <Ajuda>AMS e Em projeto de cada solução ficam em "AMS e projetos".</Ajuda>
        </div>
      </Secao>

      <Secao titulo="Responsáveis">
        <div className="grid gap-4 md:grid-cols-3">
          <CampoTexto
            id="email-cs"
            rotulo="E-mail do CS"
            obrigatorio
            tipo="email"
            valor={f.emailCs}
            onChange={mudar('emailCs')}
            erro={erro('emailCs')}
          />
          <CampoTexto
            id="email-comercial"
            rotulo="E-mail do Comercial"
            tipo="email"
            valor={f.emailComercial}
            onChange={mudar('emailComercial')}
            erro={erro('emailComercial')}
          />
          <CampoTexto
            id="email-tm"
            rotulo="E-mail do T&M"
            tipo="email"
            valor={f.emailTm}
            onChange={mudar('emailTm')}
            erro={erro('emailTm')}
          />
        </div>
        <div>
          <Rotulo>Grupos de responsáveis</Rotulo>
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
                  aria-label="Adicionar grupo"
                  onChange={(e) => {
                    const g = GRUPOS_RESPONSAVEIS_MOCK.find((x) => x.id === e.target.value);
                    if (g) setGrupos((gs) => [...gs, g]);
                  }}
                >
                  <option value="">Adicionar grupo…</option>
                  {gruposLivres.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <Ajuda>Os e-mails dos grupos vão em cópia no envio do Book.</Ajuda>
        </div>
      </Secao>

      <Secao titulo="Observação e anexos">
        <div>
          <Rotulo htmlFor="observacao">Observação</Rotulo>
          <textarea
            id="observacao"
            rows={3}
            maxLength={LIMITE_OBSERVACAO}
            value={f.observacao}
            onChange={(e) => mudar('observacao')(e.target.value)}
            className={areaTexto}
          />
          <p className="mt-1 text-right text-xs tabular-nums text-ds-fg-muted">
            {f.observacao.length}/{LIMITE_OBSERVACAO}
          </p>
        </div>
        <div>
          <Rotulo>Anexos</Rotulo>
          {anexos.length > 0 && (
            <ul className="mb-2 divide-y divide-ds-border rounded-lg border border-ds-border">
              {anexos.map((a) => (
                <li key={a.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-ds-fg-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                  <span className="text-xs tabular-nums text-ds-fg-muted">
                    {(a.tamanhoBytes / 1_000_000).toLocaleString('pt-BR', {
                      maximumFractionDigits: 1,
                    })}{' '}
                    MB
                  </span>
                  <Button
                    tamanho="sm"
                    variante="fantasma"
                    onClick={() => setAnexos((as) => as.filter((x) => x.id !== a.id))}
                  >
                    Remover
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Button
            tamanho="sm"
            disabled={anexos.length >= LIMITE_ANEXOS}
            onClick={() =>
              setAnexos((as) => [
                ...as,
                {
                  id: `a${as.length + 2}`,
                  nome: `Documento ${as.length + 1}.pdf`,
                  tamanhoBytes: 310_000,
                  storagePath: 'x',
                },
              ])
            }
          >
            <Upload /> Adicionar arquivo
          </Button>
          <Ajuda>
            Até 5 arquivos de 10 MB. Vão junto no envio do Book quando "Anexo no envio" está ligado.
          </Ajuda>
        </div>
      </Secao>

      <ConfirmDialog
        aberto={!!cancelando}
        onOpenChange={(v) => !v && setCancelando(null)}
        titulo={`Cancelar ${cancelando?.codigo ?? ''}?`}
        descricao="A solução deixa de ser contratada a partir de hoje e o período fica no histórico."
        consequencias={
          cancelando?.codigo === 'COMEX'
            ? ['O banco "Banco COMEX" cobre esta solução e continua ativo até ser inativado.']
            : undefined
        }
        rotuloConfirmar="Cancelar solução"
        tom="perigo"
        justificativa={{ rotulo: 'Motivo do cancelamento', placeholder: 'Ex.: fim do contrato' }}
        onConfirmar={(motivo) => {
          if (!cancelando) return;
          setSolucoes((ss) =>
            ss.map((x) =>
              x.solucaoId === cancelando.solucaoId
                ? { ...x, contratada: false, motivoCancelamento: motivo ?? null }
                : x
            )
          );
          setCancelando(null);
        }}
      />
    </TelaEdicao>
  );
}

// ---------------------------------------------------------------------------------------------
// Edição do Book
// ---------------------------------------------------------------------------------------------

function EdicaoBook({
  empresa,
  onFechar,
  onSalvar,
}: {
  empresa: EmpresaVirada;
  onFechar: () => void;
  onSalvar: (e: EmpresaVirada) => void;
}) {
  const temAms = empresa.solucoes.some((s) => s.temAms);
  const [cobranca, setCobranca] = useState<TipoCobranca>(empresa.tipoCobranca);
  const [book, setBook] = useState<BookEmpresa>(empresa.book);
  const [meta, setMeta] = useState(String(empresa.book.metaSlaPercentual ?? ''));
  const [minimo, setMinimo] = useState(String(empresa.book.quantidadeMinimaChamadosSla ?? ''));
  const [tentou, setTentou] = useState(false);
  const mudar = (m: Partial<BookEmpresa>) => setBook((b) => ({ ...b, ...m }));

  const temBook = book.tipoBook !== 'nao_tem_book';
  const qualidade = book.tipoBook === 'qualidade';
  const erros = {
    template: temAms && temBook && !book.templatePadrao ? 'Escolha o template.' : null,
    sharepoint:
      temAms && temBook && !/^https?:\/\/\S+$/.test(book.linkSharepoint ?? '')
        ? 'Informe um link válido.'
        : null,
    meta: meta !== '' && (Number(meta) < 0 || Number(meta) > 100) ? 'Entre 0 e 100.' : null,
  };
  const valido = Object.values(erros).every((e) => !e);

  return (
    <TelaEdicao
      voltarPara={empresa.nomeAbreviado}
      titulo="Editar Book"
      podeSalvar={!tentou || valido}
      onFechar={onFechar}
      onSalvar={() => {
        setTentou(true);
        if (!valido) return;
        // Sem Book: SharePoint e template ficam vazios; fora de Qualidade, sem personalização
        onSalvar({
          ...empresa,
          tipoCobranca: cobranca,
          book: {
            ...book,
            templatePadrao: temBook ? book.templatePadrao : null,
            linkSharepoint: temBook ? book.linkSharepoint : null,
            bookPersonalizado: qualidade && book.bookPersonalizado,
            bookAnexo: qualidade && book.bookAnexo,
            consolidadora: qualidade ? book.consolidadora : null,
            metaSlaPercentual: meta === '' ? null : Number(meta),
            quantidadeMinimaChamadosSla: minimo === '' ? null : Number(minimo),
          },
        });
      }}
    >
      {!temAms ? (
        <div className="px-4 py-5 md:px-6">
          <Callout tom="info">
            Sem AMS em nenhuma solução, a empresa não tem Book nem tipo de cobrança. Ligue o AMS em
            "AMS e projetos".
          </Callout>
        </div>
      ) : (
        <>
          <Secao titulo="Cobrança">
            <div>
              <Rotulo>Tipo de cobrança</Rotulo>
              <Escolha<TipoCobranca>
                rotulo="Tipo de cobrança"
                opcoes={COBRANCAS}
                valor={cobranca}
                onChange={setCobranca}
              />
              <Ajuda>
                Usado em Requerimentos ("Outros" não lança requerimento de banco de horas) e no
                Saldo Parcial.
              </Ajuda>
            </div>
          </Secao>

          <Secao titulo="Book">
            <div>
              <Rotulo>Tipo de Book</Rotulo>
              <Escolha
                rotulo="Tipo de Book"
                opcoes={TIPOS_BOOK}
                valor={book.tipoBook}
                onChange={(tipoBook) => mudar({ tipoBook })}
              />
            </div>
            {temBook && (
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Rotulo obrigatorio>Template padrão</Rotulo>
                  <Select
                    value={book.templatePadrao ?? ''}
                    aria-label="Template padrão"
                    onChange={(e) => mudar({ templatePadrao: e.target.value || null })}
                  >
                    <option value="">Escolha…</option>
                    {TEMPLATES_MOCK.map((t) => (
                      <option key={t.valor} value={t.valor}>
                        {t.rotulo}
                      </option>
                    ))}
                  </Select>
                  {tentou && erros.template && (
                    <p className="mt-1.5 text-xs text-ds-danger-fg">{erros.template}</p>
                  )}
                </div>
                <CampoTexto
                  id="sharepoint"
                  rotulo="Link do SharePoint"
                  obrigatorio
                  tipo="url"
                  valor={book.linkSharepoint ?? ''}
                  onChange={(v) => mudar({ linkSharepoint: v })}
                  erro={tentou ? erros.sharepoint : null}
                />
              </div>
            )}
            {qualidade && (
              <div className="space-y-4 rounded-lg border border-ds-border p-4">
                <Interruptor
                  rotulo="Book personalizado"
                  descricao="Sai dos Disparos e vai para Disparos Personalizados."
                  ligado={book.bookPersonalizado}
                  onChange={(v) => mudar({ bookPersonalizado: v })}
                />
                <Interruptor
                  rotulo="Anexo no envio"
                  descricao="Os anexos da empresa vão junto com o Book."
                  ligado={book.bookAnexo}
                  onChange={(v) => mudar({ bookAnexo: v })}
                />
                <div>
                  <Rotulo>Empresa consolidadora</Rotulo>
                  <Select
                    value={book.consolidadora?.id ?? ''}
                    aria-label="Empresa consolidadora"
                    onChange={(e) =>
                      mudar({
                        consolidadora: e.target.value
                          ? {
                              id: e.target.value,
                              nomeAbreviado:
                                LISTA_MOCK.find((x) => x.id === e.target.value)?.nomeAbreviado ??
                                '',
                            }
                          : null,
                      })
                    }
                  >
                    <option value="">Nenhuma</option>
                    {LISTA_MOCK.filter((x) => x.id !== empresa.id && x.status === 'ativo').map(
                      (x) => (
                        <option key={x.id} value={x.id}>
                          {x.nomeAbreviado}
                        </option>
                      )
                    )}
                  </Select>
                  <Ajuda>
                    A empresa consolidada sai dos Disparos: o Book dela vai junto com o da
                    consolidadora.
                  </Ajuda>
                </div>
              </div>
            )}
          </Secao>

          <Secao titulo="SLA">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Rotulo htmlFor="meta-sla">Meta de SLA (%)</Rotulo>
                <CampoNumero
                  id="meta-sla"
                  valor={meta}
                  onChange={setMeta}
                  min={0}
                  max={100}
                  invalido={tentou && !!erros.meta}
                />
              </div>
              <div>
                <Rotulo htmlFor="minimo-sla">Mínimo de chamados para o SLA</Rotulo>
                <CampoNumero id="minimo-sla" valor={minimo} onChange={setMinimo} min={0} />
              </div>
            </div>
          </Secao>
        </>
      )}
    </TelaEdicao>
  );
}

// ---------------------------------------------------------------------------------------------
// Importar
// ---------------------------------------------------------------------------------------------

const COLUNAS_IMPORTACAO = [
  { id: 'id', rotulo: 'ID' },
  { id: 'nomeCompleto', rotulo: 'Nome completo', obrigatoria: true },
  { id: 'nomeAbreviado', rotulo: 'Nome abreviado', obrigatoria: true },
  { id: 'grupoEmpresarial', rotulo: 'Grupo empresarial' },
  { id: 'status', rotulo: 'Status' },
  { id: 'vigenciaInicio', rotulo: 'Início da vigência' },
  { id: 'vigenciaFim', rotulo: 'Fim da vigência' },
  { id: 'solucoes', rotulo: 'Soluções' },
  { id: 'ams', rotulo: 'AMS' },
  { id: 'emailCs', rotulo: 'E-mail do CS', obrigatoria: true },
  { id: 'emailComercial', rotulo: 'E-mail do Comercial' },
  { id: 'emailTm', rotulo: 'E-mail do T&M' },
  { id: 'grupos', rotulo: 'Grupos de responsáveis' },
  { id: 'tipoCobranca', rotulo: 'Tipo de cobrança' },
  { id: 'tipoBook', rotulo: 'Tipo de Book' },
  { id: 'template', rotulo: 'Template padrão' },
  { id: 'sharepoint', rotulo: 'Link do SharePoint' },
  { id: 'metaSla', rotulo: 'Meta de SLA (%)' },
  { id: 'minimoSla', rotulo: 'Mínimo de chamados para o SLA' },
  { id: 'observacao', rotulo: 'Observação' },
];

/** Conferência fictícia: uma linha de cada situação */
function conferirMock(
  linhas: { linha: number; valores: Record<string, string> }[]
): LinhaImportacao[] {
  return linhas.map((l, i) => {
    const situacoes: LinhaImportacao['situacao'][] = ['atualiza', 'novo', 'igual', 'erro'];
    const situacao = situacoes[i % 4];
    return {
      ...l,
      situacao,
      erros: situacao === 'erro' ? ['E-mail do CS inválido.'] : undefined,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Tela atual, só leitura (visual atual, não o DS v2)
// ---------------------------------------------------------------------------------------------

function TelaAtualSoLeitura({ onAbrirNova }: { onAbrirNova: () => void }) {
  return (
    <div className="min-h-screen bg-bg-secondary">
      <div className="px-6 py-6 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
              Cadastro de Empresas
            </h1>
            <p className="text-gray-600 dark:text-gray-400">Gerencie as empresas clientes</p>
          </div>
          <BotaoAtual variant="outline" size="sm">
            Exportar
          </BotaoAtual>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">
          <p className="flex items-center gap-2 text-sm">
            <Eye className="h-4 w-4 shrink-0" />
            Esta tela é só para consulta. O cadastro de empresas agora é feito em Empresas.
          </p>
          <BotaoAtual size="sm" onClick={onAbrirNova}>
            Abrir Empresas
          </BotaoAtual>
        </div>
        <div className="rounded-lg border bg-white p-6 text-sm text-gray-500 dark:bg-gray-900">
          A lista, os filtros, o Visualizar e o Exportar continuam como hoje. Saem Nova empresa,
          Editar, Excluir, Importar e o envio de anexos.
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------------------------

export default function ViradaEmpresas({ estado }: PrototipoProps) {
  const [vista, setVista] = useState<Vista>('lista');
  const [empresa, setEmpresa] = useState<EmpresaVirada>(EMPRESA_MOCK);
  const [aba, setAba] = useState('book');
  const [filtro, setFiltro] = useState<FiltroEmpresas>(SEM_FILTRO_EMPRESAS);
  const [inativando, setInativando] = useState(false);
  const [reativando, setReativando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const lista = useMemo(() => {
    if (estado === 'vazio') return [];
    return LISTA_MOCK.map((l) =>
      l.id === empresa.id
        ? { ...l, nomeAbreviado: empresa.nomeAbreviado, status: empresa.status }
        : l
    );
  }, [estado, empresa]);

  const salvarEVoltar = (e: EmpresaVirada, texto: string) => {
    setEmpresa(e);
    setAviso(texto);
    setVista('detalhe');
  };

  const conteudo = () => {
    if (vista === 'telaAtual') return null;
    if (vista === 'identidade' || vista === 'nova')
      return (
        <EdicaoIdentidade
          key={vista}
          empresa={vista === 'nova' ? EMPRESA_NOVA_MOCK : empresa}
          nova={vista === 'nova'}
          onFechar={() => setVista(vista === 'nova' ? 'lista' : 'detalhe')}
          onSalvar={(e) =>
            salvarEVoltar(
              e,
              vista === 'nova'
                ? 'Empresa criada. Cadastre o banco na aba Bancos.'
                : 'Identidade salva.'
            )
          }
        />
      );
    if (vista === 'book')
      return (
        <EdicaoBook
          empresa={empresa}
          onFechar={() => setVista('detalhe')}
          onSalvar={(e) => salvarEVoltar(e, 'Book salvo.')}
        />
      );
    if (vista === 'ams')
      return (
        <EdicaoAmsProjetos
          empresa={empresa}
          onFechar={() => setVista('detalhe')}
          onSalvar={async (ss) => {
            setEmpresa((e) => ({
              ...e,
              solucoes: e.solucoes.map((s) => ({ ...s, ...ss.find((x) => x.id === s.id) })),
            }));
          }}
        />
      );
    if (vista === 'importar')
      return (
        <TelaImportacao
          voltarPara="Empresas"
          titulo="Importar empresas"
          colunas={COLUNAS_IMPORTACAO}
          regras={[
            'Com a coluna ID, a linha atualiza essa empresa. Sem ID, procura pelo nome completo e depois pelo abreviado; sem achar, cria.',
            'Célula vazia não apaga o valor que já existe.',
            'Soluções separadas por vírgula (COMEX, FISCAIS, FINANCEIRAS); grupos pelo nome.',
            'Bancos de horas não entram na planilha: cadastre na aba Bancos.',
          ]}
          modelo={{
            arquivo: 'modelo-empresas.xlsx',
            exemplo: [
              {
                nomeCompleto: 'EMPRESA EXEMPLO S.A.',
                nomeAbreviado: 'EXEMPLO',
                solucoes: 'COMEX, FISCAIS',
                ams: 'Sim',
                emailCs: 'cs@exemplo.com',
                tipoCobranca: 'Banco de horas',
                tipoBook: 'Qualidade',
                template: 'Português',
              },
            ],
          }}
          conferir={conferirMock}
          onImportar={async () => setVista('lista')}
          onFechar={() => setVista('lista')}
        />
      );

    if (vista === 'detalhe') {
      const ativa = empresa.status === 'ativo';
      return (
        <>
          <FaixaPagina>
            <div className="pb-24 pt-1 md:pb-28">
              <button
                type="button"
                onClick={() => setVista('lista')}
                className={cn(botaoVidro, 'h-9 md:h-8')}
              >
                <ArrowLeft className="h-4 w-4" /> Empresas
              </button>
              <div className="ds-surgir mt-4 flex flex-wrap items-end justify-between gap-3">
                <h1 className="font-ds-title text-[26px] font-semibold leading-8 tracking-tight md:text-[34px] md:leading-[42px]">
                  {empresa.nomeAbreviado}
                </h1>
                {ativa ? (
                  <button type="button" className={botaoVidro} onClick={() => setInativando(true)}>
                    <Power className="h-4 w-4" /> Inativar
                  </button>
                ) : (
                  <button type="button" className={botaoVidro} onClick={() => setReativando(true)}>
                    <RotateCcw className="h-4 w-4" /> Reativar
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
                  {ativa ? 'Ativa' : 'Inativa'}
                </SeloTopo>
                <SeloTopo tom="info">Bancos múltiplos</SeloTopo>
              </div>
            </div>
          </FaixaPagina>

          <Identidade
            empresa={empresa}
            onEditar={() => setVista('identidade')}
            onEditarAms={() => setVista('ams')}
          />

          {aviso && (
            <Callout tom="success" className="mt-4">
              {aviso}
            </Callout>
          )}
          {!ativa && empresa.descricaoStatus && (
            <Callout tom="warning" className="mt-4" titulo="Inativa">
              {empresa.descricaoStatus}
            </Callout>
          )}

          <div className="mt-6 space-y-4">
            <div className={cn(faixaDasAbas, 'flex justify-center')}>
              <SegmentedTabs
                rotulo="Abas da empresa"
                itens={[
                  { valor: 'informacoes', rotulo: 'Informações' },
                  { valor: 'bancos', rotulo: 'Bancos', contador: 1 },
                  {
                    valor: 'contatos',
                    rotulo: 'Contatos',
                    contador: empresa.contatos.filter((c) => c.ativo).length,
                  },
                  { valor: 'book', rotulo: 'Book' },
                ]}
                valor={aba}
                onChange={setAba}
              />
            </div>
            <div key={aba} className="ds-surgir">
              {aba === 'book' ? (
                <AbaBook empresa={empresa} onEditar={() => setVista('book')} />
              ) : aba === 'contatos' ? (
                <AbaContatos empresa={empresa} />
              ) : (
                <Card titulo={aba === 'bancos' ? 'Bancos' : 'Informações'}>
                  <p className="text-sm text-ds-fg-muted">Igual à tela de hoje.</p>
                </Card>
              )}
            </div>
          </div>

          <ConfirmDialog
            aberto={inativando}
            onOpenChange={setInativando}
            titulo={`Inativar ${empresa.nomeAbreviado}?`}
            consequencias={[
              `${empresa.contatosAtivos} contatos ativos serão inativados com a mesma justificativa.`,
              `${empresa.taxasVigentes} taxa vigente terá a vigência encerrada hoje.`,
              'A empresa sai da Geração de Books, dos Disparos e do Saldo Parcial.',
            ]}
            rotuloConfirmar="Inativar"
            tom="perigo"
            justificativa={{ rotulo: 'Justificativa', placeholder: 'Ex.: contrato encerrado' }}
            onConfirmar={(j) => {
              setEmpresa((e) => ({ ...e, status: 'inativo', descricaoStatus: j ?? null }));
              setAviso(null);
              setInativando(false);
            }}
          />
          <ConfirmDialog
            aberto={reativando}
            onOpenChange={setReativando}
            titulo={`Reativar ${empresa.nomeAbreviado}?`}
            consequencias={[
              'Contatos e taxas inativados não voltam sozinhos: reative nas telas deles.',
            ]}
            rotuloConfirmar="Reativar"
            onConfirmar={() => {
              setEmpresa((e) => ({ ...e, status: 'ativo' }));
              setReativando(false);
            }}
          />
        </>
      );
    }

    // Lista
    const ativas = lista.filter((l) => l.status === 'ativo').length;
    return (
      <>
        <FaixaPagina>
          <div className="pb-24 pt-3 md:pb-28 md:pt-4">
            <div className="ds-surgir max-w-2xl">
              <TituloFaixa texto="Empresas" />
              <p className="mt-1.5 text-sm text-[#B1B1B1] md:text-[15px]">
                Cadastro das empresas clientes, contratos e bancos de horas
              </p>
            </div>
            <div className="ds-surgir mt-5 flex flex-wrap gap-2" style={atraso(100)}>
              <button type="button" className={botaoPrimarioTopo} onClick={() => setVista('nova')}>
                <Plus className="h-4 w-4" /> Nova empresa
              </button>
              <BotaoImportar
                onClick={() => setVista('importar')}
                desabilitado={estado !== 'dados'}
              />
              <MenuExportar descricao={`${lista.length} empresas`} onExportar={() => undefined} />
              <button type="button" className={botaoVidro} onClick={() => setVista('telaAtual')}>
                <Eye className="h-4 w-4" /> Prévia: tela atual
              </button>
            </div>
          </div>
        </FaixaPagina>

        <div className="relative !-mt-16 grid grid-cols-2 gap-3 md:!-mt-20 lg:grid-cols-4">
          <Indicador rotulo="Total" valor={lista.length} icone={<Building2 />} />
          <Indicador
            rotulo="Ativas"
            valor={ativas}
            icone={<CheckCircle2 />}
            tom="success"
            atrasoMs={60}
          />
          <Indicador
            rotulo="Inativas"
            valor={lista.length - ativas}
            icone={<CircleSlash />}
            atrasoMs={120}
          />
          <Indicador
            rotulo="Com pendência"
            valor={0}
            icone={<AlertTriangle />}
            tom="warning"
            atrasoMs={180}
          />
        </div>

        <div className="ds-surgir mt-6" style={atraso(240)}>
          <ListaEmpresas
            empresas={lista}
            carregando={estado === 'carregando'}
            erro={estado === 'erro' ? new Error('falha') : null}
            podeEditar={false}
            filtro={filtro}
            onFiltro={setFiltro}
            onAbrir={() => {
              setAviso(null);
              setVista('detalhe');
            }}
            onTentarNovamente={() => undefined}
          />
        </div>
      </>
    );
  };

  return (
    <AdminLayout>
      {vista === 'telaAtual' ? (
        <TelaAtualSoLeitura onAbrirNova={() => setVista('lista')} />
      ) : (
        <div className="min-h-screen bg-ds-bg-page">
          <DsPage className="px-4 py-4 md:px-6">{conteudo()}</DsPage>
        </div>
      )}
    </AdminLayout>
  );
}
