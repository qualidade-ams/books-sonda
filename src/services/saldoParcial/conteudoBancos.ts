/**
 * Conteúdo do Saldo Parcial por banco: o HTML das tabelas do e-mail, um bloco por banco, e o
 * Excel anexo.
 *
 * As tabelas seguem o visual do quadro da tela (DS v2, tema claro), decisão de 18/12/2026; viram
 * imagem pelo Puppeteer no e-mail do Saldo Parcial e no do Book. O Excel segue o layout do
 * legado (gerarExcelConsumoHoras): uma aba "Consumo de Horas" com as mesmas colunas, só com o mês
 * de referência, uma aba por banco quando há mais de um, e as abas Requerimentos e Observações.
 *
 * Os textos vêm de `t` no idioma do e-mail (o do template da empresa, não o da tela). O mês
 * que ainda não começou sai com a projeção do cálculo, marcado no cabeçalho.
 */

import * as XLSX from 'xlsx-js-style';
import { formatarHoras } from '@/components/ds/horas';
import { limitarCelulasExcel } from '@/utils/textoCelulaExcel';
import {
  indiceReferencia,
  rotuloMesLocal,
  rotuloPeriodoLocal,
  type MesDoQuadro,
} from '@/utils/controleTela';
import type { MesAno, Unidade } from '@/services/bancosHoras/calculo';
import type { ResultadoUnidade } from '@/services/bancosHoras/motorBancosHoras';
import type {
  ChamadoDoBanco,
  DetalheRequerimentoExcel,
  SaldoParcialBanco,
} from '@/services/controleSaldoParcialService';

type T = (chave: string, valores?: Record<string, unknown>) => string;

export interface OpcoesConteudo {
  t: T;
  idioma: string;
  /**
   * Tamanho das tabelas do HTML em relação à tela. Padrão 0,8: o e-mail do Saldo Parcial mostra a
   * imagem em 1200px e as tabelas ficavam grandes (18/12/2026). A imagem do Book usa 1: o e-mail
   * do Book já a reduz para 700px.
   */
  escala?: number;
}

export interface OpcoesExcel extends OpcoesConteudo {
  /** Nome da empresa: coluna CLIENTE dos requerimentos e nome do arquivo */
  empresa: string;
  /** Campos dos requerimentos que só o Excel mostra, pelo id */
  requerimentos?: Record<string, DetalheRequerimentoExcel>;
}

type Campo = keyof ResultadoUnidade;

const SEM_VALOR = '—';

const escapar = (texto: string | null | undefined) =>
  String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const unidadesDo = (b: SaldoParcialBanco): Unidade[] =>
  b.tipoContrato === 'ambos'
    ? ['horas', 'tickets']
    : [b.tipoContrato === 'tickets' ? 'tickets' : 'horas'];

const quantidade = (u: Unidade, n: number, sinal?: 'sempre') =>
  u === 'horas'
    ? formatarHoras(n, { sinal })
    : sinal === 'sempre' && n > 0
      ? `+${n}`
      : n < 0
        ? `−${-n}`
        : String(n);

const referencia = (b: SaldoParcialBanco) => b.meses[indiceReferencia(b.meses)];

const mesmoMes = (a: MesAno, b: MesAno) => a.mes === b.mes && a.ano === b.ano;

/** Mês da coluna; o que ainda não começou leva a marca de projetado */
const cabecalhoDoMes = (m: MesDoQuadro, { t, idioma }: OpcoesConteudo) => {
  const rotulo = rotuloMesLocal(m.mes, idioma);
  return m.situacao === 'futuro'
    ? `${rotulo} (${t('controleBancoHoras.quadro.projetado')})`
    : rotulo;
};

/* ------------------------------------------------------------------ */
/* HTML do e-mail: o quadro da tela, tema claro                         */
/* ------------------------------------------------------------------ */

/** Tokens do DS v2 (tema claro), em linha: o HTML vira imagem e não carrega o CSS do app */
const COR = {
  pagina: '#ffffff',
  sutil: '#f0f2f5',
  borda: '#dde1e6',
  texto: '#1b1f24',
  suave: '#5f6670',
  destaque: '#006f7d',
  sucesso: '#1e7a3d',
  perigo: '#b42328',
  infoFundo: '#e0f8fb',
  infoBorda: '#9fe6ee',
  infoTexto: '#006f7d',
  avisoFundo: '#fff3e0',
  avisoTexto: '#a15c00',
};
export const FONTE_TABELAS = `Inter,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif`;

const ESCALA_PADRAO = 0.8;
/** Largura em que o e-mail do Saldo Parcial mostra a imagem das tabelas */
const LARGURA_IMAGEM = 1200;

/** Medida em px já na escala das tabelas */
type Px = (n: number) => string;
const medida =
  (escala: number): Px =>
  (n) =>
    `${Number((n * escala).toFixed(2))}px`;

type Enfase = 'total' | 'info' | 'warning';
type Alinhamento = 'left' | 'center' | 'right';

const fundoDaLinha: Record<Enfase | 'normal', string> = {
  normal: `background:${COR.pagina};`,
  total: `background:${COR.sutil};font-weight:700;`,
  info: `background:${COR.infoFundo};color:${COR.infoTexto};`,
  warning: `background:${COR.avisoFundo};color:${COR.avisoTexto};`,
};

const estiloTh = (alinhar: Alinhamento, destaque: boolean, px: Px) =>
  `height:${px(44)};padding:0 ${px(16)};background:${COR.sutil};border-bottom:1px solid ${COR.borda};` +
  `font-size:${px(12)};font-weight:${destaque ? 600 : 500};text-transform:uppercase;` +
  `letter-spacing:0.04em;color:${destaque ? COR.destaque : COR.suave};white-space:nowrap;` +
  `text-align:${alinhar};`;

interface CelulaCabecalho {
  texto: string;
  alinhar: Alinhamento;
  destaque?: boolean;
}

interface LinhaTabela {
  /** HTML já escapado */
  celulas: string[];
  enfase?: Enfase;
}

/**
 * Tabela num cartão, como as da tela. `compacta`: altura fixa e sem quebra (o quadro); senão o
 * texto quebra (requerimentos, reajustes, observações).
 */
function tabelaHtml(
  cabecalho: CelulaCabecalho[],
  linhas: LinhaTabela[],
  compacta: boolean,
  px: Px
): string {
  const ths = cabecalho
    .map(
      (c) => `<th style="${estiloTh(c.alinhar, c.destaque ?? false, px)}">${escapar(c.texto)}</th>`
    )
    .join('');
  const trs = linhas
    .map((l, i) => {
      const borda = i < linhas.length - 1 ? `border-bottom:1px solid ${COR.borda};` : '';
      const tds = l.celulas
        .map((v, c) => {
          const base = compacta
            ? `height:${px(44)};padding:0 ${px(16)};white-space:nowrap;`
            : `padding:${px(10)} ${px(16)};vertical-align:top;`;
          return `<td style="${base}${borda}text-align:${cabecalho[c]?.alinhar ?? 'left'};">${v}</td>`;
        })
        .join('');
      return `<tr style="${fundoDaLinha[l.enfase ?? 'normal']}">${tds}</tr>`;
    })
    .join('');
  return (
    `<div style="border:1px solid ${COR.borda};border-radius:${px(12)};overflow:hidden;background:${COR.pagina};margin:0 0 ${px(16)};">` +
    `<table style="width:100%;border-collapse:collapse;font-family:${FONTE_TABELAS};font-size:${px(14)};color:${COR.texto};font-variant-numeric:tabular-nums;">` +
    `<thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`
  );
}

/** Saldo como na tela: horas em verde ou vermelho; tickets só em vermelho quando negativo */
function corDoSaldo(u: Unidade, n: number, texto: string): string {
  const cor = n < 0 ? COR.perigo : u === 'horas' && n > 0 ? COR.sucesso : null;
  return cor ? `<span style="color:${cor};">${texto}</span>` : texto;
}

/** Uma linha do quadro: o texto de cada mês (nulo sem resultado) e o número, para a cor */
interface LinhaQuadro {
  rotulo: string;
  enfase?: Enfase;
  /** Linha de saldo: verde ou vermelho no HTML */
  saldo?: boolean;
  valores: ({ texto: string; n: number } | null)[];
}

/** Linhas do quadro, as mesmas da tela, com o valor de cada mês (o futuro, projetado) */
function linhasDoQuadro(
  b: SaldoParcialBanco,
  u: Unidade,
  { t, idioma }: OpcoesConteudo
): LinhaQuadro[] {
  const q = (chave: string, valores?: Record<string, unknown>) =>
    t(`controleBancoHoras.quadro.${chave}`, valores);
  const doMes = (m: MesDoQuadro) => m.resultado?.[u] ?? null;
  const algum = (campo: Campo) => b.meses.some((m) => Number(doMes(m)?.[campo] ?? 0) !== 0);
  const moeda = (v: number) =>
    new Intl.NumberFormat(idioma, { style: 'currency', currency: 'BRL' }).format(v);

  const linha = (
    campo: Campo,
    rotulo: string,
    opcoes: {
      enfase?: Enfase;
      sinal?: 'sempre';
      saldo?: boolean;
      formato?: (n: number) => string;
    } = {}
  ): LinhaQuadro => ({
    rotulo,
    enfase: opcoes.enfase,
    saldo: opcoes.saldo,
    valores: b.meses.map((m) => {
      const r = doMes(m);
      if (!r) return null;
      const n = Number(r[campo]);
      return { n, texto: (opcoes.formato ?? ((x: number) => quantidade(u, x, opcoes.sinal)))(n) };
    }),
  });

  const linhas = [
    linha('baseline', q('baseline')),
    linha('repasseAnterior', q('repasseAnterior')),
    linha('saldoAUtilizar', q('disponivel'), { enfase: 'total' }),
    linha('consumo', q('chamados')),
    linha('requerimentos', q('requerimentos')),
    linha('reajustes', q('reajustes'), { sinal: 'sempre' }),
    linha('consumoTotal', q('consumoTotal'), { enfase: 'total' }),
    linha('saldo', q('saldo'), { enfase: 'total', saldo: true }),
    linha('repasse', q('repasse', { n: referencia(b)?.resultado?.percentualRepasse ?? 0 })),
  ];
  if (algum('consumidoDeOutros'))
    linhas.push(linha('consumidoDeOutros', q('consumidoDeOutros'), { enfase: 'info' }));
  if (algum('cedidoAOutros'))
    linhas.push(linha('cedidoAOutros', q('cedidoAOutros'), { enfase: 'warning' }));
  if (algum('consumidoDeOutros') || algum('cedidoAOutros'))
    linhas.push(linha('saldoFinal', q('saldoFinal'), { enfase: 'total', saldo: true }));
  if (algum('excedente')) {
    linhas.push(linha('excedente', q('excedente'), { enfase: 'warning' }));
    linhas.push(linha('valorExcedente', q('valorFaturar'), { enfase: 'total', formato: moeda }));
  }
  return linhas;
}

/** A linha do quadro no HTML: texto escapado e o saldo na cor da tela */
const linhaHtml = (l: LinhaQuadro, u: Unidade): LinhaTabela => ({
  enfase: l.enfase,
  celulas: [
    escapar(l.rotulo),
    ...l.valores.map((v) =>
      v ? (l.saldo ? corDoSaldo(u, v.n, escapar(v.texto)) : escapar(v.texto)) : SEM_VALOR
    ),
  ],
});

/** Estilo de texto; a margem em px da tela (topo, lados, base) */
const estiloTexto = (tamanho: number, peso: number, cor: string, margem: number[], px: Px) =>
  `margin:${margem.map(px).join(' ')};font-family:${FONTE_TABELAS};font-size:${px(tamanho)};font-weight:${peso};color:${cor};`;

const tituloSecao = (texto: string, px: Px) =>
  `<p style="${estiloTexto(14, 600, COR.texto, [20, 0, 8], px)}">${escapar(texto)}</p>`;

function blocoHtml(b: SaldoParcialBanco, opcoes: OpcoesConteudo): string {
  const { t, idioma } = opcoes;
  const s = (chave: string, valores?: Record<string, unknown>) =>
    t(`controleBancoHoras.saldoParcial.${chave}`, valores);
  const mesTexto = (m: MesAno) => rotuloMesLocal(m, idioma);
  const unidades = unidadesDo(b);
  const ref = referencia(b);
  const px = medida(opcoes.escala ?? ESCALA_PADRAO);
  const partes: string[] = [
    `<h3 style="${estiloTexto(18, 600, COR.texto, [0, 0, 2], px)}">${escapar(b.nome)}</h3>`,
    `<p style="${estiloTexto(13, 400, COR.suave, [0, 0, 12], px)}">${escapar(
      s('periodo', {
        periodo: rotuloPeriodoLocal(
          b.meses.map((m) => m.mes),
          idioma
        ),
      })
    )}</p>`,
  ];

  // Como na tela: a primeira coluna diz a unidade e o mês de referência fica em destaque
  for (const u of unidades) {
    partes.push(
      tabelaHtml(
        [
          { texto: t(`controleBancoHoras.quadro.${u}`), alinhar: 'left' },
          ...b.meses.map((m) => ({
            texto: cabecalhoDoMes(m, opcoes),
            alinhar: 'center' as const,
            destaque: m === ref,
          })),
        ],
        linhasDoQuadro(b, u, opcoes).map((l) => linhaHtml(l, u)),
        true,
        px
      )
    );
  }

  const saldoRef = ref?.resultado?.[unidades[0]]?.saldo ?? 0;
  if (b.consomeOutrosBancos && saldoRef < 0) {
    partes.push(
      `<div style="padding:${px(12)} ${px(16)};border:1px solid ${COR.infoBorda};border-radius:${px(12)};background:${COR.infoFundo};${estiloTexto(13, 400, COR.infoTexto, [0, 0, 16], px)}">${escapar(
        s('saldoNegativo', { mes: mesTexto(b.meses[b.meses.length - 1].mes) })
      )}</div>`
    );
  }

  if (b.requerimentos.length) {
    partes.push(tituloSecao(s('requerimentos'), px));
    partes.push(
      tabelaHtml(
        [
          { texto: s('colunaRequerimento'), alinhar: 'left' },
          { texto: s('colunaModulo'), alinhar: 'left' },
          { texto: s('colunaCobranca'), alinhar: 'left' },
          { texto: s('colunaSituacao'), alinhar: 'left' },
          ...unidades.map((u) => ({
            texto: s(u === 'horas' ? 'colunaHoras' : 'colunaTickets'),
            alinhar: 'right' as const,
          })),
        ],
        b.requerimentos.map((r) => ({
          celulas: [
            `<span style="font-weight:600;">${escapar(r.chamado)}</span><br/><span style="color:${COR.suave};">${escapar(r.titulo)}</span>`,
            escapar(r.modulo),
            escapar(mesTexto(r.mes)),
            escapar(s(r.situacao)),
            ...unidades.map((u) =>
              escapar(u === 'horas' ? formatarHoras(r.minutos) : String(r.tickets))
            ),
          ],
        })),
        false,
        px
      )
    );
  }

  if (b.reajustes.length) {
    partes.push(tituloSecao(s('reajustes'), px));
    partes.push(
      tabelaHtml(
        [
          { texto: s('colunaMes'), alinhar: 'left' },
          { texto: s('colunaReajuste'), alinhar: 'right' },
          { texto: s('colunaMotivo'), alinhar: 'left' },
        ],
        b.reajustes.map((r) => {
          const sinal = r.tipo === 'saida' ? 1 : -1;
          const valor = unidades
            .map((u) => quantidade(u, sinal * (u === 'horas' ? r.minutos : r.tickets), 'sempre'))
            .join(' · ');
          return {
            celulas: [escapar(mesTexto(r.mes)), escapar(valor), escapar(r.justificativa)],
          };
        }),
        false,
        px
      )
    );
  }

  if (b.observacoes.length) {
    partes.push(tituloSecao(s('observacoes'), px));
    partes.push(
      tabelaHtml(
        [
          { texto: s('colunaMes'), alinhar: 'left' },
          { texto: s('colunaObservacao'), alinhar: 'left' },
        ],
        b.observacoes.map((o) => ({ celulas: [escapar(mesTexto(o.mes)), escapar(o.texto)] })),
        false,
        px
      )
    );
  }

  return `<div style="margin:0 0 ${px(32)};">${partes.join('')}</div>`;
}

/** As tabelas do e-mail: um bloco por banco, na ordem */
export function gerarHtmlTabelasBancos(
  bancos: SaldoParcialBanco[],
  opcoes: OpcoesConteudo
): string {
  const escala = opcoes.escala ?? ESCALA_PADRAO;
  const blocos = bancos.map((b) => blocoHtml(b, opcoes)).join('');
  // Menor também na largura: as colunas do quadro não se espalham pela imagem inteira
  return escala === 1
    ? blocos
    : `<div style="max-width:${LARGURA_IMAGEM * escala}px;">${blocos}</div>`;
}

/* ------------------------------------------------------------------ */
/* Excel: o layout do legado (gerarExcelConsumoHoras)                   */
/* ------------------------------------------------------------------ */

const ESTILO_CABECALHO = {
  font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
  fill: { fgColor: { rgb: '2563EB' } },
  alignment: { horizontal: 'center', vertical: 'center' },
};
const ESTILO_HORAS = { numFmt: '[h]:mm:ss', alignment: { horizontal: 'center' } };
const ESTILO_TOTAL_HORAS = { ...ESTILO_HORAS, font: { bold: true } };

/** Colunas da aba de consumo e larguras, na ordem do legado */
const COLUNAS_CONSUMO: [string, number][] = [
  ['chamado', 12],
  ['codResolucao', 35],
  ['empresa', 30],
  ['categoria', 30],
  ['estado', 10],
  ['tarefa', 14],
  ['tipoTarefa', 12],
  ['servicoTarefa', 35],
  ['dataSistema', 14],
  ['dataAtividade', 14],
  ['dataAbertura', 14],
  ['dataSolucao', 14],
  ['analista', 30],
  ['responsavel', 30],
  ['solicitante', 30],
  ['horas', 10],
  ['minutos', 16],
  ['atividadeInterna', 16],
  ['grupo', 30],
  ['descricaoTarefa', 60],
  ['descricaoSolicitacao', 60],
  ['solucao', 60],
];
const COL_HORAS = COLUNAS_CONSUMO.findIndex(([c]) => c === 'horas');

const COLUNAS_REQUERIMENTOS: [string, number][] = [
  ['chamado', 14],
  ['cliente', 25],
  ['modulo', 15],
  ['descricao', 50],
  ['horasFuncional', 14],
  ['horasTecnico', 14],
  ['horasTotal', 12],
  ['tipoCobranca', 18],
  ['dataEnvio', 14],
  ['dataAprovacao', 16],
  ['mesCobranca', 14],
  ['valorTotal', 14],
  ['observacao', 40],
];

const COLUNAS_OBSERVACOES: [string, number][] = [
  ['tipo', 12],
  ['periodo', 18],
  ['observacao', 60],
  ['usuario', 25],
  ['data', 14],
  ['tipoAjuste', 14],
  ['valorHoras', 14],
];

const LARGURA_BANCO = 30;

type Celula = string | number;

const dataBrasilia = (iso: string | null, idioma: string) =>
  iso
    ? new Intl.DateTimeFormat(idioma === 'en' ? 'en-GB' : idioma, {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(iso))
    : '';

/** Data sem hora (requerimento): "2026-10-02" → "02/10/2026", sem fuso */
const dataSimples = (data: string | null) => {
  const [ano, mes, dia] = String(data ?? '')
    .slice(0, 10)
    .split('-');
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : '';
};

/** Horas decimais em H:MM, como no legado; vazio sem valor */
const horasDecimais = (valor: number | null | undefined) => {
  if (valor == null || Number.isNaN(Number(valor))) return '';
  const total = Math.round(Number(valor) * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** Mês por extenso com a primeira maiúscula: "Outubro" */
const mesPorExtenso = (m: MesAno, idioma: string) => {
  const nome = new Intl.DateTimeFormat(idioma, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(m.ano, m.mes - 1, 1))
  );
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

/** Nomes de aba: sem : \ / ? * [ ], até 31 caracteres e sem repetir */
function criarNomeador(): (nome: string) => string {
  const usados = new Set<string>();
  return (nome) => {
    const base =
      nome
        .replace(/[:\\/?*[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 31) || 'Banco';
    let candidato = base;
    for (let i = 2; usados.has(candidato.toLowerCase()); i++) {
      const sufixo = ` (${i})`;
      candidato = `${base.slice(0, 31 - sufixo.length)}${sufixo}`;
    }
    usados.add(candidato.toLowerCase());
    return candidato;
  };
}

/** Folha com o cabeçalho do legado na primeira linha e as larguras das colunas */
function folha(colunas: [string, number][], titulos: string[], linhas: Celula[][]) {
  const ws = XLSX.utils.aoa_to_sheet(limitarCelulasExcel([titulos, ...linhas]));
  titulos.forEach((_, c) => {
    const ref = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[ref]) ws[ref].s = ESTILO_CABECALHO;
  });
  ws['!cols'] = colunas.map(([, width]) => ({ width }));
  return ws;
}

function abaDeConsumo(b: SaldoParcialBanco, chamados: ChamadoDoBanco[], opcoes: OpcoesExcel) {
  const { t, idioma } = opcoes;
  const x = (chave: string) => t(`controleBancoHoras.saldoParcial.excel.${chave}`);
  const data = (iso: string | null) => dataBrasilia(iso, idioma);
  const unidades = unidadesDo(b);
  const doMes = chamados.filter((c) => mesmoMes(c.mes, referencia(b).mes));

  const linhas: Celula[][] = doMes.map((c) => [
    c.chamado ?? '',
    (c.codResolucao ?? '').replace(/\s*\(Banco.*$/i, ''),
    c.empresa ?? '',
    c.categoria ?? '',
    c.estado ?? '',
    c.tarefa ?? '',
    c.tipoChamado ?? '',
    c.itemConfiguracao ?? '',
    data(c.dataSistema),
    data(c.fonte === 'apontamento' ? c.data : null),
    data(c.dataAbertura),
    data(c.dataSolucao),
    c.analista ?? '',
    c.responsavel || c.analista || '',
    c.solicitante ?? '',
    c.minutos / (24 * 60),
    c.minutos,
    c.atividadeInterna ?? '',
    c.grupo ?? '',
    c.descricaoTarefa ?? '',
    c.descricaoChamado ?? '',
    c.solucaoChamado ?? '',
  ]);

  const totais: Celula[][] = [];
  const total = (rotulo: string, valor: number) => {
    const l: Celula[] = Array(COLUNAS_CONSUMO.length).fill('');
    l[COL_HORAS - 1] = rotulo;
    l[COL_HORAS] = valor;
    totais.push(l);
  };
  const minutos = doMes.reduce((s, c) => s + c.minutos, 0);
  if (unidades.includes('horas')) total(x('totalHoras'), minutos / (24 * 60));
  if (unidades.includes('tickets'))
    total(
      x('totalTickets'),
      doMes.reduce((s, c) => s + c.tickets, 0)
    );

  const ws = folha(
    COLUNAS_CONSUMO,
    COLUNAS_CONSUMO.map(([c]) => x(`consumo.${c}`)),
    [...linhas, [], ...totais]
  );

  // HORAS em tempo nativo do Excel: a soma e totais acima de 24h aparecem certos
  for (let r = 1; r <= linhas.length; r++) {
    const ref = XLSX.utils.encode_cell({ r, c: COL_HORAS });
    if (ws[ref]) {
      ws[ref].t = 'n';
      ws[ref].s = ESTILO_HORAS;
    }
  }
  if (unidades.includes('horas')) {
    const ref = XLSX.utils.encode_cell({ r: linhas.length + 2, c: COL_HORAS });
    ws[ref] = { t: 'n', v: minutos / (24 * 60), s: ESTILO_TOTAL_HORAS };
  }
  return ws;
}

/** Linhas de uma aba que junta os bancos: com mais de um, a primeira coluna diz o banco */
const comBanco = (varios: boolean, banco: string, linha: Celula[]) =>
  varios ? [banco, ...linha] : linha;

function abaDeRequerimentos(bancos: SaldoParcialBanco[], opcoes: OpcoesExcel) {
  const x = (chave: string) => opcoes.t(`controleBancoHoras.saldoParcial.excel.${chave}`);
  const varios = bancos.length > 1;
  const linhas = bancos.flatMap((b) =>
    b.requerimentos
      .filter((r) => mesmoMes(r.mes, referencia(b).mes))
      .map((r) => {
        const d = opcoes.requerimentos?.[r.id];
        return comBanco(varios, b.nome, [
          r.chamado ?? '',
          opcoes.empresa,
          r.modulo ?? '',
          r.titulo ?? '',
          horasDecimais(d?.horasFuncional),
          horasDecimais(d?.horasTecnico),
          horasDecimais(d?.horasTotal ?? r.minutos / 60),
          d?.tipoCobranca ?? '',
          dataSimples(d?.dataEnvio ?? null),
          dataSimples(d?.dataAprovacao ?? null),
          d?.mesCobranca ?? `${String(r.mes.mes).padStart(2, '0')}/${r.mes.ano}`,
          d?.valorTotal ?? '',
          d?.observacao ?? '',
        ]);
      })
  );
  if (linhas.length === 0) return null;
  return folha(
    varios ? [['banco', LARGURA_BANCO], ...COLUNAS_REQUERIMENTOS] : COLUNAS_REQUERIMENTOS,
    comBanco(
      varios,
      x('banco'),
      COLUNAS_REQUERIMENTOS.map(([c]) => x(`requerimentos.${c}`))
    ) as string[],
    linhas
  );
}

function abaDeObservacoes(bancos: SaldoParcialBanco[], opcoes: OpcoesExcel) {
  const { t, idioma } = opcoes;
  const x = (chave: string) => t(`controleBancoHoras.saldoParcial.excel.${chave}`);
  const periodo = (m: MesAno) => `${mesPorExtenso(m, idioma)}/${m.ano}`;
  const varios = bancos.length > 1;
  const linhas = bancos.flatMap((b) => {
    const ref = referencia(b).mes;
    return [
      ...b.observacoes
        .filter((o) => mesmoMes(o.mes, ref))
        .map((o) =>
          comBanco(varios, b.nome, [x('manual'), periodo(o.mes), o.texto, '', '', '', ''])
        ),
      ...b.reajustes
        .filter((r) => mesmoMes(r.mes, ref))
        .map((r) =>
          comBanco(varios, b.nome, [
            x('ajuste'),
            periodo(r.mes),
            r.justificativa,
            '',
            '',
            x(r.tipo === 'entrada' ? 'entrada' : 'saida'),
            r.minutos ? horasDecimais(r.minutos / 60) : r.tickets ? r.tickets : '',
          ])
        ),
    ];
  });
  if (linhas.length === 0) return null;
  return folha(
    varios ? [['banco', LARGURA_BANCO], ...COLUNAS_OBSERVACOES] : COLUNAS_OBSERVACOES,
    comBanco(
      varios,
      x('banco'),
      COLUNAS_OBSERVACOES.map(([c]) => x(`observacoes.${c}`))
    ) as string[],
    linhas
  );
}

/**
 * Excel do Saldo Parcial no layout do legado: consumo do mês de referência (uma aba por banco
 * quando há mais de um), requerimentos e observações
 */
export function montarWorkbookBancos(
  bancos: SaldoParcialBanco[],
  chamados: Record<string, ChamadoDoBanco[]>,
  opcoes: OpcoesExcel
): XLSX.WorkBook {
  const x = (chave: string) => opcoes.t(`controleBancoHoras.saldoParcial.excel.${chave}`);
  const wb = XLSX.utils.book_new();
  // As abas fixas primeiro: um banco com o mesmo nome ganha o sufixo, não elas
  const nomear = criarNomeador();
  const nomeRequerimentos = nomear(x('abaRequerimentos'));
  const nomeObservacoes = nomear(x('abaObservacoes'));
  const nomes = bancos.length === 1 ? [nomear(x('abaConsumo'))] : bancos.map((b) => nomear(b.nome));
  bancos.forEach((b, i) =>
    XLSX.utils.book_append_sheet(wb, abaDeConsumo(b, chamados[b.bancoId] ?? [], opcoes), nomes[i])
  );
  const requerimentos = abaDeRequerimentos(bancos, opcoes);
  if (requerimentos) XLSX.utils.book_append_sheet(wb, requerimentos, nomeRequerimentos);
  const observacoes = abaDeObservacoes(bancos, opcoes);
  if (observacoes) XLSX.utils.book_append_sheet(wb, observacoes, nomeObservacoes);
  return wb;
}

/** O Excel pronto para anexar, com o nome do legado ("Consumo de Horas ACME - Outubro 2026") */
export function gerarExcelBancos(
  bancos: SaldoParcialBanco[],
  chamados: Record<string, ChamadoDoBanco[]>,
  opcoes: OpcoesExcel
): File {
  const wb = montarWorkbookBancos(bancos, chamados, opcoes);
  const conteudo = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const mes = bancos[0] ? referencia(bancos[0]).mes : null;
  const nome = opcoes
    .t('controleBancoHoras.saldoParcial.excel.arquivo', {
      empresa: opcoes.empresa,
      mes: mes ? `${mesPorExtenso(mes, opcoes.idioma)} ${mes.ano}` : '',
    })
    .replace(/[\\/:*?"<>|]/g, ' ');
  return new File([conteudo], nome, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/* ------------------------------------------------------------------ */
/* Abas de consumo do Excel do Book: resumo e uma aba por banco         */
/* (o formato anterior do Excel do Saldo Parcial, mantido só no Book)   */
/* ------------------------------------------------------------------ */

const AZUL_BOOK = '1F497D';
const ESTILO_CABECALHO_BOOK = {
  font: { bold: true, color: { rgb: 'FFFFFF' } },
  fill: { fgColor: { rgb: AZUL_BOOK } },
  alignment: { vertical: 'center' },
};
const ESTILO_TITULO_BOOK = { font: { bold: true, sz: 13, color: { rgb: AZUL_BOOK } } };

/** Linhas da aba e os índices das linhas de título e de cabeçalho, para o estilo */
interface AbaBook {
  linhas: (string | number)[][];
  titulos: number[];
  cabecalhos: number[];
}

function abaDoBancoBook(
  b: SaldoParcialBanco,
  chamados: ChamadoDoBanco[],
  opcoes: OpcoesConteudo
): AbaBook {
  const { t, idioma } = opcoes;
  const s = (chave: string, valores?: Record<string, unknown>) =>
    t(`controleBancoHoras.saldoParcial.${chave}`, valores);
  const mesTexto = (m: MesAno) => rotuloMesLocal(m, idioma);
  const unidades = unidadesDo(b);
  const aba: AbaBook = { linhas: [], titulos: [], cabecalhos: [] };
  const titulo = (texto: string) => {
    aba.titulos.push(aba.linhas.length);
    aba.linhas.push([texto]);
  };
  const cabecalho = (colunas: string[]) => {
    aba.cabecalhos.push(aba.linhas.length);
    aba.linhas.push(colunas);
  };

  titulo(b.nome);
  aba.linhas.push([
    s('periodo', {
      periodo: rotuloPeriodoLocal(
        b.meses.map((m) => m.mes),
        idioma
      ),
    }),
  ]);
  for (const u of unidades) {
    aba.linhas.push([]);
    if (unidades.length > 1) titulo(t(`controleBancoHoras.quadro.${u}`));
    cabecalho([s('indicador'), ...b.meses.map((m) => cabecalhoDoMes(m, opcoes))]);
    for (const l of linhasDoQuadro(b, u, opcoes))
      aba.linhas.push([l.rotulo, ...l.valores.map((v) => (v ? v.texto : SEM_VALOR))]);
  }

  aba.linhas.push([]);
  titulo(s('chamados'));
  cabecalho([
    s('colunaMes'),
    s('colunaOrigem'),
    s('colunaChamado'),
    s('colunaTarefa'),
    s('colunaData'),
    s('colunaGrupo'),
    s('colunaIc'),
    s('colunaAnalista'),
    s('colunaSolicitante'),
    s('colunaDescricaoTarefa'),
    s('colunaDescricaoChamado'),
    s('colunaSolucao'),
    s('colunaHoras'),
    s('colunaTickets'),
  ]);
  for (const c of chamados) {
    aba.linhas.push([
      mesTexto(c.mes),
      s(`origem.${c.fonte}`),
      c.chamado ?? '',
      c.tarefa ?? '',
      dataBrasilia(c.data, idioma),
      c.grupo ?? '',
      c.itemConfiguracao ?? '',
      c.analista ?? '',
      c.solicitante ?? '',
      c.descricaoTarefa ?? '',
      c.descricaoChamado ?? '',
      c.solucaoChamado ?? '',
      formatarHoras(c.minutos),
      c.tickets,
    ]);
  }
  const total = Array<string | number>(14).fill('');
  total[11] = s('total');
  total[12] = formatarHoras(chamados.reduce((soma, c) => soma + c.minutos, 0));
  total[13] = chamados.reduce((soma, c) => soma + c.tickets, 0);
  aba.linhas.push(total);

  if (b.requerimentos.length) {
    aba.linhas.push([]);
    titulo(s('requerimentos'));
    cabecalho([
      s('colunaChamado'),
      s('colunaRequerimento'),
      s('colunaModulo'),
      s('colunaCobranca'),
      s('colunaSituacao'),
      s('colunaHoras'),
      s('colunaTickets'),
    ]);
    for (const r of b.requerimentos)
      aba.linhas.push([
        r.chamado,
        r.titulo,
        r.modulo,
        mesTexto(r.mes),
        s(r.situacao),
        formatarHoras(r.minutos),
        r.tickets,
      ]);
  }
  if (b.reajustes.length) {
    aba.linhas.push([]);
    titulo(s('reajustes'));
    cabecalho([s('colunaMes'), s('colunaHoras'), s('colunaTickets'), s('colunaMotivo')]);
    for (const r of b.reajustes) {
      const sinal = r.tipo === 'saida' ? 1 : -1;
      aba.linhas.push([
        mesTexto(r.mes),
        quantidade('horas', sinal * r.minutos, 'sempre'),
        quantidade('tickets', sinal * r.tickets, 'sempre'),
        r.justificativa,
      ]);
    }
  }
  if (b.observacoes.length) {
    aba.linhas.push([]);
    titulo(s('observacoes'));
    cabecalho([s('colunaMes'), s('colunaObservacao')]);
    for (const o of b.observacoes) aba.linhas.push([mesTexto(o.mes), o.texto]);
  }
  return aba;
}

function abaResumoBook(bancos: SaldoParcialBanco[], { t, idioma }: OpcoesConteudo): AbaBook {
  const s = (chave: string) => t(`controleBancoHoras.saldoParcial.${chave}`);
  const q = (chave: string) => t(`controleBancoHoras.quadro.${chave}`);
  const aba: AbaBook = { linhas: [], titulos: [], cabecalhos: [0] };
  aba.linhas.push([
    s('colunaBanco'),
    s('colunaPeriodo'),
    s('colunaUnidade'),
    q('disponivel'),
    q('consumoTotal'),
    q('saldo'),
  ]);
  for (const b of bancos) {
    const ref = referencia(b);
    for (const u of unidadesDo(b)) {
      const r = ref?.resultado?.[u];
      aba.linhas.push([
        b.nome,
        rotuloPeriodoLocal(
          b.meses.map((m) => m.mes),
          idioma
        ),
        q(u),
        r ? quantidade(u, r.saldoAUtilizar) : SEM_VALOR,
        r ? quantidade(u, r.consumoTotal) : SEM_VALOR,
        r ? quantidade(u, r.saldo) : SEM_VALOR,
      ]);
    }
  }
  return aba;
}

function folhaBook({ linhas, titulos, cabecalhos }: AbaBook): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(limitarCelulasExcel(linhas));
  const colunas = Math.max(...linhas.map((l) => l.length), 1);
  for (const linha of cabecalhos) {
    for (let c = 0; c < linhas[linha].length; c++) {
      const ref = XLSX.utils.encode_cell({ r: linha, c });
      if (ws[ref]) ws[ref].s = ESTILO_CABECALHO_BOOK;
    }
  }
  for (const linha of titulos) {
    const ref = XLSX.utils.encode_cell({ r: linha, c: 0 });
    if (ws[ref]) ws[ref].s = ESTILO_TITULO_BOOK;
  }
  ws['!cols'] = Array.from({ length: colunas }, (_, c) => ({
    wch: Math.min(
      50,
      Math.max(10, ...linhas.map((l) => String(l[c] ?? '').length + 2).filter((n) => n < 60))
    ),
  }));
  return ws;
}

/** Abas de consumo do Excel do Book: resumo e uma aba por banco, com o quadro e os chamados */
export function montarAbasBancosBook(
  bancos: SaldoParcialBanco[],
  chamados: Record<string, ChamadoDoBanco[]>,
  opcoes: OpcoesConteudo
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const nomear = criarNomeador();
  XLSX.utils.book_append_sheet(
    wb,
    folhaBook(abaResumoBook(bancos, opcoes)),
    nomear(opcoes.t('controleBancoHoras.saldoParcial.abaResumo'))
  );
  for (const b of bancos)
    XLSX.utils.book_append_sheet(
      wb,
      folhaBook(abaDoBancoBook(b, chamados[b.bancoId] ?? [], opcoes)),
      nomear(b.nome)
    );
  return wb;
}
