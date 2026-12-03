import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import type { CargoProcesso, FluxoProcesso, NoFluxo, Processo } from '@/types/fluxosProcessos';
import {
  cargosDaMatriz,
  conteudoProcedimento,
  documentoProcedimento,
  nomeArquivoProcesso,
  planilhaMatrizRaci,
  tabelaMatrizRaci,
} from '../exportacao';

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

describe('cargosDaMatriz', () => {
  it('só os cargos usados no processo (raias, RACI e dono), na ordem do cadastro', () => {
    expect(cargosDaMatriz(FLUXO, CARGOS, 'c-gerente').map((c) => c.id)).toEqual([
      'c-analista',
      'c-cliente',
      'c-coord',
      'c-gerente',
    ]);
    expect(cargosDaMatriz(FLUXO, CARGOS, '').map((c) => c.id)).toEqual([
      'c-analista',
      'c-cliente',
      'c-coord',
    ]);
  });

  it('processo sem nenhum cargo usado mostra todos', () => {
    expect(cargosDaMatriz({ nodes: [], edges: [] }, CARGOS, '')).toEqual(CARGOS);
  });
});

describe('tabelaMatrizRaci', () => {
  it('uma linha por tarefa na ordem do fluxo, com o papel de cada cargo e a pendência', () => {
    const t = tabelaMatrizRaci(FLUXO, CARGOS.slice(0, 3));
    expect(t.cabecalho).toEqual(['#', 'Etapa', 'Analista', 'Cliente', 'Coordenador', 'Pendência']);
    expect(t.linhas).toEqual([
      ['1', 'Avaliar o chamado', 'R', 'I', 'A', ''],
      ['2', 'Pedir evidência', '', '', '', 'Sem Responsável'],
    ]);
  });
});

describe('planilhaMatrizRaci', () => {
  it('aba Matriz RACI com título, legenda e a tabela', () => {
    const wb = planilhaMatrizRaci(PROCESSO, FLUXO, CARGOS);
    expect(wb.SheetNames).toEqual(['Matriz RACI']);
    const linhas = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Matriz RACI'], { header: 1 });
    expect(linhas[0]).toEqual(['2.2 Atendimento de Solicitação — v1.0 (Publicado)']);
    expect(linhas).toContainEqual([
      '#',
      'Etapa',
      'Analista',
      'Cliente',
      'Coordenador',
      'Gerente',
      'Pendência',
    ]);
    // Gerente (dono) sem papel e sem pendência
    expect(linhas).toContainEqual(['1', 'Avaliar o chamado', 'R', 'I', 'A', '', '']);
    expect(linhas.flat()).toContain(
      'R = Responsável, A = Aprovador, C = Consultado, I = Informado'
    );
  });
});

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
    expect(nomeArquivoProcesso(PROCESSO, 'RACI', 'xlsx')).toBe(
      'Processo_2.2_Atendimento_de_Solicitacao_v1.0_RACI.xlsx'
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
