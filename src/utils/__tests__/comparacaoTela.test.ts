import { describe, it, expect } from 'vitest';
import {
  duracaoAlteradaDoMes,
  explicacaoDoSaldo,
  exportacaoComparacao,
  exportacaoMesesComparacao,
  filtrarComparacoes,
  grupoDaComparacao,
  unidadesDosMeses,
} from '../comparacaoTela';
import { matrizDaAba } from '@/utils/exportarTabela';
import type { ComparacaoEmpresa, MesComparacao } from '@/types/comparacao';

const t = (chave: string, valores?: Record<string, unknown>) =>
  valores ? `${chave} ${JSON.stringify(valores)}` : chave;

const zero = { consumo: 0, requerimentos: 0, reajustes: 0, saldo: 0, repasse: 0, excedente: 0 };
const medidas = (horas: Partial<typeof zero> = {}, tickets: Partial<typeof zero> = {}) => ({
  horas: { ...zero, ...horas },
  tickets: { ...zero, ...tickets },
  valorAFaturar: 0,
});
const mes = (m: number, v: Partial<MesComparacao> = {}): MesComparacao => ({
  mes: { mes: m, ano: 2026 },
  situacao: 'igual',
  legado: medidas({ consumo: 600 }),
  novo: { ...medidas({ consumo: 600 }), porBanco: [] },
  origemSaldo: null,
  itens: [],
  itensTotal: 0,
  fechamentoLegadoEm: '2026-02-05T12:00:00Z',
  justificativa: null,
  ...v,
});

const empresa = (v: Partial<ComparacaoEmpresa>): ComparacaoEmpresa => ({
  empresaId: 'e',
  empresa: 'EMPRESA',
  bancosAtivos: 1,
  situacao: 'identico',
  mesesComparados: 12,
  consumoLegadoMinutos: 0,
  consumoNovoMinutos: 0,
  consumoLegadoTickets: 0,
  consumoNovoTickets: 0,
  calculadoEm: null,
  erro: null,
  erroEm: null,
  validacao: null,
  liberacao: null,
  ...v,
});

describe('grupoDaComparacao', () => {
  it.each([
    ['identico', 'conferem'],
    ['soma_confere', 'conferem'],
    ['explicada', 'explicada'],
    ['divergente', 'divergente'],
  ] as const)('%s → %s', (situacao, grupo) => {
    expect(grupoDaComparacao(empresa({ situacao }))).toBe(grupo);
  });

  it('validada vale mais que a situação', () => {
    expect(
      grupoDaComparacao(
        empresa({ situacao: 'explicada', validacao: { por: null, em: 'x', situacao: 'explicada' } })
      )
    ).toBe('validada');
  });

  it('sem resultado (só erro da rotina): sem grupo', () => {
    expect(grupoDaComparacao(empresa({ situacao: null }))).toBeNull();
  });

  it('liberada vale mais que tudo, mesmo sem resultado', () => {
    const liberacao = { por: null, em: 'x', desde: { mes: 10, ano: 2026 } };
    expect(
      grupoDaComparacao(
        empresa({
          situacao: 'explicada',
          validacao: { por: null, em: 'x', situacao: 'explicada' },
          liberacao,
        })
      )
    ).toBe('liberada');
    expect(grupoDaComparacao(empresa({ situacao: null, liberacao }))).toBe('liberada');
  });
});

describe('filtrarComparacoes', () => {
  const lista = [
    empresa({ empresaId: 'a', empresa: 'EMPRESA ÁLFA', situacao: 'identico' }),
    empresa({ empresaId: 'b', empresa: 'EMPRESA BETA', situacao: 'divergente' }),
    empresa({
      empresaId: 'c',
      empresa: 'GAMA',
      situacao: 'explicada',
      validacao: { por: null, em: 'x', situacao: 'explicada' },
    }),
  ];

  it('sem filtro, todas', () => {
    expect(filtrarComparacoes(lista, { busca: '', grupo: null })).toHaveLength(3);
  });

  it('busca pelo nome, sem acento e sem diferenciar maiúsculas', () => {
    expect(
      filtrarComparacoes(lista, { busca: 'alfa', grupo: null }).map((e) => e.empresaId)
    ).toEqual(['a']);
  });

  it('grupo do indicador', () => {
    expect(
      filtrarComparacoes(lista, { busca: '', grupo: 'validada' }).map((e) => e.empresaId)
    ).toEqual(['c']);
    expect(
      filtrarComparacoes(lista, { busca: 'empresa', grupo: 'divergente' }).map((e) => e.empresaId)
    ).toEqual(['b']);
  });
});

describe('unidadesDosMeses', () => {
  it('horas e/ou tickets conforme o que aparece nos meses', () => {
    expect(unidadesDosMeses([mes(1)])).toEqual(['horas']);
    expect(
      unidadesDosMeses([
        mes(1, {
          legado: medidas({}, { consumo: 3 }),
          novo: { ...medidas({}, { consumo: 3 }), porBanco: [] },
        }),
      ])
    ).toEqual(['tickets']);
    expect(
      unidadesDosMeses([mes(1), mes(2, { novo: { ...medidas({}, { saldo: 2 }), porBanco: [] } })])
    ).toEqual(['horas', 'tickets']);
  });

  it('sem nada, horas', () => {
    expect(unidadesDosMeses([])).toEqual(['horas']);
  });
});

describe('exportacaoComparacao', () => {
  it('uma linha por empresa, com horas no formato do relógio e a validação', () => {
    const e = exportacaoComparacao(
      [
        empresa({
          empresa: 'EMPRESA ALFA',
          bancosAtivos: 2,
          situacao: 'soma_confere',
          consumoLegadoMinutos: 600,
          consumoNovoMinutos: 660,
          validacao: { por: 'Usuário Teste', em: '2026-10-27T15:00:00Z', situacao: 'soma_confere' },
        }),
      ],
      t
    );
    expect(e.arquivo).toBe('comparacaoBancosHoras.exportar.arquivo');
    const [cabecalho, linha] = matrizDaAba(e.abas[0]);
    expect(cabecalho).toContain('comparacaoBancosHoras.colunas.empresa');
    expect(linha).toEqual([
      'EMPRESA ALFA',
      2,
      12,
      'comparacaoBancosHoras.situacoes.soma_confere',
      '10:00',
      '11:00',
      '+01:00',
      0,
      0,
      'Usuário Teste',
      '2026-10-27 12:00',
      '',
      '',
    ]);
  });
});

describe('exportacaoMesesComparacao', () => {
  it('aba do mês a mês e aba das diferenças por item', () => {
    const e = exportacaoMesesComparacao(
      'EMPRESA GAMA',
      [
        mes(9, {
          situacao: 'divergente',
          novo: { ...medidas({ consumo: 660, saldo: -60 }), porBanco: [] },
          itens: [
            {
              chave: 'u1',
              fonte: 'apontamento',
              chamado: 'CH-1',
              data: '2026-09-30T23:00:00Z',
              grupo: 'G',
              minutosLegado: null,
              minutosNovo: 60,
              ticketsLegado: null,
              ticketsNovo: null,
              motivo: 'fuso',
              explicado: true,
              tarefa: 'TK-1',
            },
          ],
          itensTotal: 1,
        }),
      ],
      t,
      'pt-BR'
    );
    expect(e.abas.map((a) => a.nome)).toEqual([
      'comparacaoBancosHoras.detalhe.mesAMes',
      'comparacaoBancosHoras.exportar.abaDiferencas',
    ]);
    const [, linhaMes] = matrizDaAba(e.abas[0]);
    expect(linhaMes.slice(0, 5)).toEqual([
      'Set/2026',
      'comparacaoBancosHoras.situacoesMes.divergente',
      '10:00',
      '11:00',
      '+01:00',
    ]);
    const [, linhaItem] = matrizDaAba(e.abas[1]);
    expect(linhaItem).toEqual([
      'Set/2026',
      'CH-1',
      'TK-1',
      '2026-09-30 20:00',
      'G',
      '',
      '01:00',
      '',
      '',
      'comparacaoBancosHoras.motivos.fuso',
      'comparacaoBancosHoras.explicado',
    ]);
  });
});

// ---------------------------------------------------------------------------
// Por que o saldo difere (caso real: trimestre abr–jun/2026, repasse de 50%)
// ---------------------------------------------------------------------------

const BASE = 9840;
const lado = (h: Partial<typeof zero> & { repasseAnterior?: number }) => ({
  ...medidas(),
  horas: { ...zero, baseline: BASE, ...h },
});
const item = (v: Partial<MesComparacao['itens'][number]>): MesComparacao['itens'][number] => ({
  chave: 'u',
  fonte: 'apontamento',
  chamado: '8383587',
  data: '2026-04-24T15:00:00Z',
  grupo: 'AMS APL - CAMBIO - N2',
  minutosLegado: 30,
  minutosNovo: 1470,
  ticketsLegado: null,
  ticketsNovo: null,
  motivo: 'acima_24h',
  explicado: true,
  tarefa: 'TK-8562175',
  ...v,
});

const ABR = mes(4, {
  situacao: 'explicada',
  legado: lado({ repasseAnterior: 0, consumo: 4980, saldo: 4650, repasse: 2325 }),
  novo: {
    ...lado({ repasseAnterior: 0, consumo: 6420, saldo: 3210, repasse: 1605 }),
    porBanco: [],
  },
  itens: [item({})],
  itensTotal: 1,
  fechamentoLegadoEm: '2026-07-07T15:14:57Z',
});
const alterada = (chave: string, chamado: string, tarefa: string, alteradoEm: string) =>
  item({
    chave,
    chamado,
    tarefa,
    minutosLegado: null,
    minutosNovo: 60,
    motivo: 'duracao_alterada',
    alteradoEm,
  });
const MAI = mes(5, {
  situacao: 'explicada',
  legado: lado({ repasseAnterior: 2325, consumo: 4195, saldo: 7970, repasse: 3985 }),
  novo: {
    ...lado({ repasseAnterior: 1605, consumo: 4315, saldo: 7130, repasse: 3565 }),
    porBanco: [],
  },
  itens: [
    alterada('a', '8665006', 'TK-8675203', '2026-07-13T19:06:07Z'),
    alterada('b', '8636312', 'TK-8637741', '2026-07-21T15:38:32Z'),
    alterada('c', '8665006', 'TK-8673445', '2026-07-13T19:06:05Z'),
  ],
  itensTotal: 3,
  fechamentoLegadoEm: '2026-07-07T15:15:29Z',
});
const JUN = mes(6, {
  situacao: 'explicada',
  legado: lado({ repasseAnterior: 0, consumo: 7880, saldo: 1960 }),
  novo: { ...lado({ repasseAnterior: 3565, consumo: 7880, saldo: 5525 }), porBanco: [] },
  fechamentoLegadoEm: '2026-07-01T21:04:10Z',
});

describe('explicacaoDoSaldo', () => {
  it('consumo a mais no mês: a parte do consumo com os chamados e tarefas que causaram', () => {
    const e = explicacaoDoSaldo(ABR, null);
    expect(e).toMatchObject({ legado: 4650, novo: 3210, diferenca: -1440 });
    expect(e!.linhas).toEqual([
      {
        parte: 'consumo',
        valor: -1440,
        legado: 4980,
        novo: 6420,
        chamados: [{ chamado: '8383587', tarefas: ['TK-8562175'] }],
      },
    ]);
  });

  it('herdado do mês anterior: quanto do saldo de lá passou pelo repasse (50%)', () => {
    const e = explicacaoDoSaldo(MAI, ABR);
    expect(e!.diferenca).toBe(-840);
    expect(e!.linhas[0]).toEqual({
      parte: 'herdado',
      valor: -720,
      mesAnterior: { mes: 4, ano: 2026 },
      saldoAnterior: -1440,
      percentual: 50,
      legado: 2325,
      novo: 1605,
    });
    expect(e!.linhas[1]).toMatchObject({
      parte: 'consumo',
      valor: -120,
      chamados: [
        { chamado: '8636312', tarefas: ['TK-8637741'] },
        { chamado: '8665006', tarefas: ['TK-8673445', 'TK-8675203'] },
      ],
    });
  });

  it('o legado fechou o mês antes do anterior e não recebeu o repasse', () => {
    const e = explicacaoDoSaldo(JUN, MAI);
    expect(e!.linhas).toEqual([
      expect.objectContaining({ parte: 'herdado', valor: -420, percentual: 50 }),
      {
        parte: 'legado_sem_repasse',
        valor: 3985,
        mesAnterior: { mes: 5, ano: 2026 },
        recebido: 0,
        repassado: 3985,
        foraDeOrdem: {
          fechadoEm: '2026-07-01T21:04:10Z',
          anteriorFechadoEm: '2026-07-07T15:15:29Z',
        },
      },
    ]);
  });

  it('mês anterior que não é o imediatamente anterior não entra', () => {
    expect(explicacaoDoSaldo(JUN, ABR)!.linhas[0].parte).toBe('repasse_recebido');
  });

  it('saldo igual, ou mês gravado sem a baseline: nada a explicar', () => {
    expect(explicacaoDoSaldo(mes(7), null)).toBeNull();
    const semBaseline = mes(8, {
      legado: medidas({ saldo: 60 }),
      novo: { ...medidas({ saldo: 0 }), porBanco: [] },
    });
    expect(explicacaoDoSaldo(semBaseline, null)).toBeNull();
  });
});

describe('duracaoAlteradaDoMes', () => {
  it('quanto o novo conta a mais nas tarefas alteradas, com a data de cada chamado', () => {
    expect(duracaoAlteradaDoMes(MAI)).toEqual({
      minutos: 120,
      chamados: [
        { chamado: '8636312', alteradoEm: '2026-07-21T15:38:32Z' },
        { chamado: '8665006', alteradoEm: '2026-07-13T19:06:07Z' },
      ],
    });
  });

  it('desconta os outros itens com diferença do mês', () => {
    const outro = item({ chave: 'z', minutosLegado: 0, minutosNovo: 30, motivo: 'fuso' });
    const m: MesComparacao = {
      ...MAI,
      itens: [...MAI.itens, outro],
      novo: { ...MAI.novo, horas: { ...MAI.novo.horas, consumo: 4345 } },
    };
    expect(duracaoAlteradaDoMes(m)!.minutos).toBe(120);
  });

  it('sem tarefa alterada: nada', () => {
    expect(duracaoAlteradaDoMes(ABR)).toBeNull();
  });
});
