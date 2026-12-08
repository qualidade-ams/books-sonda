// Exportação do processo: diagrama (PNG e PDF) e procedimento (PDF), este seguindo a aba Procedimento.
import { getNodesBounds, getViewportForBounds, type Node } from '@xyflow/react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CargoProcesso, FluxoProcesso, PapelRaci, Processo } from '@/types/fluxosProcessos';
import { BADGE_STATUS, cargosComPapel, ehDecisao, nomeCargo, ordenarEtapas } from './utils';

const NAO_INFORMADO = 'Não informado';

const tituloProcesso = (p: Processo) => [p.codigo, p.nome].filter(Boolean).join(' ');

export interface EtapaProcedimento {
  numero: string;
  titulo: string;
  descricao: string;
  prazo: string;
  responsavel: string;
  aprovador: string;
  consultado: string;
  informado: string;
  entradas: string;
  saidas: string;
  sistemas: string;
}

export function conteudoProcedimento(
  processo: Processo,
  fluxo: FluxoProcesso,
  cargos: CargoProcesso[]
) {
  let numero = 0;
  const etapas = ordenarEtapas(fluxo.nodes, fluxo.edges).map((e): EtapaProcedimento => {
    const doc = e.data.doc;
    if (ehDecisao(e)) {
      return {
        numero: '',
        titulo: `Decisão: ${e.data.rotulo}`,
        descricao: doc?.descricao ?? '',
        prazo: '',
        responsavel: '',
        aprovador: '',
        consultado: '',
        informado: '',
        entradas: '',
        saidas: '',
        sistemas: '',
      };
    }
    const papeis = (papel: PapelRaci) =>
      cargosComPapel(e, papel)
        .map((c) => nomeCargo(cargos, c))
        .join(', ') || '—';
    return {
      numero: String(++numero),
      titulo: e.data.rotulo,
      descricao: doc?.descricao ?? '',
      prazo: doc?.prazo ?? '',
      responsavel: papeis('R'),
      aprovador: papeis('A'),
      consultado: papeis('C'),
      informado: papeis('I'),
      entradas: (doc?.entradas ?? []).join(', '),
      saidas: (doc?.saidas ?? []).join(', '),
      sistemas: (doc?.sistemas ?? []).join(', '),
    };
  });

  return {
    titulo: tituloProcesso(processo),
    subtitulo: `Versão ${processo.versao} — ${BADGE_STATUS[processo.status].rotulo}`,
    campos: [
      ['Objetivo', processo.objetivo || NAO_INFORMADO],
      ['Escopo', processo.escopo || NAO_INFORMADO],
      ['Gatilho', processo.gatilho || NAO_INFORMADO],
      [
        'Dono do processo',
        processo.donoCargoId ? nomeCargo(cargos, processo.donoCargoId) : NAO_INFORMADO,
      ],
    ] as [string, string][],
    regras: processo.regras,
    indicadores: processo.indicadores,
    etapas,
  };
}

const AZUL_SONDA: [number, number, number] = [37, 99, 235];

export function documentoProcedimento(
  processo: Processo,
  fluxo: FluxoProcesso,
  cargos: CargoProcesso[]
): jsPDF {
  const c = conteudoProcedimento(processo, fluxo, cargos);
  const pdf = new jsPDF('landscape', 'mm', 'a4');
  const margem = 14;

  pdf.setFontSize(16);
  pdf.setTextColor(...AZUL_SONDA);
  pdf.text(c.titulo, margem, 18);
  pdf.setFontSize(10);
  pdf.setTextColor(90, 90, 90);
  pdf.text(c.subtitulo, margem, 24);

  autoTable(pdf, {
    startY: 30,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1.5 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
    body: [
      ...c.campos,
      ...(c.regras.length ? [['Regras de negócio', c.regras.map((r) => `• ${r}`).join('\n')]] : []),
      ...(c.indicadores.length ? [['Indicadores', c.indicadores.join(', ')]] : []),
    ],
  });

  const y = (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;
  pdf.setFontSize(12);
  pdf.setTextColor(30, 30, 30);
  pdf.text('Etapas', margem, y + 10);

  autoTable(pdf, {
    startY: y + 13,
    headStyles: { fillColor: AZUL_SONDA, fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 1.5, valign: 'top' },
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 70 } },
    head: [
      [
        '#',
        'Etapa',
        'Responsável',
        'Aprovador',
        'Consultado',
        'Informado',
        'Prazo',
        'Entradas',
        'Saídas',
        'Sistemas',
      ],
    ],
    body: c.etapas.length
      ? c.etapas.map((e) => [
          e.numero,
          e.descricao ? `${e.titulo}\n${e.descricao}` : e.titulo,
          e.responsavel,
          e.aprovador,
          e.consultado,
          e.informado,
          e.prazo,
          e.entradas,
          e.saidas,
          e.sistemas,
        ])
      : [['', 'Sem etapas documentadas', '', '', '', '', '', '', '', '']],
  });

  const paginas = pdf.getNumberOfPages();
  const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  for (let i = 1; i <= paginas; i++) {
    pdf.setPage(i);
    pdf.setFontSize(8);
    pdf.setTextColor(130, 130, 130);
    const altura = pdf.internal.pageSize.getHeight();
    pdf.text(`Gerado em ${geradoEm}`, margem, altura - 8);
    pdf.text(`Página ${i} de ${paginas}`, pdf.internal.pageSize.getWidth() - margem, altura - 8, {
      align: 'right',
    });
  }
  return pdf;
}

/** Processo_2.2_Atendimento_de_Solicitacao_v1.0_Fluxo.png */
export function nomeArquivoProcesso(processo: Processo, sufixo: string, extensao: string): string {
  const base = tituloProcesso(processo)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^A-Za-z0-9.]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `Processo_${base}_v${processo.versao}_${sufixo}.${extensao}`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const PROPRIEDADES_SVG = [
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'fill',
  'fill-opacity',
  'opacity',
  'font-size',
  'font-weight',
  'font-family',
];

/** Área do diagrama nas coordenadas do fluxo */
export interface AreaDiagrama {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * O html2canvas desenha cada <svg> como uma imagem à parte: sem o CSS da página (cor e espessura
 * das linhas), sem as pontas de seta (o React Flow as define em outro <svg>) e só dentro da caixa
 * do próprio <svg>, que nas conexões não tem tamanho. Grava os estilos nos elementos, copia as
 * pontas de seta para cada <svg> que as usa e, com a área, faz cada <svg> de conexão cobri-la.
 */
export function prepararSvgsParaCaptura(raiz: HTMLElement, area?: AreaDiagrama) {
  // Nome da raia: o html2canvas não desenha writing-mode vertical; vira texto horizontal girado
  raiz.querySelectorAll<HTMLElement>('[data-rotulo-vertical]').forEach((rotulo) => {
    rotulo.style.writingMode = 'horizontal-tb';
    rotulo.style.transform = 'rotate(-90deg)';
    rotulo.style.whiteSpace = 'nowrap';
  });

  const janela = raiz.ownerDocument.defaultView ?? window;
  raiz.querySelectorAll('svg *').forEach((el) => {
    const calculado = janela.getComputedStyle(el);
    PROPRIEDADES_SVG.forEach((p) => {
      const valor = calculado.getPropertyValue(p);
      if (valor) el.setAttribute(p, valor);
    });
  });

  const marcadores = Array.from(raiz.querySelectorAll('marker'));
  raiz.querySelectorAll('svg').forEach((svg) => {
    const ids = new Set<string>();
    svg.querySelectorAll('[marker-end], [marker-start]').forEach((el) =>
      ['marker-end', 'marker-start'].forEach((atributo) => {
        const id = el.getAttribute(atributo)?.match(/#([^'")]+)/)?.[1];
        if (id) ids.add(id);
      })
    );
    const faltando = marcadores.filter((m) => ids.has(m.id) && !svg.contains(m));
    if (!faltando.length) return;
    const defs = raiz.ownerDocument.createElementNS(SVG_NS, 'defs');
    faltando.forEach((m) => defs.appendChild(m.cloneNode(true)));
    svg.insertBefore(defs, svg.firstChild);
  });

  if (!area) return;
  raiz.querySelectorAll<SVGSVGElement>('.react-flow__edges svg').forEach((svg) => {
    if (svg.classList.contains('react-flow__marker')) return;
    svg.setAttribute('viewBox', `${area.x} ${area.y} ${area.width} ${area.height}`);
    svg.setAttribute('width', String(area.width));
    svg.setAttribute('height', String(area.height));
    svg.style.left = `${area.x}px`;
    svg.style.top = `${area.y}px`;
    svg.style.width = `${area.width}px`;
    svg.style.height = `${area.height}px`;
  });
}

/**
 * Diagrama inteiro (não só o trecho visível) como imagem: enquadra todos os nós e renderiza o
 * viewport do React Flow com o html2canvas.
 */
export async function capturarDiagrama(container: HTMLElement, nodes: Node[]): Promise<string> {
  const viewport = container.querySelector<HTMLElement>('.react-flow__viewport');
  if (!viewport || !nodes.length) throw new Error('O fluxo está vazio.');

  const margem = 40;
  const limites = getNodesBounds(nodes);
  const largura = Math.ceil(limites.width + margem * 2);
  const altura = Math.ceil(limites.height + margem * 2);
  const enquadramento = getViewportForBounds(limites, largura, altura, 0.1, 2, 0);

  // Opções do html2canvas 1.x; o @types/html2canvas instalado é da 0.5 e não as conhece
  const opcoes = {
    backgroundColor: '#ffffff',
    width: largura,
    height: altura,
    scale: 2,
    logging: false,
    onclone: (_doc: Document, clone: HTMLElement) => {
      clone.style.width = `${largura}px`;
      clone.style.height = `${altura}px`;
      clone.style.transform = `translate(${enquadramento.x}px, ${enquadramento.y}px) scale(${enquadramento.zoom})`;
      prepararSvgsParaCaptura(clone, {
        x: limites.x - margem,
        y: limites.y - margem,
        width: limites.width + margem * 2,
        height: limites.height + margem * 2,
      });
    },
  };
  const canvas = await html2canvas(
    viewport,
    opcoes as unknown as Parameters<typeof html2canvas>[1]
  );
  return canvas.toDataURL('image/png');
}

/**
 * PDF de uma página com o diagrama: título do processo no alto e a imagem inteira, em tamanho real
 * (a captura sai em escala 2). A página cresce com o diagrama, no mínimo A4, deitada quando ele é
 * mais largo que alto, e respeita o limite de tamanho de página do PDF.
 */
export function documentoDiagrama(processo: Processo, imagem: string): jsPDF {
  const PT_POR_PX = 0.75;
  const ESCALA_CAPTURA = 2;
  const LIMITE_PAGINA = 14400;
  const margem = 36;
  const cabecalho = 34;

  const { width, height } = new jsPDF().getImageProperties(imagem);
  let largura = (width / ESCALA_CAPTURA) * PT_POR_PX;
  let altura = (height / ESCALA_CAPTURA) * PT_POR_PX;
  const reducao = Math.min(
    1,
    (LIMITE_PAGINA - margem * 2) / largura,
    (LIMITE_PAGINA - margem * 2 - cabecalho) / altura
  );
  largura *= reducao;
  altura *= reducao;

  const deitada = largura >= altura;
  const [minLargura, minAltura] = deitada ? [842, 595] : [595, 842];
  const paginaLargura = Math.max(minLargura, largura + margem * 2);
  const paginaAltura = Math.max(minAltura, altura + margem * 2 + cabecalho);
  const pdf = new jsPDF({
    orientation: deitada ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [paginaLargura, paginaAltura],
  });

  pdf.setFontSize(14);
  pdf.setTextColor(...AZUL_SONDA);
  pdf.text(tituloProcesso(processo), margem, margem);
  pdf.setFontSize(9);
  pdf.setTextColor(90, 90, 90);
  pdf.text(
    `Versão ${processo.versao} — ${BADGE_STATUS[processo.status].rotulo}`,
    margem,
    margem + 14
  );
  pdf.addImage(imagem, 'PNG', (paginaLargura - largura) / 2, margem + cabecalho, largura, altura);
  return pdf;
}

export function baixarDataUrl(dataUrl: string, nomeArquivo: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = nomeArquivo;
  link.click();
}
