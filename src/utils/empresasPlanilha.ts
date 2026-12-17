/**
 * Planilha da tela Empresas (Fase 6, Modelagem_Fase6.md seção 7). A exportação traz as colunas
 * que a importação lê, para a ida e volta não mudar nada. A importação acha a empresa pelo id,
 * depois pelo nome completo e depois pelo abreviado (RE-44); célula vazia não muda o valor
 * atual (E-44); bancos e parâmetros de banco ficam de fora (P9). Status muda só na tela.
 */

import type {
  CadastroEmpresa,
  EmpresaImportada,
  EmpresaLista,
  SolucaoContratoInput,
  TipoCobranca,
} from '@/types/empresas';
import type { Exportacao, Traduzir, ValorCelula } from '@/utils/exportarTabela';
import type { ColunaImportacao, LinhaImportacao, LinhaPlanilha } from '@/utils/importarPlanilha';

export interface ContextoPlanilha {
  /** Todas as empresas (não só as filtradas): a importação procura nelas */
  empresas: EmpresaLista[];
  /** Códigos das soluções ativas do catálogo */
  solucoes: string[];
  templates: { valor: string; rotulo: string }[];
  /** Grupos de responsáveis cadastrados */
  grupos: { id: string; nome: string }[];
}

const COBRANCAS: TipoCobranca[] = ['banco_horas', 'ticket', 'outros'];
const TIPOS_BOOK: CadastroEmpresa['tipoBook'][] = ['nao_tem_book', 'qualidade', 'outros'];
const LIMITE_OBSERVACAO = 500;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK = /^https?:\/\/\S+$/;

/** Rótulo de cada coluna, pelo id; status e modelo só saem na exportação */
const ROTULOS = {
  id: 'empresasCadastro.exportar.colunas.id',
  abreviado: 'empresasCadastro.exportar.colunas.abreviado',
  completo: 'empresasCadastro.exportar.colunas.completo',
  grupoEmpresarial: 'empresasCadastro.exportar.colunas.grupoEmpresarial',
  status: 'empresasCadastro.filtros.status',
  modelo: 'empresasCadastro.filtros.modelo',
  solucoes: 'empresasCadastro.lista.colunaSolucoes',
  ams: 'empresasCadastro.exportar.colunas.ams',
  projeto: 'empresasCadastro.exportar.colunas.projeto',
  taxaGallery: 'empresasCadastro.exportar.colunas.taxaGallery',
  taxaFiscal: 'empresasCadastro.exportar.colunas.taxaFiscal',
  cs: 'empresasCadastro.exportar.colunas.cs',
  comercial: 'empresasCadastro.exportar.colunas.comercial',
  tm: 'empresasCadastro.exportar.colunas.tm',
  vigenciaInicio: 'empresasCadastro.exportar.colunas.vigenciaInicio',
  vigenciaFim: 'empresasCadastro.exportar.colunas.vigenciaFim',
  tipoCobranca: 'empresasCadastro.book.tipoCobranca',
  tipoBook: 'empresasCadastro.book.tipoBook',
  template: 'empresasCadastro.book.templatePadrao',
  sharepoint: 'empresasCadastro.book.linkSharepoint',
  personalizado: 'empresasCadastro.book.personalizado',
  anexo: 'empresasCadastro.exportar.colunas.anexoBook',
  consolidadora: 'empresasCadastro.book.consolidadora',
  metaSla: 'empresasCadastro.book.metaSla',
  minimoSla: 'empresasCadastro.book.minimoSla',
  grupos: 'empresasCadastro.exportar.colunas.grupos',
  observacao: 'empresasCadastro.exportar.colunas.observacao',
} as const;

type IdColuna = keyof typeof ROTULOS;
const SO_EXPORTA: IdColuna[] = ['status', 'modelo'];
const OBRIGATORIAS: IdColuna[] = ['abreviado', 'completo'];

/** Colunas que a importação lê */
export const colunasPlanilhaEmpresas = (t: Traduzir): ColunaImportacao[] =>
  (Object.keys(ROTULOS) as IdColuna[])
    .filter((id) => !SO_EXPORTA.includes(id))
    .map((id) => ({
      id,
      rotulo: t(ROTULOS[id]),
      ...(OBRIGATORIAS.includes(id) ? { obrigatoria: true } : {}),
    }));

// ---------------------------------------------------------------------------
// Formatos (iguais na ida e na volta)
// ---------------------------------------------------------------------------

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();
const mesmoTexto = (a: string | null, b: string | null) =>
  normalizar(a ?? '') === normalizar(b ?? '');

const simNao = (valor: boolean, t: Traduzir) =>
  t(valor ? 'empresasCadastro.book.sim' : 'empresasCadastro.book.nao');

const dataBr = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : null);

const separar = (texto: string, separador: RegExp) =>
  texto
    .split(separador)
    .map((x) => x.trim())
    .filter(Boolean);

const rotuloTemplate = (valor: string | null, ctx: Pick<ContextoPlanilha, 'templates'>) =>
  valor ? (ctx.templates.find((x) => x.valor === valor)?.rotulo ?? valor) : null;

/** Exportação da lista, nas colunas que a importação lê (mais status e modelo) */
export function exportacaoEmpresas(
  empresas: EmpresaLista[],
  ctx: Pick<ContextoPlanilha, 'empresas' | 'templates'>,
  t: Traduzir
): Exportacao {
  const valores: Record<IdColuna, (e: EmpresaLista) => ValorCelula> = {
    id: (e) => e.id,
    abreviado: (e) => e.nomeAbreviado,
    completo: (e) => e.nomeCompleto,
    grupoEmpresarial: (e) => e.cadastro.grupoEmpresarial,
    status: (e) =>
      t(
        e.status === 'ativo'
          ? 'empresasCadastro.situacao.ativa'
          : 'empresasCadastro.situacao.inativa'
      ),
    modelo: (e) => t(`empresasCadastro.modelo.${e.modelo}`),
    solucoes: (e) => e.solucoes.map((s) => s.codigo).join(', '),
    ams: (e) =>
      e.solucoes
        .filter((s) => s.temAms)
        .map((s) => s.codigo)
        .join(', '),
    projeto: (e) =>
      e.solucoes
        .filter((s) => s.emProjeto)
        .map((s) => `${s.codigo}: ${s.justificativaProjeto ?? ''}`)
        .join(' · '),
    taxaGallery: (e) => simNao(e.cadastro.taxaGallery, t),
    taxaFiscal: (e) => simNao(e.cadastro.taxaFiscal, t),
    cs: (e) => e.emailCs,
    comercial: (e) => e.emailComercial,
    tm: (e) => e.cadastro.emailTm,
    vigenciaInicio: (e) => dataBr(e.cadastro.vigenciaInicio),
    vigenciaFim: (e) => dataBr(e.cadastro.vigenciaFim),
    tipoCobranca: (e) => t(`empresasCadastro.book.cobranca.${e.cadastro.tipoCobranca}`),
    tipoBook: (e) => t(`empresasCadastro.book.tipo.${e.cadastro.tipoBook}`),
    template: (e) => rotuloTemplate(e.cadastro.templatePadrao, ctx),
    sharepoint: (e) => e.cadastro.linkSharepoint,
    personalizado: (e) => simNao(e.cadastro.bookPersonalizado, t),
    anexo: (e) => simNao(e.cadastro.bookAnexo, t),
    consolidadora: (e) =>
      ctx.empresas.find((x) => x.id === e.cadastro.consolidadoraId)?.nomeAbreviado ?? null,
    metaSla: (e) => e.cadastro.metaSlaPercentual,
    minimoSla: (e) => e.cadastro.quantidadeMinimaChamadosSla,
    grupos: (e) => e.cadastro.grupos.map((g) => g.nome).join('; '),
    observacao: (e) => e.observacao,
  };
  return {
    arquivo: t('empresasCadastro.exportar.arquivo'),
    titulo: t('empresasCadastro.titulo'),
    abas: [
      {
        nome: t('empresasCadastro.titulo'),
        linhas: empresas,
        colunas: (Object.keys(ROTULOS) as IdColuna[]).map((id) => ({
          rotulo: t(ROTULOS[id]),
          valor: valores[id],
        })),
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Importação
// ---------------------------------------------------------------------------

const PADRAO: CadastroEmpresa = {
  grupoEmpresarial: null,
  emailTm: null,
  vigenciaInicio: null,
  vigenciaFim: null,
  tipoCobranca: 'banco_horas',
  taxaGallery: false,
  taxaFiscal: false,
  tipoBook: 'nao_tem_book',
  templatePadrao: null,
  linkSharepoint: null,
  bookPersonalizado: false,
  bookAnexo: false,
  consolidadoraId: null,
  metaSlaPercentual: null,
  quantidadeMinimaChamadosSla: null,
  grupos: [],
};

/** dd/mm/aaaa ou aaaa-mm-dd, data que existe; devolve aaaa-mm-dd */
function lerData(texto: string): string | null {
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  const [ano, mes, dia] = br ? [br[3], br[2], br[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!ano) return null;
  const d = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  if (d.getUTCMonth() !== Number(mes) - 1 || d.getUTCDate() !== Number(dia)) return null;
  return d.toISOString().slice(0, 10);
}

const lerNumero = (texto: string) => {
  const n = Number(texto.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

interface Analise {
  erros: string[];
  alvo: EmpresaLista | null;
  /** Nome abreviado da linha, em maiúsculas */
  nome: string;
  item: EmpresaImportada['input'];
  muda: boolean;
}

/** Confere uma linha e monta o que gravar (só o que muda; na empresa nova, tudo o que veio) */
function analisar(l: LinhaPlanilha, ctx: ContextoPlanilha, t: Traduzir): Analise {
  const v = l.valores;
  const erros: string[] = [];
  const erro = (chave: string, valores?: Record<string, unknown>) =>
    erros.push(t(`empresasCadastro.importar.erros.${chave}`, valores));
  const coluna = (id: IdColuna) => t(ROTULOS[id]);
  const nome = v.abreviado?.trim().toUpperCase() ?? '';
  const vazio: Analise = { erros, alvo: null, nome, item: { dados: {} }, muda: false };

  if (!v.abreviado) erro('abreviadoVazio');
  if (!v.completo) erro('completoVazio');
  if (erros.length) return vazio;

  // RE-44: id; senão nome completo; senão abreviado
  const porNome = (campo: 'nomeCompleto' | 'nomeAbreviado', texto: string) =>
    ctx.empresas.find((e) => e[campo].trim().toLowerCase() === texto.trim().toLowerCase());
  const alvo = v.id
    ? (ctx.empresas.find((e) => e.id === v.id.trim()) ?? null)
    : (porNome('nomeCompleto', v.completo) ?? porNome('nomeAbreviado', v.abreviado) ?? null);
  if (v.id && !alvo) {
    erro('idNaoExiste', { id: v.id });
    return vazio;
  }
  if (alvo) {
    for (const [campo, texto] of [
      ['nomeCompleto', v.completo],
      ['nomeAbreviado', v.abreviado],
    ] as const) {
      const outra = porNome(campo, texto);
      if (outra && outra.id !== alvo.id)
        erro('nomeDeOutra', { nome: texto.trim().toUpperCase(), empresa: outra.nomeAbreviado });
    }
  }

  const criando = !alvo;
  const base: CadastroEmpresa = alvo?.cadastro ?? PADRAO;
  const dados: EmpresaImportada['input']['dados'] = {};
  /** Na empresa nova vai tudo o que veio; na existente, só o que muda */
  const mudar = <K extends keyof typeof dados>(
    campo: K,
    novo: (typeof dados)[K],
    igual: boolean
  ) => {
    if (criando || !igual) dados[campo] = novo;
  };

  // Nomes e grupo empresarial (o banco grava em maiúsculas)
  if (criando || v.completo.trim().toUpperCase() !== alvo.nomeCompleto)
    dados.nomeCompleto = v.completo.trim();
  if (criando || nome !== alvo.nomeAbreviado) dados.nomeAbreviado = v.abreviado.trim();
  if (v.grupoEmpresarial)
    mudar(
      'grupoEmpresarial',
      v.grupoEmpresarial.trim(),
      v.grupoEmpresarial.trim().toUpperCase() === (base.grupoEmpresarial ?? '')
    );

  // Soluções: a lista contrata; cancelar exige motivo e fica na tela
  const atuais = alvo?.solucoes ?? [];
  const codigos = v.solucoes ? separar(v.solucoes.toUpperCase(), /[,;]/) : null;
  if (criando) {
    if (!v.cs) erro('csVazio');
    if (!codigos?.length) erro('semSolucao');
  }
  for (const c of codigos ?? [])
    if (!ctx.solucoes.includes(c)) erro('solucaoNaoExiste', { codigo: c });
  if (codigos)
    for (const s of atuais)
      if (!codigos.includes(s.codigo)) erro('cancelamento', { codigo: s.codigo });
  const resultado = codigos ?? atuais.map((s) => s.codigo);

  const comAms = v.ams ? separar(v.ams.toUpperCase(), /[,;]/) : null;
  const projetos = v.projeto
    ? new Map(
        separar(v.projeto, /·/).map((parte) => {
          const i = parte.indexOf(':');
          return [
            (i >= 0 ? parte.slice(0, i) : parte).trim().toUpperCase(),
            i >= 0 ? parte.slice(i + 1).trim() : '',
          ] as const;
        })
      )
    : null;
  for (const c of [...(comAms ?? []), ...(projetos?.keys() ?? [])])
    if (!resultado.includes(c)) erro('foraDasSolucoes', { codigo: c });
  for (const [c, justificativa] of projetos ?? [])
    if (resultado.includes(c) && !justificativa) erro('projetoSemJustificativa', { codigo: c });

  const solucoes: SolucaoContratoInput[] = [];
  for (const c of resultado) {
    const atual = atuais.find((s) => s.codigo === c);
    const item: SolucaoContratoInput = { codigo: c, contratada: true };
    if (comAms && (!atual || atual.temAms !== comAms.includes(c))) item.temAms = comAms.includes(c);
    if (projetos) {
      const justificativa = projetos.get(c) ?? null;
      const emProjeto = projetos.has(c);
      if (
        atual
          ? atual.emProjeto !== emProjeto ||
            (emProjeto && atual.justificativaProjeto !== justificativa)
          : emProjeto
      ) {
        item.emProjeto = emProjeto;
        if (emProjeto) item.justificativaProjeto = justificativa;
      }
    }
    if (!atual || Object.keys(item).length > 2) solucoes.push(item);
  }

  // E-mails
  const email = (id: 'cs' | 'comercial' | 'tm') => {
    const texto = v[id]?.trim();
    if (texto && !EMAIL.test(texto)) erro('email', { coluna: coluna(id) });
    return texto && EMAIL.test(texto) ? texto : null;
  };
  const cs = email('cs');
  if (cs) mudar('emailCs', cs, mesmoTexto(cs, alvo?.emailCs ?? null));
  const comercial = email('comercial');
  if (comercial)
    mudar('emailComercial', comercial, mesmoTexto(comercial, alvo?.emailComercial ?? null));
  const tm = email('tm');
  if (tm) mudar('emailTm', tm, mesmoTexto(tm, base.emailTm));

  // Vigência
  const data = (id: 'vigenciaInicio' | 'vigenciaFim') => {
    if (!v[id]) return base[id];
    const lida = lerData(v[id].trim());
    if (!lida) erro('data', { coluna: coluna(id) });
    else mudar(id, lida, lida === base[id]);
    return lida;
  };
  const inicio = data('vigenciaInicio');
  const fim = data('vigenciaFim');
  if (inicio && fim && fim < inicio) erro('fimAntesDoInicio');

  // Sim/Não e opções: aceitam o rótulo da exportação ou o código
  const booleano = (id: IdColuna): boolean | null => {
    const texto = normalizar(v[id] ?? '');
    if (!texto) return null;
    if (['sim', 's', 'yes', 'y', 'si', 'true', '1', normalizar(simNao(true, t))].includes(texto))
      return true;
    if (['nao', 'n', 'no', 'false', '0', normalizar(simNao(false, t))].includes(texto))
      return false;
    erro('simNao', { coluna: coluna(id) });
    return null;
  };
  const opcao = <T extends string>(
    id: IdColuna,
    opcoes: T[],
    rotulo: (o: T) => string
  ): T | null => {
    if (!v[id]) return null;
    const achada = opcoes.find((o) => mesmoTexto(o, v[id]) || mesmoTexto(rotulo(o), v[id]));
    if (!achada) erro('opcao', { coluna: coluna(id), valor: v[id] });
    return achada ?? null;
  };

  const gallery = booleano('taxaGallery');
  if (gallery !== null) {
    if (gallery && !resultado.includes('FISCAIS')) erro('gallerySemFiscais');
    mudar('taxaGallery', gallery, gallery === base.taxaGallery);
  }
  const fiscal = booleano('taxaFiscal');
  if (fiscal !== null) {
    if (fiscal && !resultado.includes('FISCAIS')) erro('fiscalSemFiscais');
    mudar('taxaFiscal', fiscal, fiscal === base.taxaFiscal);
  }
  // A FISCAIS precisa da taxa FISCAL (e-docs), da GALLERY ou das duas
  if (
    resultado.includes('FISCAIS') &&
    !(fiscal ?? base.taxaFiscal) &&
    !(gallery ?? base.taxaGallery)
  )
    erro('fiscaisSemTaxa');
  const cobranca = opcao('tipoCobranca', COBRANCAS, (o) =>
    t(`empresasCadastro.book.cobranca.${o}`)
  );
  if (cobranca) mudar('tipoCobranca', cobranca, cobranca === base.tipoCobranca);

  // Book
  const tipoBook = opcao('tipoBook', TIPOS_BOOK, (o) => t(`empresasCadastro.book.tipo.${o}`));
  const template = opcao(
    'template',
    ctx.templates.map((x) => x.valor),
    (o) => rotuloTemplate(o, ctx) ?? o
  );
  const link = v.sharepoint?.trim() || null;
  const linkInvalido = !!link && !LINK.test(link);
  if (linkInvalido) erro('link');
  const personalizado = booleano('personalizado');
  const anexo = booleano('anexo');
  if (tipoBook) mudar('tipoBook', tipoBook, tipoBook === base.tipoBook);
  if (template) mudar('templatePadrao', template, template === base.templatePadrao);
  if (link && !linkInvalido) mudar('linkSharepoint', link, link === base.linkSharepoint);
  if (personalizado !== null)
    mudar('bookPersonalizado', personalizado, personalizado === base.bookPersonalizado);
  if (anexo !== null) mudar('bookAnexo', anexo, anexo === base.bookAnexo);
  // Book com tipo precisa de template e link, conferido só quando a linha muda o Book
  const mexeNoBook = ['tipoBook', 'templatePadrao', 'linkSharepoint'].some((c) => c in dados);
  if (mexeNoBook && (tipoBook ?? base.tipoBook) !== 'nao_tem_book') {
    if (!(template ?? base.templatePadrao)) erro('bookSemTemplate');
    if (!linkInvalido && !LINK.test(link ?? base.linkSharepoint ?? '')) erro('link');
  }

  if (v.metaSla) {
    const meta = lerNumero(v.metaSla);
    if (meta === null || meta < 0 || meta > 100) erro('metaSla');
    else mudar('metaSlaPercentual', meta, meta === base.metaSlaPercentual);
  }
  if (v.minimoSla) {
    const minimo = lerNumero(v.minimoSla);
    if (minimo === null || minimo < 0 || !Number.isInteger(minimo)) erro('minimoSla');
    else mudar('quantidadeMinimaChamadosSla', minimo, minimo === base.quantidadeMinimaChamadosSla);
  }

  if (v.consolidadora) {
    const consolidadora = ctx.empresas.find((e) => mesmoTexto(e.nomeAbreviado, v.consolidadora));
    if (!consolidadora) erro('consolidadoraNaoExiste', { nome: v.consolidadora });
    else if (consolidadora.id === alvo?.id) erro('consolidadoraPropria');
    else mudar('consolidadoraId', consolidadora.id, consolidadora.id === base.consolidadoraId);
  }

  let grupos: string[] | undefined;
  if (v.grupos) {
    const ids: string[] = [];
    for (const nomeGrupo of separar(v.grupos, /;/)) {
      const grupo = ctx.grupos.find((g) => mesmoTexto(g.nome, nomeGrupo));
      if (!grupo) erro('grupoNaoExiste', { nome: nomeGrupo });
      else if (!ids.includes(grupo.id)) ids.push(grupo.id);
    }
    const atuaisIds = base.grupos.map((g) => g.id);
    const iguais = ids.length === atuaisIds.length && ids.every((id) => atuaisIds.includes(id));
    if (criando || !iguais) grupos = ids;
  }

  if (v.observacao) {
    const observacao = v.observacao.trim();
    if (observacao.length > LIMITE_OBSERVACAO)
      erro('observacaoLonga', { limite: LIMITE_OBSERVACAO });
    else mudar('observacao', observacao, observacao === (alvo?.observacao ?? ''));
  }

  const item: EmpresaImportada['input'] = { dados };
  if (solucoes.length) item.solucoes = solucoes;
  if (grupos) item.grupos = grupos;
  return {
    erros,
    alvo,
    nome,
    item,
    muda: Object.keys(dados).length > 0 || !!item.solucoes || !!item.grupos,
  };
}

/** Importação: nova, que muda, sem mudança ou com erro; a mesma empresa em duas linhas é erro */
export function conferirEmpresas(
  linhas: LinhaPlanilha[],
  ctx: ContextoPlanilha,
  t: Traduzir
): LinhaImportacao[] {
  const primeira = new Map<string, number>();
  return linhas.map((l) => {
    const a = analisar(l, ctx, t);
    const chaves = a.alvo
      ? [`id:${a.alvo.id}`]
      : l.valores.abreviado && l.valores.completo
        ? [
            `completo:${normalizar(l.valores.completo)}`,
            `abreviado:${normalizar(l.valores.abreviado)}`,
          ]
        : [];
    const repetida = chaves.map((c) => primeira.get(c)).find(Boolean);
    if (repetida) a.erros.push(t('empresasCadastro.importar.erros.repetida', { linha: repetida }));
    else chaves.forEach((c) => primeira.set(c, l.linha));

    if (a.erros.length) return { ...l, situacao: 'erro', erros: a.erros };
    if (!a.alvo) return { ...l, situacao: 'novo' };
    return { ...l, situacao: a.muda ? 'atualiza' : 'igual' };
  });
}

/** O que gravar de cada linha escolhida, na ordem da planilha */
export const empresasImportadas = (
  linhas: LinhaImportacao[],
  ctx: ContextoPlanilha,
  t: Traduzir
): EmpresaImportada[] =>
  linhas.map((l) => {
    const a = analisar(l, ctx, t);
    return { empresaId: a.alvo?.id ?? null, nome: a.nome, input: a.item };
  });
