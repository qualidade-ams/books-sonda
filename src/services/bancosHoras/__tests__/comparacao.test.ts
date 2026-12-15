import { describe, expect, it } from 'vitest';
import {
  compararEmpresa,
  compararMes,
  composicaoDoSaldo,
  diferencasDosItens,
  duracoesAlteradas,
  justificativaVale,
  listadosSemContar,
  medidasDoLegado,
  medidasDoNovo,
  minutosDoIntervalo,
  MOTIVOS_DIFERENCA,
  type DadosItem,
  type EntradaMesComparacao,
  type ItemLado,
  type MedidasMes,
} from '../comparacao';
import type { ResultadoBancoMes, ResultadoUnidade } from '../motorBancosHoras';
import textos from '@/i18n/locales/fase3/pt-BR/comparacaoBancosHoras';

describe('MOTIVOS_DIFERENCA', () => {
  it('cada motivo tem texto na tela', () => {
    expect(Object.keys(textos.motivos).sort()).toEqual([...MOTIVOS_DIFERENCA].sort());
  });
});

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

const SET = { mes: 9, ano: 2026 };

const unidade = (v: Partial<ResultadoUnidade> = {}): ResultadoUnidade => ({
  baseline: 0,
  repasseAnterior: 0,
  saldoAUtilizar: 0,
  consumo: 0,
  requerimentos: 0,
  reajustes: 0,
  consumoTotal: 0,
  saldo: 0,
  consumidoDeOutros: 0,
  cedidoAOutros: 0,
  saldoFinal: 0,
  repasse: 0,
  excedente: 0,
  valorExcedente: 0,
  taxa: null,
  ...v,
});

const banco = (
  bancoId: string,
  v: {
    horas?: Partial<ResultadoUnidade> | null;
    tickets?: Partial<ResultadoUnidade> | null;
    valor?: number;
  } = {}
): ResultadoBancoMes => ({
  bancoId,
  nome: bancoId,
  mes: SET,
  fechado: false,
  fimPeriodo: false,
  transicaoPeriodo: false,
  percentualRepasse: 0,
  horas: v.horas === null ? null : unidade(v.horas ?? {}),
  tickets: v.tickets ? unidade(v.tickets) : null,
  valorAFaturar: v.valor ?? 0,
  observacoes: [],
  alertas: [],
});

const medidas = (
  horas: Partial<MedidasMes['horas']> = {},
  tickets: Partial<MedidasMes['tickets']> = {},
  valorAFaturar = 0
): MedidasMes => {
  const zero = { consumo: 0, requerimentos: 0, reajustes: 0, saldo: 0, repasse: 0, excedente: 0 };
  return { horas: { ...zero, ...horas }, tickets: { ...zero, ...tickets }, valorAFaturar };
};

// ---------------------------------------------------------------------------
// Legado
// ---------------------------------------------------------------------------

describe('minutosDoIntervalo', () => {
  it.each([
    ['96:40:00', 5800],
    ['-16:40:00', -1000],
    ['00:00:00', 0],
    ['12:30', 750],
    ['1 day 02:00:00', 1560],
    ['3 days', 4320],
    ['-1 days +02:00:00', -1320],
    ['10:00:30', 600],
  ])('%s = %i min', (texto, minutos) => {
    expect(minutosDoIntervalo(texto)).toBe(minutos);
  });

  it('vazio ou nulo é zero', () => {
    expect(minutosDoIntervalo(null)).toBe(0);
    expect(minutosDoIntervalo(undefined)).toBe(0);
    expect(minutosDoIntervalo('')).toBe(0);
  });

  it('texto que não é intervalo é recusado', () => {
    expect(() => minutosDoIntervalo('abc')).toThrow(/intervalo/i);
  });
});

describe('medidasDoLegado', () => {
  it('lê o snapshot_calculo do fechamento do legado em minutos e tickets', () => {
    const snapshot = {
      consumo_horas: '96:40:00',
      consumo_tickets: '3.00',
      requerimentos_horas: '04:00:00',
      requerimentos_tickets: 1,
      reajustes_horas: '-02:00:00',
      reajustes_tickets: '0.00',
      saldo_horas: '-16:40:00',
      saldo_tickets: '2.00',
      repasse_horas: '-16:40:00',
      repasse_tickets: '1.00',
      excedentes_horas: '00:00:00',
      excedentes_tickets: '0.00',
      valor_a_faturar: '1234.50',
    };
    expect(medidasDoLegado(snapshot)).toEqual({
      horas: {
        consumo: 5800,
        requerimentos: 240,
        reajustes: -120,
        saldo: -1000,
        repasse: -1000,
        excedente: 0,
      },
      tickets: { consumo: 3, requerimentos: 1, reajustes: 0, saldo: 2, repasse: 1, excedente: 0 },
      valorAFaturar: 1234.5,
    });
  });

  it('snapshot vazio (fechamento sem cálculo) vale zero', () => {
    expect(medidasDoLegado({})).toEqual(medidas());
  });

  it('lê a baseline e o repasse recebido do mês anterior, que montam o saldo', () => {
    const m = medidasDoLegado({
      baseline_horas: '164:00:00',
      repasses_mes_anterior_horas: '38:45:00',
      baseline_tickets: '10.00',
      repasses_mes_anterior_tickets: '2.00',
    });
    expect(m.horas).toMatchObject({ baseline: 9840, repasseAnterior: 2325 });
    expect(m.tickets).toMatchObject({ baseline: 10, repasseAnterior: 2 });
  });

  it('snapshot sem baseline (fechamento antigo): baseline e repasse recebido ficam de fora', () => {
    const m = medidasDoLegado({ consumo_horas: '10:00:00' });
    expect(m.horas.baseline).toBeUndefined();
    expect(m.horas.repasseAnterior).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Novo
// ---------------------------------------------------------------------------

describe('medidasDoNovo', () => {
  it('um banco: medidas do banco, saldo antes do consumo entre bancos', () => {
    const r = medidasDoNovo([
      banco('padrao', {
        horas: {
          consumo: 600,
          requerimentos: 60,
          reajustes: 30,
          saldo: -90,
          saldoFinal: -90,
          repasse: -90,
          excedente: 0,
        },
        valor: 10,
      }),
    ]);
    expect(r.unidades).toEqual(['horas']);
    expect(r.bancos).toBe(1);
    const comEntrada = (m: MedidasMes): MedidasMes => ({
      horas: { ...m.horas, baseline: 0, repasseAnterior: 0 },
      tickets: { ...m.tickets, baseline: 0, repasseAnterior: 0 },
      valorAFaturar: m.valorAFaturar,
    });
    expect(r.total).toEqual(
      comEntrada(
        medidas(
          { consumo: 600, requerimentos: 60, reajustes: 30, saldo: -90, repasse: -90 },
          {},
          10
        )
      )
    );
    expect(r.porBanco).toEqual([{ bancoId: 'padrao', nome: 'padrao', minutos: 600, tickets: 0 }]);
  });

  it('vários bancos: soma o consumo de cada unidade e junta as unidades usadas', () => {
    const r = medidasDoNovo([
      banco('padrao', { horas: { consumo: 600 } }),
      banco('tickets', { horas: null, tickets: { consumo: 4 } }),
    ]);
    expect(r.unidades).toEqual(['horas', 'tickets']);
    expect(r.bancos).toBe(2);
    expect(r.total.horas.consumo).toBe(600);
    expect(r.total.tickets.consumo).toBe(4);
  });

  it('sem banco no mês: compara as duas unidades', () => {
    expect(medidasDoNovo([]).unidades).toEqual(['horas', 'tickets']);
  });

  it('soma a baseline e o repasse recebido dos bancos', () => {
    const r = medidasDoNovo([
      banco('padrao', { horas: { baseline: 9840, repasseAnterior: 1605 } }),
      banco('comex', { horas: { baseline: 600, repasseAnterior: 60 } }),
    ]);
    expect(r.total.horas).toMatchObject({ baseline: 10440, repasseAnterior: 1665 });
  });
});

// ---------------------------------------------------------------------------
// Itens
// ---------------------------------------------------------------------------

const dados = (chave: string, v: Partial<DadosItem> = {}): DadosItem => ({
  chave,
  fonte: 'apontamento',
  chamado: `CH-${chave}`,
  data: '2026-09-15T13:00:00Z',
  grupo: 'AMS APL - COMEX - N1',
  organizacao: 'EMPRESA GAMA',
  codigoResolucao: 'RESOLVIDO',
  sincronizadoEm: '2026-09-15T14:00:00Z',
  lancadoEm: '2026-09-15T14:00:00Z',
  codigoTrocadoEm: null,
  minutosTexto: 60,
  ...v,
});

const ap = (chave: string, minutos: number): ItemLado => ({
  chave,
  fonte: 'apontamento',
  minutos,
  tickets: 0,
});

const contexto = {
  mes: SET,
  fechadoEm: '2026-10-05T12:00:00Z',
  nomeLegado: 'EMPRESA GAMA',
  organizacoesNovas: ['EMPRESA GAMA'],
  codigoConta: (codigo: string | null) => codigo !== 'CANCELADO',
  semBanco: new Set<string>(),
};

describe('diferencasDosItens', () => {
  it('item igual dos dois lados não aparece', () => {
    expect(
      diferencasDosItens([ap('a', 60)], [ap('a', 60)], new Map([['a', dados('a')]]), contexto)
    ).toEqual([]);
  });

  it('acima de 24 h: o legado perde os dias inteiros (explicado)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 90)],
      [ap('a', 1530)],
      new Map([['a', dados('a', { minutosTexto: 90 })]]),
      contexto
    );
    expect(d).toMatchObject({
      chave: 'a',
      chamado: 'CH-a',
      minutosLegado: 90,
      minutosNovo: 1530,
      motivo: 'acima_24h',
      explicado: true,
    });
  });

  it('fuso: só no novo, em setembro no horário de Brasília e em outubro em UTC (explicado)', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([['a', dados('a', { data: '2026-10-01T01:40:00Z' })]]),
      contexto
    );
    expect(d).toMatchObject({
      minutosLegado: null,
      minutosNovo: 60,
      motivo: 'fuso',
      explicado: true,
    });
  });

  it('fuso: só no legado, em setembro em UTC e em agosto no horário de Brasília (explicado)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [],
      new Map([['a', dados('a', { data: '2026-09-01T01:00:00Z' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'fuso', explicado: true });
  });

  it('só no novo, sincronizado depois do fechamento do legado (explicado)', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([['a', dados('a', { sincronizadoEm: '2026-10-10T09:00:00Z' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'depois_do_fechamento', explicado: true });
  });

  it('só no novo, com o código de resolução trocado depois do fechamento (explicado)', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([['a', dados('a', { codigoTrocadoEm: '2026-10-20T15:00:00Z' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'codigo_trocado', explicado: true });
  });

  it('código trocado antes do fechamento não explica', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([['a', dados('a', { codigoTrocadoEm: '2026-09-20T15:00:00Z' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'sem_motivo', explicado: false });
  });

  it('só no legado, com código que não conta e foi trocado depois do fechamento (explicado)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [],
      new Map([
        [
          'a',
          dados('a', { codigoResolucao: 'CANCELADO', codigoTrocadoEm: '2026-10-20T15:00:00Z' }),
        ],
      ]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'codigo_trocado', explicado: true });
  });

  it('só no novo, com código que o legado passou a contar depois do fechamento (explicado)', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 240)],
      new Map([
        [
          'a',
          dados('a', {
            codigoResolucao: 'Alocação',
            data: '2026-05-04T12:00:00Z',
            lancadoEm: '2026-05-28T17:13:30Z',
            sincronizadoEm: '2026-06-02T10:00:00Z',
          }),
        ],
      ]),
      { ...contexto, mes: { mes: 5, ano: 2026 }, fechadoEm: '2026-06-30T14:58:05Z' }
    );
    expect(d).toMatchObject({ motivo: 'regra_do_legado', explicado: true });
  });

  it('o legado já contava o código quando fechou: não explica', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 240)],
      new Map([['a', dados('a', { codigoResolucao: 'Alocação' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'sem_motivo' });
  });

  it('só no legado, com código que o legado deixou de contar depois do fechamento (explicado)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [],
      new Map([['a', dados('a', { codigoResolucao: 'Alocação - T&M (Banco=S |SLA=N)' })]]),
      {
        ...contexto,
        fechadoEm: '2026-07-01T12:00:00Z',
        codigoConta: (codigo: string | null) => codigo !== 'Alocação - T&M (Banco=S |SLA=N)',
      }
    );
    expect(d).toMatchObject({ motivo: 'regra_do_legado', explicado: true });
  });

  it('só no novo, lançado no Aranda em mês posterior ao da atividade (explicado)', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([
        ['a', dados('a', { data: '2026-09-29T13:00:00Z', lancadoEm: '2026-10-02T13:00:00Z' })],
      ]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'lancado_depois_do_mes', explicado: true });
  });

  it('lançado no mesmo mês da atividade não explica', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([
        ['a', dados('a', { data: '2026-09-02T13:00:00Z', lancadoEm: '2026-09-29T13:00:00Z' })],
      ]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'sem_motivo' });
  });

  it('só no legado e sumiu do Aranda depois do fechamento (explicado)', () => {
    const [d] = diferencasDosItens([ap('legado:999', 60)], [], new Map(), contexto);
    expect(d).toMatchObject({
      chave: 'legado:999',
      chamado: null,
      motivo: 'removido_do_aranda',
      explicado: true,
    });
  });

  it('só no novo, de organização vinculada só no cadastro novo (explicado)', () => {
    const [d] = diferencasDosItens(
      [],
      [ap('a', 60)],
      new Map([['a', dados('a', { organizacao: 'GAMA FILIAL' })]]),
      { ...contexto, organizacoesNovas: ['EMPRESA GAMA', 'GAMA FILIAL'] }
    );
    expect(d).toMatchObject({ motivo: 'organizacao_so_no_novo', explicado: true });
  });

  it('só no legado, casado por curinga no nome do legado (explicado)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [],
      new Map([['a', dados('a', { organizacao: 'EMPRESAXGAMA' })]]),
      { ...contexto, nomeLegado: 'EMPRESA_GAMA' }
    );
    expect(d).toMatchObject({ motivo: 'organizacao_curinga', explicado: true });
  });

  it('só no legado, de organização que falta no cadastro novo (sem explicação)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [],
      new Map([['a', dados('a', { organizacao: 'OUTRA ORG' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'organizacao_fora_do_cadastro', explicado: false });
  });

  it('só no legado, com código de resolução que não conta (sem explicação)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [],
      new Map([['a', dados('a', { codigoResolucao: 'CANCELADO' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'codigo_sem_regra', explicado: false });
  });

  it('só no legado, sem banco que o receba no modelo novo (sem explicação)', () => {
    const [d] = diferencasDosItens([ap('a', 60)], [], new Map([['a', dados('a')]]), {
      ...contexto,
      semBanco: new Set(['a']),
    });
    expect(d).toMatchObject({ motivo: 'fora_do_escopo', explicado: false });
  });

  it('diferença de duração sem motivo (sem explicação)', () => {
    const [d] = diferencasDosItens(
      [ap('a', 60)],
      [ap('a', 90)],
      new Map([['a', dados('a')]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'sem_motivo', explicado: false });
  });

  it('ticket só no novo: compara a quantidade de tickets', () => {
    const [d] = diferencasDosItens(
      [],
      [{ chave: 't', fonte: 'ticket', minutos: 0, tickets: 1 }],
      new Map([['t', dados('t', { fonte: 'ticket', sincronizadoEm: '2026-10-10T09:00:00Z' })]]),
      contexto
    );
    expect(d).toMatchObject({
      fonte: 'ticket',
      ticketsLegado: null,
      ticketsNovo: 1,
      motivo: 'depois_do_fechamento',
    });
  });

  it('ordena por data, os sem dados no fim', () => {
    const r = diferencasDosItens(
      [ap('legado:1', 10), ap('b', 10)],
      [ap('a', 10)],
      new Map([
        ['a', dados('a', { data: '2026-09-20T12:00:00Z', sincronizadoEm: '2026-10-10T00:00:00Z' })],
        ['b', dados('b', { data: '2026-09-02T12:00:00Z', organizacao: 'OUTRA' })],
      ]),
      contexto
    );
    expect(r.map((d) => d.chave)).toEqual(['b', 'a', 'legado:1']);
  });

  it('leva o número da tarefa do Aranda para a tela', () => {
    const [d] = diferencasDosItens(
      [ap('a', 30)],
      [ap('a', 1470)],
      new Map([['a', dados('a', { minutosTexto: 30, tarefa: 'TK-8562175' })]]),
      contexto
    );
    expect(d).toMatchObject({ motivo: 'acima_24h', tarefa: 'TK-8562175' });
  });

  it('só no novo, retroativo descartado ou aprovado na quarentena do legado (explicado)', () => {
    const r = diferencasDosItens(
      [],
      [ap('a', 30), ap('b', 60)],
      new Map([
        ['a', dados('a')],
        ['b', dados('b')],
      ]),
      {
        ...contexto,
        retroativosDoLegado: new Map([
          ['a', 'descartado'],
          ['b', 'aprovado'],
        ]),
      }
    );
    expect(r.map((d) => [d.chave, d.motivo, d.explicado])).toEqual([
      ['a', 'retroativo_descartado', true],
      ['b', 'retroativo_aprovado', true],
    ]);
  });
});

describe('listadosSemContar', () => {
  // Até 03/08/2026 a lista do fechamento usava ILIKE '%MOTIVA%'; o consumo, o nome exato
  const GARRETT = 'GARRETT MOTION INDUSTRIA AUTOMOTIVABRASIL LTDA';
  const itemDe = (chave: string, organizacao: string | null, minutos: number) => ({
    chave,
    fonte: 'apontamento' as const,
    organizacao,
    minutos,
  });
  const itens = [
    itemDe('m1', 'MOTIVA', 240),
    itemDe('m2', 'motiva', 40),
    itemDe('g1', GARRETT, 60),
    itemDe('g2', GARRETT, 125),
  ];

  it('organização que só contém o nome, e o consumo bate sem ela: o legado não somou', () => {
    expect([...listadosSemContar(itens, 'MOTIVA', 280)].sort()).toEqual(['g1', 'g2']);
  });

  it('consumo bate com a lista inteira: o legado somou, os itens ficam na comparação', () => {
    expect(listadosSemContar(itens, 'MOTIVA', 465).size).toBe(0);
  });

  it('consumo não bate com nenhuma das somas: não tira nada', () => {
    expect(listadosSemContar(itens, 'MOTIVA', 300).size).toBe(0);
  });

  it('organização sem o nome da empresa (mudou no Aranda) não é desse caso', () => {
    const r = listadosSemContar(
      [itemDe('m1', 'MOTIVA', 240), itemDe('x', 'OUTRA', 30)],
      'MOTIVA',
      240
    );
    expect(r.size).toBe(0);
  });

  it('ticket e item sem organização ficam de fora da regra', () => {
    const r = listadosSemContar(
      [
        itemDe('m1', 'MOTIVA', 240),
        { chave: 't1', fonte: 'ticket', organizacao: GARRETT, minutos: 0 },
        itemDe('legado:EXT', null, 0),
      ],
      'MOTIVA',
      240
    );
    expect(r.size).toBe(0);
  });
});

describe('duracoesAlteradas', () => {
  // O legado contou 03:00 no mês (snapshot); hoje os mesmos itens somam 05:00 no Aranda
  const ctx = { ...contexto, fechadoEm: '2026-10-05T12:00:00Z' };
  const lados = [ap('a', 60), ap('b', 120), ap('c', 120)];
  const comDados = (alterados: string[]) =>
    new Map(
      ['a', 'b', 'c'].map((k) => [
        k,
        dados(k, {
          tarefa: `TK-${k}`,
          modificadoEm: alterados.includes(k) ? '2026-10-13T19:06:00Z' : '2026-09-15T14:00:00Z',
        }),
      ])
    );

  it('o legado contou menos do que os mesmos itens somam hoje: as tarefas alteradas depois do fechamento explicam', () => {
    const r = duracoesAlteradas(lados, lados, comDados(['b', 'c']), ctx, 180);
    expect(r.minutos).toBe(120);
    expect(r.itens).toEqual([
      expect.objectContaining({
        chave: 'b',
        tarefa: 'TK-b',
        minutosLegado: null,
        minutosNovo: 120,
        motivo: 'duracao_alterada',
        explicado: true,
        alteradoEm: '2026-10-13T19:06:00Z',
      }),
      expect.objectContaining({ chave: 'c', motivo: 'duracao_alterada' }),
    ]);
  });

  it('a soma de hoje é a mesma que o legado contou: nada a explicar', () => {
    expect(duracoesAlteradas(lados, lados, comDados(['b']), ctx, 300)).toEqual({
      itens: [],
      minutos: 0,
    });
  });

  it('nenhum item alterado depois do fechamento: a diferença fica sem explicação', () => {
    expect(duracoesAlteradas(lados, lados, comDados([]), ctx, 180)).toEqual({
      itens: [],
      minutos: 0,
    });
  });

  it('item que já aparece como diferença (só de um lado) não é candidato', () => {
    const r = duracoesAlteradas(lados, [ap('a', 60), ap('b', 120)], comDados(['c']), ctx, 180);
    expect(r).toEqual({ itens: [], minutos: 0 });
  });
});

// ---------------------------------------------------------------------------
// Mês
// ---------------------------------------------------------------------------

const itemExplicado = (minutosNovo: number) => ({
  chave: 'x',
  fonte: 'apontamento' as const,
  chamado: 'CH-x',
  data: '2026-09-30T23:00:00Z',
  grupo: 'G',
  minutosLegado: null,
  minutosNovo,
  ticketsLegado: null,
  ticketsNovo: null,
  motivo: 'fuso' as const,
  explicado: true,
});

describe('compararMes', () => {
  const base = { unidades: ['horas' as const], umBanco: true, herdada: null };

  it('tudo igual: Igual, sem diferença', () => {
    const m = medidas({ consumo: 600, saldo: 120, repasse: 60 });
    const r = compararMes({ ...base, legado: m, novo: m, itens: [] });
    expect(r.situacao).toBe('igual');
    expect(r.diferencas).toEqual([]);
    expect(r.origem).toBeNull();
  });

  it('consumo diferente e todos os itens explicam a diferença: Explicada, e o mês vira origem', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ consumo: 600, saldo: 120 }),
      novo: medidas({ consumo: 660, saldo: 60 }),
      itens: [itemExplicado(60)],
    });
    expect(r.situacao).toBe('explicada');
    expect(r.origem).toBe('explicada');
    expect(r.diferencas).toEqual([
      { unidade: 'horas', medida: 'consumo', legado: 600, novo: 660 },
      { unidade: 'horas', medida: 'saldo', legado: 120, novo: 60 },
    ]);
  });

  it('itens explicados que não fecham a diferença inteira: Divergente', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ consumo: 600 }),
      novo: medidas({ consumo: 700 }),
      itens: [itemExplicado(60)],
    });
    expect(r.situacao).toBe('divergente');
  });

  it('item sem explicação: Divergente', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ consumo: 600 }),
      novo: medidas({ consumo: 660 }),
      itens: [{ ...itemExplicado(60), motivo: 'sem_motivo', explicado: false }],
    });
    expect(r.situacao).toBe('divergente');
  });

  it('requerimento ou reajuste diferente: Divergente', () => {
    expect(
      compararMes({
        ...base,
        legado: medidas({ requerimentos: 60 }),
        novo: medidas({ requerimentos: 0 }),
        itens: [],
      }).situacao
    ).toBe('divergente');
    expect(
      compararMes({
        ...base,
        legado: medidas({ reajustes: 60 }),
        novo: medidas({ reajustes: 0 }),
        itens: [],
      }).situacao
    ).toBe('divergente');
  });

  it('reajuste a mais no novo, lançado depois do fechamento do legado: Explicada', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ reajustes: 0, saldo: 120 }),
      novo: medidas({ reajustes: 540, saldo: 660 }),
      reajustesDepois: { horas: 540, tickets: 0 },
      itens: [],
    });
    expect(r.situacao).toBe('explicada');
    expect(r.origem).toBe('explicada');
  });

  it('reajustes lançados depois do fechamento que não fecham a diferença: Divergente', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ reajustes: 0 }),
      novo: medidas({ reajustes: 540 }),
      reajustesDepois: { horas: 60, tickets: 0 },
      itens: [],
    });
    expect(r.situacao).toBe('divergente');
  });

  it('só saldo diferente, herdado de um mês explicado: Explicada, sem virar origem', () => {
    const r = compararMes({
      ...base,
      herdada: 'explicada',
      legado: medidas({ consumo: 600, saldo: 120, repasse: 60 }),
      novo: medidas({ consumo: 600, saldo: 60, repasse: 30 }),
      itens: [],
    });
    expect(r.situacao).toBe('explicada');
    expect(r.origem).toBe('explicada');
  });

  it('só saldo diferente, sem mês anterior com diferença: Divergente (parâmetro do banco)', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ saldo: 120 }),
      novo: medidas({ saldo: 60 }),
      itens: [],
    });
    expect(r.situacao).toBe('divergente');
    expect(r.origem).toBe('divergente');
  });

  it('vários bancos: saldo, repasse e excedente não entram', () => {
    const r = compararMes({
      ...base,
      umBanco: false,
      legado: medidas({ consumo: 600, saldo: 120, repasse: 60, excedente: 5 }),
      novo: medidas({ consumo: 600, saldo: 0, repasse: 0, excedente: 0 }),
      itens: [],
    });
    expect(r.situacao).toBe('igual');
  });

  it('valor a faturar diferente não muda a situação', () => {
    const r = compararMes({
      ...base,
      legado: medidas({}, {}, 100),
      novo: medidas({}, {}, 101.5),
      itens: [],
    });
    expect(r.situacao).toBe('igual');
  });

  it('unidade fora do contrato não é comparada', () => {
    const r = compararMes({
      ...base,
      legado: medidas({ consumo: 600 }, { consumo: 3 }),
      novo: medidas({ consumo: 600 }, { consumo: 0 }),
      itens: [],
    });
    expect(r.situacao).toBe('igual');
  });

  it('consumo a mais em tarefas alteradas no Aranda depois do fechamento: Explicada', () => {
    const alterada = { ...itemExplicado(60), motivo: 'duracao_alterada' as const };
    const entrada = {
      ...base,
      legado: medidas({ consumo: 4195 }),
      novo: medidas({ consumo: 4315 }),
      itens: [alterada, { ...alterada, chave: 'y' }],
    };
    expect(compararMes({ ...entrada, consumoAlterado: { horas: 120, tickets: 0 } }).situacao).toBe(
      'explicada'
    );
    // Sem a soma da diferença, os candidatos sozinhos não explicam nada
    expect(compararMes(entrada).situacao).toBe('divergente');
  });

  it('tickets: a diferença é explicada pelos tickets dos itens', () => {
    const r = compararMes({
      ...base,
      unidades: ['tickets'],
      legado: medidas({}, { consumo: 3 }),
      novo: medidas({}, { consumo: 4 }),
      itens: [{ ...itemExplicado(0), fonte: 'ticket', minutosNovo: null, ticketsNovo: 1 }],
    });
    expect(r.situacao).toBe('explicada');
  });
});

// ---------------------------------------------------------------------------
// Empresa
// ---------------------------------------------------------------------------

const mes = (
  m: number,
  legado: MedidasMes,
  novo: MedidasMes,
  v: Partial<EntradaMesComparacao> = {}
): EntradaMesComparacao => ({
  mes: { mes: m, ano: 2026 },
  legado,
  novo,
  unidades: ['horas'],
  bancos: 1,
  itens: [],
  ...v,
});

describe('justificativaVale', () => {
  const legado = medidas({ consumo: 600, saldo: 0 }, { consumo: 3 });
  const novo = medidas({ consumo: 780, saldo: -180 }, { consumo: 3 }, 500);

  it('vale enquanto os números do mês são os mesmos de quando foi escrita', () => {
    expect(justificativaVale({ legado, novo }, legado, novo, ['horas'])).toBe(true);
  });

  it('não vale quando algum número muda nas unidades do mês', () => {
    const outroNovo = medidas({ consumo: 840, saldo: -240 }, { consumo: 3 }, 500);
    expect(justificativaVale({ legado, novo }, legado, outroNovo, ['horas'])).toBe(false);
    const outroLegado = medidas({ consumo: 600, saldo: 0, repasse: 10 }, { consumo: 3 });
    expect(justificativaVale({ legado, novo }, outroLegado, novo, ['horas'])).toBe(false);
  });

  it('ignora o que não entra na comparação: unidade que o mês não conta e valor a faturar', () => {
    const outroNovo = medidas({ consumo: 780, saldo: -180 }, { consumo: 9 }, 999);
    expect(justificativaVale({ legado, novo }, legado, outroNovo, ['horas'])).toBe(true);
    expect(justificativaVale({ legado, novo }, legado, outroNovo, ['horas', 'tickets'])).toBe(
      false
    );
  });
});

describe('compararEmpresa', () => {
  it('1 banco e tudo igual: Idêntico, com as somas de consumo', () => {
    const m = medidas({ consumo: 600 }, { consumo: 2 });
    const r = compararEmpresa([mes(7, m, m), mes(8, m, m)]);
    expect(r.situacao).toBe('identico');
    expect(r.mesesComparados).toBe(2);
    expect(r.consumo).toEqual({
      legadoMinutos: 1200,
      novoMinutos: 1200,
      legadoTickets: 4,
      novoTickets: 4,
    });
  });

  it('vários bancos e tudo igual: Soma confere', () => {
    const m = medidas({ consumo: 600 });
    expect(compararEmpresa([mes(8, m, m, { bancos: 2 })]).situacao).toBe('soma_confere');
  });

  it('um mês explicado e o saldo dos seguintes herdando: Explicada, com a origem gravada', () => {
    const r = compararEmpresa([
      mes(7, medidas({ consumo: 600, saldo: 0 }), medidas({ consumo: 660, saldo: -60 }), {
        itens: [itemExplicado(60)],
      }),
      mes(8, medidas({ consumo: 600, saldo: 0 }), medidas({ consumo: 600, saldo: -60 })),
      mes(9, medidas({ consumo: 600, saldo: 0 }), medidas({ consumo: 600, saldo: 0 })),
      mes(10, medidas({ saldo: 0 }), medidas({ saldo: -10 })),
    ]);
    expect(r.meses.map((x) => x.situacao)).toEqual([
      'explicada',
      'explicada',
      'igual',
      'divergente',
    ]);
    expect(r.meses[1].origemSaldo).toEqual({ mes: 7, ano: 2026 });
    expect(r.meses[2].origemSaldo).toBeNull();
    // Em setembro o saldo voltou a bater: a cadeia recomeça, e outubro não herda julho
    expect(r.meses[3].origemSaldo).toEqual({ mes: 10, ano: 2026 });
    expect(r.situacao).toBe('divergente');
  });

  it('meses fora de ordem são comparados em ordem', () => {
    const r = compararEmpresa([
      mes(8, medidas({ saldo: 0 }), medidas({ saldo: -60 })),
      mes(7, medidas({ consumo: 600 }), medidas({ consumo: 660, saldo: -60 }), {
        itens: [itemExplicado(60)],
      }),
    ]);
    expect(r.meses.map((x) => x.mes.mes)).toEqual([7, 8]);
    expect(r.situacao).toBe('explicada');
  });

  it('mês divergente com justificativa da área: Explicada, e o saldo dos seguintes herda', () => {
    const r = compararEmpresa([
      mes(7, medidas({ consumo: 600, saldo: 0 }), medidas({ consumo: 780, saldo: -180 }), {
        itens: [{ ...itemExplicado(180), motivo: 'sem_motivo', explicado: false }],
        justificada: true,
      }),
      mes(8, medidas({ consumo: 600, saldo: 0 }), medidas({ consumo: 600, saldo: -180 })),
    ]);
    expect(r.meses.map((x) => x.situacao)).toEqual(['explicada', 'explicada']);
    expect(r.meses[1].origemSaldo).toEqual({ mes: 7, ano: 2026 });
    expect(r.situacao).toBe('explicada');
  });

  it('justificativa em mês sem diferença não muda nada', () => {
    const m = medidas({ consumo: 600 });
    const r = compararEmpresa([mes(7, m, m, { justificada: true })]);
    expect(r.meses[0].situacao).toBe('igual');
    expect(r.situacao).toBe('identico');
  });

  it('sem meses: nada a comparar', () => {
    const r = compararEmpresa([]);
    expect(r.mesesComparados).toBe(0);
    expect(r.situacao).toBe('identico');
  });
});

// ---------------------------------------------------------------------------
// Composição do saldo (caso real, trimestre abr–jun/2026, repasse de 50% dentro do período)
// ---------------------------------------------------------------------------

const BASE = 9840; // 164:00
const lado = (h: Partial<MedidasMes['horas']>): MedidasMes => medidas({ baseline: BASE, ...h });

const MAR = {
  legado: lado({ repasseAnterior: 6153, consumo: 4225, reajustes: -240, saldo: 11528 }),
  novo: lado({ repasseAnterior: 6048, consumo: 4225, reajustes: -240, saldo: 11423 }),
};
const ABR = {
  legado: lado({
    repasseAnterior: 0,
    consumo: 4980,
    requerimentos: 240,
    reajustes: 30,
    saldo: 4650,
    repasse: 2325,
  }),
  novo: lado({
    repasseAnterior: 0,
    consumo: 6420,
    requerimentos: 240,
    reajustes: 30,
    saldo: 3210,
    repasse: 1605,
  }),
};
const MAI = {
  legado: lado({ repasseAnterior: 2325, consumo: 4195, saldo: 7970, repasse: 3985 }),
  novo: lado({ repasseAnterior: 1605, consumo: 4315, saldo: 7130, repasse: 3565 }),
};
// O legado fechou junho antes de abril e maio: junho não recebeu o repasse de maio
const JUN = {
  legado: lado({ repasseAnterior: 0, consumo: 7880, saldo: 1960 }),
  novo: lado({ repasseAnterior: 3565, consumo: 7880, saldo: 5525 }),
};
const JUL = {
  legado: lado({ repasseAnterior: 0, consumo: 4679, saldo: 5161, repasse: 2581 }),
  novo: lado({ repasseAnterior: 0, consumo: 4679, saldo: 5161, repasse: 2581 }),
};

describe('composicaoDoSaldo', () => {
  it('consumo a mais no mês: a diferença de saldo é toda do consumo', () => {
    expect(composicaoDoSaldo('horas', ABR, MAR)).toEqual([{ parte: 'consumo', valor: -1440 }]);
  });

  it('saldo herdado pelo repasse do mês anterior mais o consumo do mês', () => {
    // −14:00 = −12:00 (50% dos −24:00 de abril) −02:00 de consumo em maio
    expect(composicaoDoSaldo('horas', MAI, ABR)).toEqual([
      { parte: 'herdado', valor: -720 },
      { parte: 'consumo', valor: -120 },
    ]);
  });

  it('o legado não recebeu o próprio repasse do mês anterior', () => {
    expect(composicaoDoSaldo('horas', JUN, MAI)).toEqual([
      { parte: 'herdado', valor: -420 },
      { parte: 'legado_sem_repasse', valor: 3985 },
    ]);
  });

  it('sem o mês anterior: o repasse recebido diferente aparece inteiro', () => {
    expect(composicaoDoSaldo('horas', MAI, null)).toEqual([
      { parte: 'repasse_recebido', valor: -720 },
      { parte: 'consumo', valor: -120 },
    ]);
  });

  it('baseline diferente e o que a conta não fecha', () => {
    const legado = lado({ repasseAnterior: 0, consumo: 600, saldo: BASE - 600 });
    const novo = medidas({ baseline: BASE - 60, repasseAnterior: 0, consumo: 600, saldo: 0 });
    expect(composicaoDoSaldo('horas', { legado, novo }, null)).toEqual([
      { parte: 'baseline', valor: -60 },
      { parte: 'sem_causa', valor: -(BASE - 600) + 60 },
    ]);
  });

  it('fechamento gravado antes da baseline no snapshot: sem composição', () => {
    expect(composicaoDoSaldo('horas', { legado: medidas(), novo: medidas() }, null)).toBeNull();
  });
});

describe('compararEmpresa com a composição do saldo', () => {
  const acima24h = {
    ...itemExplicado(1470),
    minutosLegado: 30,
    motivo: 'acima_24h' as const,
  };
  const alterada = { ...itemExplicado(60), motivo: 'duracao_alterada' as const };
  const meses = (junFechadoEm: string) => [
    mes(3, MAR.legado, MAR.novo, { fechadoEm: '2026-07-07T15:14:11Z' }),
    mes(4, ABR.legado, ABR.novo, { itens: [acima24h], fechadoEm: '2026-07-07T15:14:57Z' }),
    mes(5, MAI.legado, MAI.novo, {
      itens: [alterada, { ...alterada, chave: 'y' }],
      consumoAlterado: { horas: 120, tickets: 0 },
      fechadoEm: '2026-07-07T15:15:29Z',
    }),
    mes(6, JUN.legado, JUN.novo, { fechadoEm: junFechadoEm }),
    mes(7, JUL.legado, JUL.novo, { fechadoEm: '2026-08-03T00:33:24Z' }),
  ];

  it('fim de período com repasse igual nos dois lados: a diferença não passa para o mês seguinte', () => {
    const r = compararEmpresa(meses('2026-07-01T21:04:10Z'));
    // Março abre a comparação com repasse recebido diferente, sem mês anterior: Divergente.
    // Abril não herda: o repasse de março foi 00:00 nos dois lados.
    expect(r.meses.map((m) => m.situacao)).toEqual([
      'divergente',
      'explicada',
      'explicada',
      'explicada',
      'igual',
    ]);
    expect(r.meses.map((m) => m.origemSaldo)).toEqual([
      { mes: 3, ano: 2026 },
      { mes: 4, ano: 2026 },
      { mes: 4, ano: 2026 },
      { mes: 4, ano: 2026 },
      null,
    ]);
  });

  it('o legado fechou junho antes de maio: o repasse que faltou no legado está explicado', () => {
    const r = compararEmpresa(meses('2026-07-01T21:04:10Z'));
    expect(r.meses[3].situacao).toBe('explicada');
  });

  it('o legado fechou junho depois de maio e mesmo assim não trouxe o repasse: Divergente', () => {
    const r = compararEmpresa(meses('2026-07-08T12:00:00Z'));
    expect(r.meses[3].situacao).toBe('divergente');
  });
});
