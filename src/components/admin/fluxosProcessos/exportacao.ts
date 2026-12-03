// Exportação do processo: diagrama (PNG), procedimento (PDF) e matriz RACI (Excel).
// O conteúdo segue as abas Procedimento e Matriz RACI.
import { getNodesBounds, getViewportForBounds, type Node } from '@xyflow/react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { CargoProcesso, FluxoProcesso, PapelRaci, Processo } from '@/types/fluxosProcessos';
import {
  BADGE_STATUS,
  PAPEIS_RACI,
  cargosComPapel,
  ehDecisao,
  nomeCargo,
  ordenarEtapas,
  validarRaci,
} from './utils';

const NAO_INFORMADO = 'Não informado';

const tituloProcesso = (p: Processo) => [p.codigo, p.nome].filter(Boolean).join(' ');

/** Cargos usados no processo (raias, papéis RACI e dono), na ordem do cadastro; nenhum = todos */
export function cargosDaMatriz(
  fluxo: FluxoProcesso,
  cargos: CargoProcesso[],
  donoCargoId: string
): CargoProcesso[] {
  const usados = new Set<string>();
  if (donoCargoId) usados.add(donoCargoId);
  fluxo.nodes.forEach((n) => {
    if (n.type === 'raia' && n.data.cargoId) usados.add(n.data.cargoId);
    Object.keys(n.data.doc?.raci ?? {}).forEach((c) => usados.add(c));
  });
  const filtrados = cargos.filter((c) => usados.has(c.id));
  return filtrados.length ? filtrados : cargos;
}

export function tabelaMatrizRaci(fluxo: FluxoProcesso, colunas: CargoProcesso[]) {
  const tarefas = ordenarEtapas(fluxo.nodes, fluxo.edges).filter((n) => n.type === 'tarefa');
  return {
    cabecalho: ['#', 'Etapa', ...colunas.map((c) => c.nome), 'Pendência'],
    linhas: tarefas.map((t, i) => [
      String(i + 1),
      t.data.rotulo,
      ...colunas.map((c) => t.data.doc?.raci[c.id] ?? ''),
      validarRaci(t) ?? '',
    ]),
  };
}

export function planilhaMatrizRaci(
  processo: Processo,
  fluxo: FluxoProcesso,
  cargos: CargoProcesso[]
): XLSX.WorkBook {
  const colunas = cargosDaMatriz(fluxo, cargos, processo.donoCargoId);
  const { cabecalho, linhas } = tabelaMatrizRaci(fluxo, colunas);
  const legenda = PAPEIS_RACI.map((p) => `${p.papel} = ${p.rotulo}`).join(', ');

  const folha = XLSX.utils.aoa_to_sheet([
    [`${tituloProcesso(processo)} — v${processo.versao} (${BADGE_STATUS[processo.status].rotulo})`],
    [legenda],
    [],
    cabecalho,
    ...linhas,
  ]);
  folha['!cols'] = [{ wch: 4 }, { wch: 50 }, ...colunas.map(() => ({ wch: 14 })), { wch: 22 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, folha, 'Matriz RACI');
  return wb;
}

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

/** Processo_2.2_Atendimento_de_Solicitacao_v1.0_RACI.xlsx */
export function nomeArquivoProcesso(processo: Processo, sufixo: string, extensao: string): string {
  const base = tituloProcesso(processo)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^A-Za-z0-9.]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `Processo_${base}_v${processo.versao}_${sufixo}.${extensao}`;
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
    },
  };
  const canvas = await html2canvas(
    viewport,
    opcoes as unknown as Parameters<typeof html2canvas>[1]
  );
  return canvas.toDataURL('image/png');
}

export function baixarDataUrl(dataUrl: string, nomeArquivo: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = nomeArquivo;
  link.click();
}
