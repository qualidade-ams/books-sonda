/**
 * Recálculo dos fechamentos depois da carga retroativa de Produto/Módulo dos requerimentos
 * (scripts/recalculo-fechamentos/recalculo.ts).
 *
 * Cenário: Banco padrão (b1) e Comex (b2, escopo do produto P); Jan/2026 fechado no modelo
 * novo e Fev/2026 fechado na transição. O requerimento r1 (Jan, 2h) foi gravado pela carga no
 * Comex; antes dela contava no padrão (o Módulo antigo não tem produto no de-para).
 */
import { describe, expect, it, vi } from 'vitest';
import type { MesAno } from '@/services/bancosHoras/calculo';
import type { GrupoDePara } from '@/services/bancosHoras/classificacao';
import type { ItemConsumo, RepositorioFechamento } from '@/services/bancosHoras/fechamento';
import type { RepositorioLiberacao } from '@/services/bancosHoras/liberacao';
import type {
  BancoCadastro,
  LinhaRequerimento,
  ReajusteBanco,
  ResultadoBancoMes,
} from '@/services/bancosHoras/motorBancosHoras';
import type { FechamentoLegado } from '@/services/bancosHoras/sombra';
import {
  avaliarEmpresa,
  incluirDivergentes,
  diferencas,
  gerarRelatorio,
  gerarSql,
  MOTIVO_RECALCULO,
  recalcularCadeia,
  resultadoDoPayload,
  type AvaliacaoEmpresa,
  type DependenciasRecalculo,
  type MesARefazer,
} from '../recalculo';

const EMPRESA = { id: '11111111-1111-1111-1111-111111111111', nome: 'ACME' };
const JAN: MesAno = { mes: 1, ano: 2026 };
const FEV: MesAno = { mes: 2, ano: 2026 };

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

/** Apontamentos de cada mês: 10h no padrão e 1h no Comex */
const ITENS: ItemConsumo[] = [item('a1', 'G-OUTRO', 600), item('a2', 'G-P', 60)];

/** r1 gravado pela carga no Comex; r2 (Fev, 1h) sem banco gravado, fora da carga */
const REQUERIMENTOS: Record<number, LinhaRequerimento[]> = {
  1: [
    {
      requerimentoId: 'r1',
      produtoId: null,
      moduloId: null,
      bancoAjustadoId: 'b2',
      horas: 2,
      tickets: 0,
    },
  ],
  2: [
    {
      requerimentoId: 'r2',
      produtoId: null,
      moduloId: null,
      bancoAjustadoId: null,
      horas: 1,
      tickets: 0,
    },
  ],
};
const CARGA = new Set(['r1']);

function motor(gravados: ResultadoBancoMes[] = [], itens = ITENS): RepositorioFechamento {
  return {
    bancos: vi.fn(async () => BANCOS),
    dePara: vi.fn(async () => DE_PARA),
    consumo: vi.fn(async () =>
      itens.map(({ fonte, grupo, itemConfiguracao, minutos, tickets }) => ({
        fonte,
        grupo,
        itemConfiguracao,
        minutos,
        tickets,
      }))
    ),
    consumoItens: vi.fn(async () => itens),
    requerimentos: vi.fn(async (_e: string, m: MesAno) => REQUERIMENTOS[m.mes] ?? []),
    reajustes: vi.fn(async () => []),
    fechamentos: vi.fn(async (ids: string[], de: MesAno, ate: MesAno) =>
      gravados.filter(
        (f) =>
          ids.includes(f.bancoId) &&
          f.mes.ano * 12 + f.mes.mes >= de.ano * 12 + de.mes &&
          f.mes.ano * 12 + f.mes.mes <= ate.ano * 12 + ate.mes
      )
    ),
    taxas: vi.fn(async () => []),
    gravarFechamento: vi.fn(),
  };
}

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;

/** Último Book do legado (Fev): saldo total de 22h, repasse de 22h */
const LEGADO_FEV: FechamentoLegado = {
  mes: FEV,
  fechadoEm: '2026-03-05T12:00:00Z',
  snapshot: {
    consumo_horas: hhmm(1320),
    requerimentos_horas: hhmm(60),
    reajustes_horas: '00:00:00',
    saldo_horas: hhmm(1320),
    repasse_horas: hhmm(1320),
    excedentes_horas: '00:00:00',
  },
  apontamentosIds: [],
  ticketsIds: [],
};

/** O legado fechou também março depois da liberação, com outro saldo */
const LEGADO_MAR: FechamentoLegado = {
  ...LEGADO_FEV,
  mes: { mes: 3, ano: 2026 },
  fechadoEm: '2026-04-05T12:00:00Z',
  snapshot: { ...LEGADO_FEV.snapshot, saldo_horas: hhmm(300), repasse_horas: hhmm(300) },
};

function legado(
  fechados: FechamentoLegado[] = [LEGADO_FEV]
): RepositorioLiberacao & DependenciasRecalculo['legado'] {
  const indice = (m: MesAno) => m.ano * 12 + m.mes;
  return {
    ultimoFechamentoLegado: vi.fn(async () => fechados.at(-1) ?? null),
    fechamentosLegado: vi.fn(async (_e: string, de: MesAno, ate: MesAno) =>
      fechados.filter((f) => indice(f.mes) >= indice(de) && indice(f.mes) <= indice(ate))
    ),
    itensDoLegado: vi.fn(async () => []),
  };
}

const MESES: MesARefazer[] = [
  { mes: JAN, transicao: false, vigentes: ['f-jan-1', 'f-jan-2'] },
  { mes: FEV, transicao: true, vigentes: ['f-fev-1', 'f-fev-2'] },
];

/** Os fechamentos como estavam gravados antes da carga (r1 no padrão) */
async function gravadosAntesDaCarga(carga = CARGA): Promise<ResultadoBancoMes[]> {
  const payloads = await recalcularCadeia({ motor: motor(), legado: legado() }, EMPRESA.id, MESES, {
    semCarga: carga,
  });
  return payloads.flatMap(resultadoDoPayload);
}

const doBanco = (payload: { bancos: Record<string, any>[] }, bancoId: string) =>
  payload.bancos.find((b) => b.banco_id === bancoId)!;

// ---------------------------------------------------------------------------

describe('recalcularCadeia', () => {
  it('conta o requerimento da carga no banco gravado e, sem a carga, no padrão', async () => {
    const deps = { motor: motor(), legado: legado() };
    const [comCarga] = await recalcularCadeia(deps, EMPRESA.id, MESES.slice(0, 1));
    const [semCarga] = await recalcularCadeia(deps, EMPRESA.id, MESES.slice(0, 1), {
      semCarga: CARGA,
    });

    expect(comCarga.motivo).toBe('retificacao');
    expect(doBanco(comCarga, 'b2').horas.requerimentos).toBe(120);
    expect(doBanco(comCarga, 'b1').horas.requerimentos).toBe(0);
    expect(doBanco(semCarga, 'b1').horas.requerimentos).toBe(120);
    expect(doBanco(semCarga, 'b2').horas.requerimentos).toBe(0);
  });

  it('o mês seguinte parte do repasse do mês recalculado, não do gravado', async () => {
    // Jan gravado com um repasse qualquer: o recálculo de Fev não pode partir dele
    const gravados = (await gravadosAntesDaCarga()).map((f) =>
      f.mes.mes === 1 ? { ...f, horas: { ...f.horas!, repasse: 9999 } } : f
    );
    const semTransicao = MESES.map((m) => ({ ...m, transicao: false }));
    const [jan, fev] = await recalcularCadeia(
      { motor: motor(gravados), legado: legado() },
      EMPRESA.id,
      semTransicao
    );

    for (const id of ['b1', 'b2']) {
      expect(doBanco(fev, id).horas.repasse_anterior).toBe(doBanco(jan, id).horas.repasse);
    }
  });

  it('refaz o mês da transição como a liberação: o padrão leva a diferença para o legado', async () => {
    const [, fev] = await recalcularCadeia({ motor: motor(), legado: legado() }, EMPRESA.id, MESES);

    expect(fev.motivo).toBe('transicao');
    const saldoTotal = fev.bancos.reduce((s, b: Record<string, any>) => s + b.horas.saldo_final, 0);
    expect(saldoTotal).toBe(1320);
    expect(doBanco(fev, 'b1').parametros.transicao).toBeDefined();
  });

  it('usa o fechamento do legado do mês da transição, mesmo com o legado fechado depois', async () => {
    const [, fev] = await recalcularCadeia(
      { motor: motor(), legado: legado([LEGADO_FEV, LEGADO_MAR]) },
      EMPRESA.id,
      MESES
    );

    const saldoTotal = fev.bancos.reduce((s, b: Record<string, any>) => s + b.horas.saldo_final, 0);
    expect(saldoTotal).toBe(1320);
  });

  it('recusa a transição sem fechamento do legado no mês dela', async () => {
    await expect(
      recalcularCadeia({ motor: motor(), legado: legado([LEGADO_MAR]) }, EMPRESA.id, MESES)
    ).rejects.toThrow('02/2026');
  });
});

describe('resultadoDoPayload', () => {
  it('devolve o fechamento no formato que o motor lê dos meses fechados', async () => {
    const [jan] = await recalcularCadeia(
      { motor: motor(), legado: legado() },
      EMPRESA.id,
      MESES.slice(0, 1)
    );
    const [b1] = resultadoDoPayload(jan).filter((r) => r.bancoId === 'b1');

    expect(b1).toMatchObject({ bancoId: 'b1', nome: 'Banco de Horas', mes: JAN, fechado: true });
    expect(b1.horas).toMatchObject({
      repasse: doBanco(jan, 'b1').horas.repasse,
      saldoFinal: doBanco(jan, 'b1').horas.saldo_final,
      requerimentos: 0,
    });
    expect(b1.tickets).toBeNull();
  });
});

describe('diferencas', () => {
  it('lista o campo que mudou e o banco que falta de um lado', async () => {
    const gravados = await gravadosAntesDaCarga();
    const jan = gravados.filter((f) => f.mes.mes === 1);
    const alterado = jan.map((f) =>
      f.bancoId === 'b1' ? { ...f, horas: { ...f.horas!, consumo: f.horas!.consumo + 30 } } : f
    );

    expect(diferencas(JAN, jan, alterado)).toEqual([
      expect.objectContaining({
        bancoId: 'b1',
        unidade: 'horas',
        campo: 'consumo',
        de: 600,
        para: 630,
      }),
    ]);
    expect(diferencas(JAN, jan, jan.slice(0, 1))).toEqual([
      expect.objectContaining({ bancoId: 'b2', campo: 'banco', de: 'gravado', para: 'ausente' }),
    ]);
  });

  it('ignora diferença de arredondamento abaixo de meio minuto', async () => {
    const jan = (await gravadosAntesDaCarga()).filter((f) => f.mes.mes === 1);
    const quase = jan.map((f) => ({
      ...f,
      horas: { ...f.horas!, repasse: f.horas!.repasse + 0.4 },
    }));
    expect(diferencas(JAN, jan, quase)).toEqual([]);
  });
});

describe('avaliarEmpresa', () => {
  it('inclui a empresa quando, sem a carga, o cálculo bate com o gravado', async () => {
    const deps = { motor: motor(await gravadosAntesDaCarga()), legado: legado() };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, CARGA);

    expect(r.situacao).toBe('incluida');
    expect(r.divergencias).toEqual([]);
    expect(r.payloads.map((p) => p.motivo)).toEqual(['retificacao', 'transicao']);
    expect(r.efeito).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          mes: JAN,
          bancoId: 'b1',
          campo: 'requerimentos',
          de: 120,
          para: 0,
        }),
        expect.objectContaining({
          mes: JAN,
          bancoId: 'b2',
          campo: 'requerimentos',
          de: 0,
          para: 120,
        }),
      ])
    );
  });

  it('deixa de fora, com o motivo, quando algo além da carga mudou desde o fechamento', async () => {
    // Um apontamento a mais no Aranda depois do fechamento (retroativo)
    const itens = [...ITENS, item('a3', 'G-OUTRO', 45)];
    const deps = { motor: motor(await gravadosAntesDaCarga(), itens), legado: legado() };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, CARGA);

    expect(r.situacao).toBe('divergente');
    expect(r.divergencias).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mes: JAN, bancoId: 'b1', campo: 'consumo', de: 600, para: 645 }),
      ])
    );
  });

  it('não inclui a empresa em que a carga não muda nada', async () => {
    // r1 já tinha banco gravado antes; a carga só tocou um requerimento que não está nesses meses
    const semEfeito = new Set(['outro']);
    const deps = { motor: motor(await gravadosAntesDaCarga(semEfeito)), legado: legado() };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, semEfeito);

    expect(r.situacao).toBe('sem_efeito');
    expect(r.efeito).toEqual([]);
  });

  it('registra o erro da empresa sem interromper as outras', async () => {
    const deps = { motor: motor(await gravadosAntesDaCarga()), legado: legado([]) };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, CARGA);

    expect(r.situacao).toBe('erro');
    expect(r.erro).toMatch(/legado/i);
    expect(r.payloads).toEqual([]);
  });
});

describe('gerarSql', () => {
  async function avaliacoes(): Promise<AvaliacaoEmpresa[]> {
    const incluida = await avaliarEmpresa(
      { motor: motor(await gravadosAntesDaCarga()), legado: legado() },
      EMPRESA,
      MESES,
      CARGA
    );
    const foraDaCarga: AvaliacaoEmpresa = {
      ...incluida,
      empresaId: '22222222-2222-2222-2222-222222222222',
      nome: 'FORA',
      situacao: 'divergente',
    };
    return [incluida, foraDaCarga];
  }

  it('grava numa transação só as empresas incluídas, conferindo antes as versões vigentes', async () => {
    const sql = gerarSql(await avaliacoes());

    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^COMMIT;/m);
    expect(sql).toContain("'f-jan-1'");
    expect(sql).toContain("'f-fev-2'");
    expect(sql).not.toContain('22222222-2222-2222-2222-222222222222');
    // Toda conferência vem antes da primeira gravação
    expect(sql.lastIndexOf('RAISE EXCEPTION')).toBeLessThan(
      sql.indexOf('bancos_horas_registrar_fechamento(')
    );
    expect(sql.match(/bancos_horas_registrar_fechamento\(/g)).toHaveLength(2);
  });

  it('a transição é gravada com a marca da liberação, só para a empresa e só nela', async () => {
    const sql = gerarSql(await avaliacoes());
    const liga = sql.indexOf(`set_config('app.liberacao', '${EMPRESA.id}', true)`);
    const desliga = sql.indexOf(`set_config('app.liberacao', '', true)`);
    const gravacoes = [...sql.matchAll(/bancos_horas_registrar_fechamento\(/g)].map(
      (m) => m.index!
    );

    expect(liga).toBeGreaterThan(gravacoes[0]); // Jan (retificação) fica fora da marca
    expect(gravacoes[1]).toBeGreaterThan(liga);
    expect(desliga).toBeGreaterThan(gravacoes[1]);
    expect(sql).toContain('"motivo":"transicao"');
    expect(sql).toContain('"motivo":"retificacao"');
  });

  it('o JSON de cada fechamento vai entre cifrões e lê de volta igual', async () => {
    const [incluida] = await avaliacoes();
    const sql = gerarSql([incluida]);
    const jsons = [...sql.matchAll(/\$fechamento\$(.*?)\$fechamento\$::jsonb/gs)].map((m) =>
      JSON.parse(m[1])
    );

    expect(jsons).toEqual(incluida.payloads);
  });

  it('sem empresa incluída, não grava nada', () => {
    const sql = gerarSql([]);
    expect(sql).not.toContain('bancos_horas_registrar_fechamento(');
    expect(sql).not.toMatch(/^BEGIN;/m);
  });
});

describe('gerarRelatorio', () => {
  it('uma linha por diferença, com a situação da empresa e horas em hh:mm', async () => {
    const r = await avaliarEmpresa(
      { motor: motor(await gravadosAntesDaCarga()), legado: legado() },
      EMPRESA,
      MESES,
      CARGA
    );
    const linhas = gerarRelatorio([r]).trim().split('\r\n');

    expect(linhas[0]).toBe('empresa;situacao;tipo;mes;banco;unidade;campo;gravado;recalculado');
    expect(linhas).toContain(
      'ACME;incluida;efeito da carga;01/2026;Banco de Horas (Comex);horas;requerimentos;00:00;02:00'
    );
  });

  it('empresa com erro ou sem efeito também aparece', () => {
    const base = { empresaId: 'x', meses: MESES, payloads: [], efeito: [], divergencias: [] };
    const linhas = gerarRelatorio([
      { ...base, nome: 'SEM', situacao: 'sem_efeito' },
      { ...base, nome: 'ERR', situacao: 'erro', erro: 'falhou; de novo' },
    ]).split('\r\n');

    expect(linhas).toContain('SEM;sem_efeito;;;;;;;');
    expect(linhas).toContain('ERR;erro;falhou, de novo;;;;;;');
  });
});

// ---------------------------------------------------------------------------
// Reajustes do legado movidos do Banco padrão (b1) para o banco por solução (b2)
// (migration 20261221000002). j1: entrada de 3h em Jan, hoje no Comex.
// ---------------------------------------------------------------------------

const REAJUSTES: ReajusteBanco[] = [
  { id: 'j1', bancoId: 'b2', mes: 1, ano: 2026, tipo: 'entrada', minutos: 180, tickets: 0 },
];
/** Antes da migration, j1 estava no padrão */
const ANTES_DA_MUDANCA = { reajustesNoBanco: new Map([['j1', 'b1']]) };

function motorComReajustes(gravados: ResultadoBancoMes[] = []): RepositorioFechamento {
  return {
    ...motor(gravados),
    reajustes: vi.fn(async (ids: string[], de: MesAno, ate: MesAno) =>
      REAJUSTES.filter(
        (r) =>
          ids.includes(r.bancoId) &&
          r.ano * 12 + r.mes >= de.ano * 12 + de.mes &&
          r.ano * 12 + r.mes <= ate.ano * 12 + ate.mes
      )
    ),
  };
}

/** Os fechamentos como estavam gravados antes da mudança (j1 no padrão) */
async function gravadosAntesDaMudanca(): Promise<ResultadoBancoMes[]> {
  const payloads = await recalcularCadeia(
    { motor: motorComReajustes(), legado: legado() },
    EMPRESA.id,
    MESES,
    ANTES_DA_MUDANCA
  );
  return payloads.flatMap(resultadoDoPayload);
}

describe('reajustes movidos de banco', () => {
  it('recalcularCadeia conta o reajuste no banco de hoje e, no cenário antes, no banco de antes', async () => {
    const deps = { motor: motorComReajustes(), legado: legado() };
    const [depois] = await recalcularCadeia(deps, EMPRESA.id, MESES.slice(0, 1));
    const [antes] = await recalcularCadeia(deps, EMPRESA.id, MESES.slice(0, 1), ANTES_DA_MUDANCA);

    expect(doBanco(depois, 'b2').horas.reajustes).toBe(180);
    expect(doBanco(depois, 'b1').horas.reajustes).toBe(0);
    expect(doBanco(antes, 'b1').horas.reajustes).toBe(180);
    expect(doBanco(antes, 'b2').horas.reajustes).toBe(0);
  });

  it('o banco de antes recebe o reajuste mesmo quando o motor pede só os reajustes dele', async () => {
    const m = motorComReajustes();
    const repo = { motor: m, legado: legado() };
    await recalcularCadeia(repo, EMPRESA.id, MESES.slice(0, 1), ANTES_DA_MUDANCA);

    // A consulta vai a todos os bancos da empresa, e o filtro pelo banco pedido vem depois
    for (const [ids] of vi.mocked(m.reajustes).mock.calls) {
      expect(ids).toEqual(expect.arrayContaining(['b1', 'b2']));
    }
  });

  it('avaliarEmpresa inclui a empresa quando o cenário antes bate com o gravado', async () => {
    const deps = { motor: motorComReajustes(await gravadosAntesDaMudanca()), legado: legado() };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, ANTES_DA_MUDANCA);

    expect(r.situacao).toBe('incluida');
    expect(r.divergencias).toEqual([]);
    expect(r.efeito).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mes: JAN, bancoId: 'b1', campo: 'reajustes', de: 180, para: 0 }),
        expect.objectContaining({ mes: JAN, bancoId: 'b2', campo: 'reajustes', de: 0, para: 180 }),
      ])
    );
  });

  it('a transição continua com o total do legado: o reajuste só muda a divisão entre os bancos', async () => {
    const deps = { motor: motorComReajustes(await gravadosAntesDaMudanca()), legado: legado() };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, ANTES_DA_MUDANCA);
    const fev = r.payloads[1];

    expect(fev.motivo).toBe('transicao');
    const total = fev.bancos.reduce((s, b: Record<string, any>) => s + b.horas.saldo_final, 0);
    expect(total).toBe(1320);
  });

  it('gerarSql grava com o motivo informado', async () => {
    const deps = { motor: motorComReajustes(await gravadosAntesDaMudanca()), legado: legado() };
    const r = await avaliarEmpresa(deps, EMPRESA, MESES, ANTES_DA_MUDANCA);
    const sql = gerarSql([r], { motivo: 'Reajustes do legado no banco por solução' });

    expect(sql).toContain(
      "set_config('app.motivo', 'Reajustes do legado no banco por solução', true)"
    );
    expect(sql).not.toContain(MOTIVO_RECALCULO);
  });
});

describe('reajustes novos (acerto com o legado)', () => {
  /** j1 é um reajuste gravado depois dos fechamentos: no cenário antes, ele não existia */
  const SEM_O_ACERTO = { semReajustes: new Set(['j1']) };

  it('recalcularCadeia ignora, no cenário antes, os reajustes pedidos', async () => {
    const deps = { motor: motorComReajustes(), legado: legado() };
    const [depois] = await recalcularCadeia(deps, EMPRESA.id, MESES.slice(0, 1));
    const [antes] = await recalcularCadeia(deps, EMPRESA.id, MESES.slice(0, 1), SEM_O_ACERTO);

    expect(doBanco(depois, 'b2').horas.reajustes).toBe(180);
    expect(doBanco(antes, 'b2').horas.reajustes).toBe(0);
  });

  it('avaliarEmpresa inclui a empresa quando o gravado é o cálculo sem os reajustes novos', async () => {
    const gravados = (
      await recalcularCadeia(
        { motor: motorComReajustes(), legado: legado() },
        EMPRESA.id,
        MESES,
        SEM_O_ACERTO
      )
    ).flatMap(resultadoDoPayload);
    const r = await avaliarEmpresa(
      { motor: motorComReajustes(gravados), legado: legado() },
      EMPRESA,
      MESES,
      SEM_O_ACERTO
    );

    expect(r.situacao).toBe('incluida');
    expect(r.efeito).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mes: JAN, bancoId: 'b2', campo: 'reajustes', de: 0, para: 180 }),
      ])
    );
  });
});

describe('incluirDivergentes', () => {
  async function divergente(): Promise<AvaliacaoEmpresa> {
    const itens = [...ITENS, item('a3', 'G-OUTRO', 45)];
    return avaliarEmpresa(
      { motor: motor(await gravadosAntesDaCarga(), itens), legado: legado() },
      EMPRESA,
      MESES,
      CARGA
    );
  }

  it('inclui a divergente aprovada pelo nome, mantendo as divergências no relatório', async () => {
    const d = await divergente();
    const { avaliacoes, naoEncontradas } = incluirDivergentes([d], ['ACME']);

    expect(naoEncontradas).toEqual([]);
    expect(avaliacoes[0].situacao).toBe('incluida_divergente');
    expect(gerarSql(avaliacoes).match(/bancos_horas_registrar_fechamento\(/g)).toHaveLength(2);

    const linhas = gerarRelatorio(avaliacoes).split('\r\n');
    expect(linhas.some((l) => l.startsWith('ACME;incluida_divergente;mudou sem a carga;'))).toBe(
      true
    );
    expect(
      linhas.some((l) => l.startsWith('ACME;incluida_divergente;recalculado (gravado → novo);'))
    ).toBe(true);
  });

  it('só mexe em divergente: incluída, sem efeito e erro continuam como estão', async () => {
    const incluida = await avaliarEmpresa(
      { motor: motor(await gravadosAntesDaCarga()), legado: legado() },
      EMPRESA,
      MESES,
      CARGA
    );
    const erro: AvaliacaoEmpresa = { ...incluida, nome: 'ERR', situacao: 'erro', payloads: [] };
    const { avaliacoes, naoEncontradas } = incluirDivergentes([incluida, erro], ['ACME', 'ERR']);

    expect(avaliacoes.map((a) => a.situacao)).toEqual(['incluida', 'erro']);
    expect(naoEncontradas).toEqual(['ACME', 'ERR']);
  });

  it('divergente aprovada sem nada a mudar não vai para o SQL (já foi gravada)', async () => {
    const d = { ...(await divergente()), efeito: [] };
    const { avaliacoes } = incluirDivergentes([d], ['ACME']);

    expect(avaliacoes[0].situacao).toBe('divergente');
    expect(gerarSql(avaliacoes)).not.toContain('bancos_horas_registrar_fechamento(');
  });

  it('avisa o nome que não é de nenhuma divergente (erro de digitação)', async () => {
    const { naoEncontradas } = incluirDivergentes([await divergente()], ['ACME', 'ACM']);
    expect(naoEncontradas).toEqual(['ACM']);
  });
});
