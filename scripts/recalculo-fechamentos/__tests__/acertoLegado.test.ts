/**
 * Acerto do banco novo com o que o legado enviou ao cliente
 * (scripts/recalculo-fechamentos/acertoLegado.ts).
 *
 * Cenário: Banco padrão (b1, 40h) e Comex (b2, 10h, escopo do produto P), período trimestral,
 * repasse de 100%. Todo mês o padrão consome 10h (a1) e o Comex 1h (a2).
 */
import { describe, expect, it, vi } from 'vitest';
import type { MesAno } from '@/services/bancosHoras/calculo';
import type { GrupoDePara } from '@/services/bancosHoras/classificacao';
import type { MedidasMes, MedidasUnidade } from '@/services/bancosHoras/comparacao';
import type { ItemConsumo, RepositorioFechamento } from '@/services/bancosHoras/fechamento';
import type {
  BancoCadastro,
  ReajusteBanco,
  ResultadoBancoMes,
} from '@/services/bancosHoras/motorBancosHoras';
import type { FechamentoLegado } from '@/services/bancosHoras/sombra';
import {
  acertoDoMes,
  bancoDoAcerto,
  comReajustesExtras,
  gerarSqlAcerto,
  MOTIVO_ACERTO,
  PREFIXO_JUSTIFICATIVA,
  levantarEmpresa,
  mesesAcimaDoLimite,
  reajustesDoAcerto,
  type MesLevantado,
} from '../acertoLegado';

const EMPRESA = { id: '11111111-1111-1111-1111-111111111111', nome: 'ACME' };
const JAN: MesAno = { mes: 1, ano: 2026 };
const FEV: MesAno = { mes: 2, ano: 2026 };

const unidade = (v: Partial<MedidasUnidade> = {}): MedidasUnidade => ({
  consumo: 0,
  requerimentos: 0,
  reajustes: 0,
  saldo: 0,
  repasse: 0,
  excedente: 0,
  baseline: 0,
  repasseAnterior: 0,
  ...v,
});
const medidas = (horas: Partial<MedidasUnidade>, tickets: Partial<MedidasUnidade> = {}) =>
  ({ horas: unidade(horas), tickets: unidade(tickets), valorAFaturar: 0 }) as MedidasMes;

const banco = (v: Partial<BancoCadastro> & { bancoId: string }): BancoCadastro => ({
  nome: v.bancoId,
  ordem: 1,
  padrao: false,
  ativo: true,
  visivelCliente: true,
  tipoContrato: 'horas',
  periodoApuracao: 3,
  inicioVigencia: JAN,
  fimVigencia: null,
  diaInicioApuracao: 1,
  diaFimApuracao: 0,
  taxaProduto: 'OUTROS',
  taxaTipoHora: 'excedente',
  repasseEspecial: 'nenhum',
  duracaoPeriodoMeses: null,
  periodosAteZerar: null,
  consomeOutrosBancos: false,
  escopo: [],
  filtroIc: null,
  baselines: [
    {
      dataInicio: '2026-01-01',
      dataFim: null,
      baselineMinutos: 2400,
      baselineTickets: null,
      credito: 'mensal',
    },
  ],
  repasses: [
    {
      dataInicio: '2026-01-01',
      dataFim: null,
      percentualMensal: 100,
      percentualDentroPeriodo: null,
      percentualEntrePeriodos: null,
    },
  ],
  ...v,
});

const BANCOS = [
  banco({ bancoId: 'b1', nome: 'Banco de Horas', padrao: true }),
  banco({
    bancoId: 'b2',
    nome: 'Banco de Horas (Comex)',
    ordem: 2,
    escopo: [{ produtoId: 'P', moduloId: null }],
    baselines: [
      {
        dataInicio: '2026-01-01',
        dataFim: null,
        baselineMinutos: 600,
        baselineTickets: null,
        credito: 'mensal',
      },
    ],
  }),
];
const DE_PARA: GrupoDePara[] = [
  { grupoAranda: 'G-P', vinculos: [{ produtoId: 'P', moduloId: null }], ativo: true },
];
const item = (itemId: string, grupo: string, minutos: number): ItemConsumo => ({
  itemId,
  fonte: 'apontamento',
  grupo,
  itemConfiguracao: 'IC',
  minutos,
  tickets: 0,
});
const ITENS = [item('a1', 'G-OUTRO', 600), item('a2', 'G-P', 60)];

function motor(
  opcoes: { reajustes?: ReajusteBanco[]; gravados?: ResultadoBancoMes[] } = {}
): RepositorioFechamento {
  return {
    bancos: vi.fn(async () => BANCOS),
    dePara: vi.fn(async () => DE_PARA),
    consumo: vi.fn(async () =>
      ITENS.map(({ fonte, grupo, itemConfiguracao, minutos, tickets }) => ({
        fonte,
        grupo,
        itemConfiguracao,
        minutos,
        tickets,
      }))
    ),
    consumoItens: vi.fn(async () => ITENS),
    requerimentos: vi.fn(async () => []),
    reajustes: vi.fn(async (ids: string[]) =>
      (opcoes.reajustes ?? []).filter((r) => ids.includes(r.bancoId))
    ),
    fechamentos: vi.fn(async (ids: string[]) =>
      (opcoes.gravados ?? []).filter((f) => ids.includes(f.bancoId))
    ),
    taxas: vi.fn(async () => []),
    gravarFechamento: vi.fn(),
  };
}

const hhmm = (min: number) => {
  const sinal = min < 0 ? '-' : '';
  const a = Math.abs(min);
  return `${sinal}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}:00`;
};
const fechamentoLegado = (
  mes: MesAno,
  h: { consumo: number; saldo: number; repasse: number }
): FechamentoLegado => ({
  mes,
  fechadoEm: '2026-03-05T12:00:00Z',
  snapshot: {
    consumo_horas: hhmm(h.consumo),
    requerimentos_horas: '00:00:00',
    reajustes_horas: '00:00:00',
    saldo_horas: hhmm(h.saldo),
    repasse_horas: hhmm(h.repasse),
    excedentes_horas: '00:00:00',
  },
  apontamentosIds: [],
  ticketsIds: [],
});
const legado = (fechados: FechamentoLegado[]) => ({
  fechamentosLegado: vi.fn(async () => fechados),
});

// ---------------------------------------------------------------------------

describe('acertoDoMes', () => {
  it('é o consumo total do novo menos o do legado (consumo + requerimentos − reajustes)', () => {
    const legadoMes = medidas({ consumo: 600, requerimentos: 60, reajustes: 30 });
    const novoMes = medidas({ consumo: 700, requerimentos: 60, reajustes: 0 });
    expect(acertoDoMes(legadoMes, novoMes, ['horas'])).toEqual({ horas: 130, tickets: 0 });
  });

  it('é negativo quando o novo conta menos e ignora a unidade que os bancos não contam', () => {
    const legadoMes = medidas({ consumo: 600 }, { consumo: 5 });
    const novoMes = medidas({ consumo: 540 }, { consumo: 9 });
    expect(acertoDoMes(legadoMes, novoMes, ['horas'])).toEqual({ horas: -60, tickets: 0 });
    expect(acertoDoMes(legadoMes, novoMes, ['horas', 'tickets'])).toEqual({
      horas: -60,
      tickets: 4,
    });
  });
});

describe('bancoDoAcerto', () => {
  it('com um banco no mês, é ele', () => {
    expect(bancoDoAcerto([{ bancoId: 'b1', padrao: true }])).toBe('b1');
  });

  it('com o padrão e um banco por solução, é o banco por solução', () => {
    expect(
      bancoDoAcerto([
        { bancoId: 'b1', padrao: true },
        { bancoId: 'b2', padrao: false },
      ])
    ).toBe('b2');
  });

  it('com dois bancos por solução, ninguém decide sozinho (null)', () => {
    expect(
      bancoDoAcerto([
        { bancoId: 'b1', padrao: true },
        { bancoId: 'b2', padrao: false },
        { bancoId: 'b3', padrao: false },
      ])
    ).toBeNull();
    expect(bancoDoAcerto([])).toBeNull();
  });
});

describe('reajustesDoAcerto', () => {
  it('o novo contou a mais: entrada; contou a menos: saída', () => {
    expect(reajustesDoAcerto({ horas: 1470, tickets: 0 }, 'b2', JAN)).toEqual([
      { bancoId: 'b2', mes: 1, ano: 2026, tipo: 'entrada', minutos: 1470, tickets: 0 },
    ]);
    expect(reajustesDoAcerto({ horas: -90, tickets: -2 }, 'b2', JAN)).toEqual([
      { bancoId: 'b2', mes: 1, ano: 2026, tipo: 'saida', minutos: 90, tickets: 2 },
    ]);
  });

  it('horas e tickets em sentidos opostos viram dois reajustes; sem diferença, nenhum', () => {
    expect(reajustesDoAcerto({ horas: 60, tickets: -1 }, 'b2', JAN)).toEqual([
      { bancoId: 'b2', mes: 1, ano: 2026, tipo: 'entrada', minutos: 60, tickets: 0 },
      { bancoId: 'b2', mes: 1, ano: 2026, tipo: 'saida', minutos: 0, tickets: 1 },
    ]);
    expect(reajustesDoAcerto({ horas: 0, tickets: 0 }, 'b2', JAN)).toEqual([]);
  });
});

describe('comReajustesExtras', () => {
  it('soma os reajustes propostos aos gravados, só dos bancos e meses pedidos', async () => {
    const gravado: ReajusteBanco = {
      id: 'r1',
      bancoId: 'b1',
      mes: 1,
      ano: 2026,
      tipo: 'entrada',
      minutos: 10,
      tickets: 0,
    };
    const extras: ReajusteBanco[] = [
      { bancoId: 'b2', mes: 1, ano: 2026, tipo: 'entrada', minutos: 60, tickets: 0 },
      { bancoId: 'b2', mes: 3, ano: 2026, tipo: 'saida', minutos: 5, tickets: 0 },
      { bancoId: 'b9', mes: 1, ano: 2026, tipo: 'entrada', minutos: 1, tickets: 0 },
    ];
    const repo = comReajustesExtras(motor({ reajustes: [gravado] }), extras);
    expect(await repo.reajustes(['b1', 'b2'], JAN, FEV)).toEqual([gravado, extras[0]]);
  });
});

describe('levantarEmpresa', () => {
  // Só o Comex (b2, 10h) é comparado: o padrão (b1) fica fora quando há banco por solução.
  // Legado de Jan: não contou o a2 (1h); saldo 10h, repassadas
  const LEGADO_JAN = fechamentoLegado(JAN, { consumo: 0, saldo: 600, repasse: 600 });
  // Fev: os dois contam o a2; com o repasse de Jan acertado, 10h + 10h − 1h = 19h
  const LEGADO_FEV = fechamentoLegado(FEV, { consumo: 60, saldo: 1140, repasse: 1140 });

  it('propõe o reajuste no banco por solução e, com ele, o saldo bate com o legado', async () => {
    const r = await levantarEmpresa(
      { motor: motor(), legado: legado([LEGADO_JAN, LEGADO_FEV]) },
      EMPRESA
    );

    expect(r.reajustes).toEqual([
      { bancoId: 'b2', mes: 1, ano: 2026, tipo: 'entrada', minutos: 60, tickets: 0 },
    ]);
    const [jan, fev] = r.meses;
    expect(jan).toMatchObject({ mes: JAN, acerto: { horas: 60, tickets: 0 }, bancoId: 'b2' });
    expect(jan.residual).toEqual([]);
    expect(fev).toMatchObject({ mes: FEV, acerto: { horas: 0, tickets: 0 }, bancoId: 'b2' });
    expect(fev.residual).toEqual([]);
  });

  it('o Banco padrão (baseline e consumo) não entra quando há banco por solução', async () => {
    const r = await levantarEmpresa(
      {
        motor: motor(),
        legado: legado([fechamentoLegado(JAN, { consumo: 60, saldo: 540, repasse: 540 })]),
      },
      EMPRESA
    );
    expect(r.meses[0]).toMatchObject({ acerto: { horas: 0, tickets: 0 }, residual: [] });
    expect(r.reajustes).toEqual([]);
  });

  it('com só o Banco padrão no mês, ele é o banco comparado', async () => {
    const m = { ...motor(), bancos: vi.fn(async () => [BANCOS[0]]) };
    const r = await levantarEmpresa(
      {
        motor: m,
        legado: legado([fechamentoLegado(JAN, { consumo: 600, saldo: 1800, repasse: 1800 })]),
      },
      EMPRESA
    );
    expect(r.meses[0]).toMatchObject({ acerto: { horas: 60, tickets: 0 }, bancoId: 'b1' });
    expect(r.meses[0].residual).toEqual([]);
  });

  it('o que sobra depois do acerto (saldo de partida, cadastro) fica no residual', async () => {
    const fev = fechamentoLegado(FEV, { consumo: 60, saldo: 1200, repasse: 1200 });
    const r = await levantarEmpresa({ motor: motor(), legado: legado([LEGADO_JAN, fev]) }, EMPRESA);
    expect(r.meses[1].residual).toEqual([
      { unidade: 'horas', medida: 'saldo', legado: 1200, novo: 1140 },
      { unidade: 'horas', medida: 'repasse', legado: 1200, novo: 1140 },
    ]);
  });

  it('calcula com o banco aberto: o fechamento gravado no novo não entra, só é sinalizado', async () => {
    const gravadoJan = {
      bancoId: 'b2',
      mes: JAN,
      fechado: true,
    } as unknown as ResultadoBancoMes;
    const r = await levantarEmpresa(
      { motor: motor({ gravados: [gravadoJan] }), legado: legado([LEGADO_JAN, LEGADO_FEV]) },
      EMPRESA,
      { fechadosNoNovo: new Set(['2026-1']) }
    );
    expect(r.meses[0]).toMatchObject({ acerto: { horas: 60, tickets: 0 }, fechadoNoNovo: true });
    expect(r.meses[1].fechadoNoNovo).toBe(false);
    expect(r.meses[1].residual).toEqual([]);
  });

  it('mês do legado sem banco no novo: sem reajuste, marcado como sem banco', async () => {
    const DEZ = { mes: 12, ano: 2025 };
    const r = await levantarEmpresa(
      {
        motor: motor(),
        legado: legado([fechamentoLegado(DEZ, { consumo: 60, saldo: 0, repasse: 0 }), LEGADO_JAN]),
      },
      EMPRESA
    );
    expect(r.meses[0]).toMatchObject({ mes: DEZ, semBanco: true, bancoId: null });
    expect(r.reajustes.every((x) => x.mes === 1)).toBe(true);
  });

  it('com dois bancos por solução usa o banco escolhido; sem escolha, fica sem banco', async () => {
    const tres = [
      ...BANCOS,
      banco({
        bancoId: 'b3',
        nome: 'Banco de Horas (Fiscal)',
        ordem: 3,
        escopo: [{ produtoId: 'F', moduloId: null }],
      }),
    ];
    const m = { ...motor(), bancos: vi.fn(async () => tres) };
    const deps = { motor: m, legado: legado([LEGADO_JAN]) };

    const semEscolha = await levantarEmpresa(deps, EMPRESA);
    expect(semEscolha.meses[0].bancoId).toBeNull();
    expect(semEscolha.reajustes).toEqual([]);

    const escolhido = await levantarEmpresa(deps, EMPRESA, { bancoEscolhido: 'b3' });
    expect(escolhido.meses[0].bancoId).toBe('b3');
    expect(escolhido.reajustes).toHaveLength(1);
  });
});

describe('mesesAcimaDoLimite', () => {
  it('os meses com acerto acima do limite, em horas ou tickets, em valor absoluto', () => {
    const mes = (m: number, horas: number, tickets = 0) =>
      ({ mes: { mes: m, ano: 2026 }, acerto: { horas, tickets } }) as MesLevantado;
    const r = { meses: [mes(1, 6000), mes(2, -6001), mes(3, 1470), mes(4, 0, 50)] };
    expect(mesesAcimaDoLimite(r, { minutos: 6000, tickets: 20 }).map((m) => m.mes.mes)).toEqual([
      2, 4,
    ]);
  });
});

describe('gerarSqlAcerto', () => {
  const itens = [
    {
      empresa: { id: 'e1', nome: "D'ACME" },
      reajustes: [
        { bancoId: 'b2', mes: 3, ano: 2025, tipo: 'entrada' as const, minutos: 1470, tickets: 0 },
        { bancoId: 'b2', mes: 10, ano: 2026, tipo: 'saida' as const, minutos: 30, tickets: 2 },
      ],
    },
    { empresa: { id: 'e2', nome: 'VAZIA' }, reajustes: [] },
  ];
  const sql = gerarSqlAcerto(itens);

  it('grava numa transação, com a origem e o motivo da auditoria', () => {
    expect(sql).toMatch(/BEGIN;[\s\S]*COMMIT;/);
    expect(sql).toContain(
      `SELECT set_config('app.origem', 'carga', true), set_config('app.motivo', '${MOTIVO_ACERTO}', true);`
    );
  });

  it('desliga só o gatilho que marca o Book para retificar e o religa antes do COMMIT', () => {
    const desliga = sql.indexOf(
      'ALTER TABLE public.bancos_horas_reajustes DISABLE TRIGGER trg_bancos_horas_reajustes_retificacao;'
    );
    const liga = sql.indexOf(
      'ALTER TABLE public.bancos_horas_reajustes ENABLE TRIGGER trg_bancos_horas_reajustes_retificacao;'
    );
    const insere = sql.indexOf('INSERT INTO bancos_horas_reajustes');
    expect(desliga).toBeGreaterThan(-1);
    expect(desliga).toBeLessThan(insere);
    expect(liga).toBeGreaterThan(insere);
    expect(liga).toBeLessThan(sql.indexOf('COMMIT;'));
  });

  it('um reajuste manual por linha, com a justificativa do mês e do valor', () => {
    expect(sql).toContain(
      `('b2', 3, 2025, 'entrada', 1470, 0, 'manual', '${PREFIXO_JUSTIFICATIVA} de 03/2025: o banco novo contou 24:30 a mais que o legado.')`
    );
    expect(sql).toContain(
      `('b2', 10, 2026, 'saida', 30, 2, 'manual', '${PREFIXO_JUSTIFICATIVA} de 10/2026: o banco novo contou 00:30 e 2 tickets a menos que o legado.')`
    );
    expect(sql).toContain("-- D''ACME");
    expect(sql).not.toContain('VAZIA');
  });

  it('não grava duas vezes e confere os bancos antes de gravar', () => {
    expect(sql).toContain(`justificativa LIKE '${PREFIXO_JUSTIFICATIVA}%'`);
    expect(sql).toMatch(/RAISE EXCEPTION 'Os reajustes do acerto já foram gravados/);
    expect(sql).toContain("ARRAY['b2']::uuid[]");
    expect(sql).toContain('-- Esperado: 2 reajustes');
  });

  it('sem nenhum reajuste não gera SQL (o INSERT ficaria sem valores)', () => {
    expect(() => gerarSqlAcerto([{ empresa: { id: 'e2', nome: 'VAZIA' }, reajustes: [] }])).toThrow(
      'Nenhum reajuste para gravar'
    );
  });

  it('confere e conta só os bancos do lote: outro lote pode ser gravado depois', () => {
    const doLote = `justificativa LIKE '${PREFIXO_JUSTIFICATIVA}%' AND banco_id = ANY (ARRAY['b2']::uuid[])`;
    expect(sql.split(doLote)).toHaveLength(3); // na conferência e na contagem do fim
  });
});
