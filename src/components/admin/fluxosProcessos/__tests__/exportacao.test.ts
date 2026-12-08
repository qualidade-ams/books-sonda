import { describe, it, expect } from 'vitest';
import type { CargoProcesso, FluxoProcesso, NoFluxo, Processo } from '@/types/fluxosProcessos';
import {
  conteudoProcedimento,
  documentoDiagrama,
  documentoProcedimento,
  nomeArquivoProcesso,
  prepararSvgsParaCaptura,
} from '../exportacao';

/** PNG de 4 x 2 pixels (mais largo que alto) */
const PNG_4X2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGNQTX4NRwzIHACQoguZjCXr8AAAAABJRU5ErkJggg==';

const CARGOS: CargoProcesso[] = [
  { id: 'c-analista', nome: 'Analista' },
  { id: 'c-cliente', nome: 'Cliente' },
  { id: 'c-coord', nome: 'Coordenador' },
  { id: 'c-gerente', nome: 'Gerente' },
];

const doc = (parcial: Partial<NonNullable<NoFluxo['data']['doc']>> = {}) => ({
  descricao: '',
  raci: {},
  prazo: '',
  entradas: [],
  saidas: [],
  sistemas: [],
  anexos: [],
  ...parcial,
});

const no = (
  id: string,
  type: string,
  rotulo: string,
  extra: Record<string, unknown> = {}
): NoFluxo => ({ id, type, position: { x: 0, y: 0 }, data: { rotulo, ...extra } }) as NoFluxo;

const FLUXO: FluxoProcesso = {
  nodes: [
    no('r1', 'raia', 'Analista', { cargoId: 'c-analista' }),
    no('i', 'inicio', 'Início'),
    no('t1', 'tarefa', 'Avaliar o chamado', {
      doc: doc({
        descricao: 'Lê a descrição',
        prazo: '1 dia',
        raci: { 'c-analista': 'R', 'c-coord': 'A', 'c-cliente': 'I' },
        entradas: ['Chamado'],
        saidas: ['Parecer'],
        sistemas: ['Aranda'],
      }),
    }),
    no('g1', 'decisao', 'Tem evidência?', { doc: doc({ descricao: 'Confere anexos' }) }),
    no('t2', 'tarefa', 'Pedir evidência', { doc: doc() }),
  ],
  edges: [
    { id: 'e1', source: 'i', target: 't1' },
    { id: 'e2', source: 't1', target: 'g1' },
    { id: 'e3', source: 'g1', target: 't2' },
  ],
};

const PROCESSO: Processo = {
  id: 'p-1',
  codigo: '2.2',
  nome: 'Atendimento de Solicitação',
  grupoId: 'g',
  status: 'publicado',
  versao: '1.0',
  donoCargoId: 'c-gerente',
  objetivo: 'Atender a solicitação',
  escopo: 'Clientes AMS',
  gatilho: 'Chamado aberto',
  indicadores: ['SLA'],
  regras: ['Toda solicitação tem chamado'],
  atualizadoEm: '2026-12-01T10:00:00+00:00',
  atualizadoPor: null,
};

describe('conteudoProcedimento', () => {
  it('cabeçalho, campos e etapas numeradas como na aba Procedimento', () => {
    const c = conteudoProcedimento(PROCESSO, FLUXO, CARGOS);
    expect(c.titulo).toBe('2.2 Atendimento de Solicitação');
    expect(c.subtitulo).toBe('Versão 1.0 — Publicado');
    expect(c.campos).toEqual([
      ['Objetivo', 'Atender a solicitação'],
      ['Escopo', 'Clientes AMS'],
      ['Gatilho', 'Chamado aberto'],
      ['Dono do processo', 'Gerente'],
    ]);
    expect(c.regras).toEqual(['Toda solicitação tem chamado']);
    expect(c.indicadores).toEqual(['SLA']);
    expect(c.etapas).toEqual([
      {
        numero: '1',
        titulo: 'Avaliar o chamado',
        descricao: 'Lê a descrição',
        prazo: '1 dia',
        responsavel: 'Analista',
        aprovador: 'Coordenador',
        consultado: '—',
        informado: 'Cliente',
        entradas: 'Chamado',
        saidas: 'Parecer',
        sistemas: 'Aranda',
      },
      {
        numero: '',
        titulo: 'Decisão: Tem evidência?',
        descricao: 'Confere anexos',
        prazo: '',
        responsavel: '',
        aprovador: '',
        consultado: '',
        informado: '',
        entradas: '',
        saidas: '',
        sistemas: '',
      },
      {
        numero: '2',
        titulo: 'Pedir evidência',
        descricao: '',
        prazo: '',
        responsavel: '—',
        aprovador: '—',
        consultado: '—',
        informado: '—',
        entradas: '',
        saidas: '',
        sistemas: '',
      },
    ]);
  });

  it('decisão inclusiva com nome vira etapa "Decisão:", sem número', () => {
    const fluxo: FluxoProcesso = {
      nodes: [
        no('i', 'inicio', 'Início'),
        no('o1', 'inclusivo', 'Compensação?', {
          doc: doc({ descricao: 'Há prejuízo a compensar' }),
        }),
        no('t1', 'tarefa', 'Selecionar tabela', { doc: doc() }),
      ],
      edges: [
        { id: 'e1', source: 'i', target: 'o1' },
        { id: 'e2', source: 'o1', target: 't1' },
      ],
    };
    const c = conteudoProcedimento(PROCESSO, fluxo, CARGOS);
    expect(c.etapas.map((e) => [e.numero, e.titulo, e.descricao])).toEqual([
      ['', 'Decisão: Compensação?', 'Há prejuízo a compensar'],
      ['1', 'Selecionar tabela', ''],
    ]);
  });

  it('campo vazio vira "Não informado" e processo sem código não deixa espaço no título', () => {
    const c = conteudoProcedimento(
      { ...PROCESSO, codigo: '', objetivo: '', donoCargoId: '' },
      FLUXO,
      CARGOS
    );
    expect(c.titulo).toBe('Atendimento de Solicitação');
    expect(c.campos[0]).toEqual(['Objetivo', 'Não informado']);
    expect(c.campos[3]).toEqual(['Dono do processo', 'Não informado']);
  });
});

describe('documentoProcedimento', () => {
  it('gera o PDF com ao menos uma página', () => {
    const pdf = documentoProcedimento(PROCESSO, FLUXO, CARGOS);
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });
});

describe('nomeArquivoProcesso', () => {
  it('código, nome sem acentos, versão e sufixo', () => {
    expect(nomeArquivoProcesso(PROCESSO, 'Diagrama', 'pdf')).toBe(
      'Processo_2.2_Atendimento_de_Solicitacao_v1.0_Diagrama.pdf'
    );
    expect(
      nomeArquivoProcesso(
        { ...PROCESSO, codigo: '', nome: 'Renovação \\ Prorrogação' },
        'Fluxo',
        'png'
      )
    ).toBe('Processo_Renovacao_Prorrogacao_v1.0_Fluxo.png');
  });
});

describe('prepararSvgsParaCaptura', () => {
  // O html2canvas desenha cada <svg> sozinho: sem o CSS da página e sem as pontas de seta,
  // que o React Flow define em outro <svg>. Por isso as conexões sumiam do PNG.
  const montar = () => {
    document.body.innerHTML = `
      <div id="raiz">
        <svg class="react-flow__marker"><defs>
          <marker id="seta"><polyline points="0,0 5,5" style="stroke: rgb(107, 114, 128); fill: rgb(107, 114, 128)"></polyline></marker>
        </defs></svg>
        <svg class="conexao"><g>
          <path class="react-flow__edge-path" d="M0 0 L10 0" marker-end="url('#seta')"
            style="stroke: rgb(107, 114, 128); stroke-width: 1.5px; fill: none"></path>
        </g></svg>
        <svg class="sem-seta"><path d="M0 0 L1 1" style="stroke: red"></path></svg>
      </div>`;
    return document.getElementById('raiz') as HTMLElement;
  };

  it('copia a ponta de seta para o <svg> da conexão que a usa', () => {
    prepararSvgsParaCaptura(montar());
    expect(document.querySelector('svg.conexao marker#seta')).not.toBeNull();
    expect(document.querySelector('svg.sem-seta marker')).toBeNull();
  });

  it('grava cor, espessura e preenchimento da linha no próprio elemento', () => {
    prepararSvgsParaCaptura(montar());
    const linha = document.querySelector('svg.conexao path') as SVGPathElement;
    expect(linha.getAttribute('stroke')).toBe('rgb(107, 114, 128)');
    expect(linha.getAttribute('stroke-width')).toBe('1.5px');
    expect(linha.getAttribute('fill')).toBe('none');
    const ponta = document.querySelector('svg.conexao marker polyline') as SVGElement;
    expect(ponta.getAttribute('fill')).toBe('rgb(107, 114, 128)');
  });
});

describe('documentoDiagrama', () => {
  it('uma página com a imagem do diagrama, deitada quando o diagrama é mais largo', () => {
    const pdf = documentoDiagrama(PROCESSO, PNG_4X2);
    expect(pdf.getNumberOfPages()).toBe(1);
    expect(pdf.internal.pageSize.getWidth()).toBeGreaterThan(pdf.internal.pageSize.getHeight());
    expect(pdf.output()).toContain('/Subtype /Image');
  });
});

describe('prepararSvgsParaCaptura — enquadramento', () => {
  it('cada <svg> de conexão passa a cobrir a área do diagrama, nas coordenadas do fluxo', () => {
    document.body.innerHTML = `
      <div id="raiz"><div class="react-flow__edges">
        <svg class="react-flow__marker"><defs></defs></svg>
        <svg class="conexao"><path d="M-5 -15 L80 20"></path></svg>
      </div></div>`;
    prepararSvgsParaCaptura(document.getElementById('raiz') as HTMLElement, {
      x: -10,
      y: -20,
      width: 100,
      height: 50,
    });
    const svg = document.querySelector('svg.conexao') as SVGSVGElement;
    expect(svg.getAttribute('viewBox')).toBe('-10 -20 100 50');
    expect(svg.getAttribute('width')).toBe('100');
    expect(svg.getAttribute('height')).toBe('50');
    expect(svg.style.left).toBe('-10px');
    expect(svg.style.top).toBe('-20px');
    expect(document.querySelector('svg.react-flow__marker')?.getAttribute('viewBox')).toBeNull();
  });
});

describe('prepararSvgsParaCaptura — nome da raia', () => {
  it('troca o texto vertical (que o html2canvas não desenha) por texto horizontal girado', () => {
    document.body.innerHTML = `
      <div id="raiz"><span data-rotulo-vertical style="writing-mode: vertical-rl">Analista</span></div>`;
    prepararSvgsParaCaptura(document.getElementById('raiz') as HTMLElement);
    const rotulo = document.querySelector('[data-rotulo-vertical]') as HTMLElement;
    expect(rotulo.style.writingMode).toBe('horizontal-tb');
    expect(rotulo.style.transform).toBe('rotate(-90deg)');
  });
});
