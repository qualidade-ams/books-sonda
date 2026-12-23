import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { criarSupabaseFake, tem, type Chamada, type Consulta } from '../../__tests__/helpers/supabaseFake';
import { criarPoolFake } from '../../__tests__/helpers/poolFake';

const estado = vi.hoisted(() => {
  process.env.SUPABASE_URL = 'http://supabase.teste';
  process.env.SUPABASE_SERVICE_KEY = 'chave-de-teste';
  return { cliente: null as any };
});

vi.mock('dotenv', () => ({ default: { config: () => ({}) } }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (tabela: string) => estado.cliente.from(tabela) }),
}));

import { atualizarRespostasPendentes } from '../incrementalSyncPesquisasService';

/** Pendente sem resposta no Supabase */
function pendente(i: number) {
  return { id: `id-${i}`, nro_caso: String(9000000 + i), cliente: 'c', empresa: 'e' };
}

describe('atualizarRespostasPendentes', () => {
  let consultas: Consulta[];
  let pendentes: ReturnType<typeof pendente>[];

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    pendentes = [];
    const fake = criarSupabaseFake((tabela, chamadas: Chamada[]) => {
      if (tabela !== 'pesquisas_satisfacao') return null;
      if (chamadas.some(([m]) => m === 'update')) return { data: null, error: null };
      const range = chamadas.find(([m]) => m === 'range')?.[1] as [number, number] | undefined;
      const [de, ate] = range ?? [0, 999];
      return { data: pendentes.slice(de, Math.min(ate, 999 + de) + 1), error: null };
    });
    estado.cliente = fake.cliente;
    consultas = fake.consultas;
  });

  afterEach(() => vi.restoreAllMocks());

  const buscas = () =>
    consultas.filter((c) => c.tabela === 'pesquisas_satisfacao' && c.chamadas.some(([m]) => m === 'select'));
  const updates = () =>
    consultas
      .filter((c) => c.chamadas.some(([m]) => m === 'update'))
      .map((c) => ({
        dados: c.chamadas.find(([m]) => m === 'update')![1][0],
        id: c.chamadas.find(([m]) => m === 'eq')![1][1],
      }));

  it('confere só as pendentes sem data de resposta e grava a resposta que o SQL Server tem', async () => {
    pendentes = [{ id: 'id-9000001', nro_caso: '9000001', cliente: 'c', empresa: 'e' }];
    const { pool } = criarPoolFake(() => [
      { Nro_Caso: '9000001', Data_Resposta: new Date('2026-10-22T12:27:28.057'), Resposta: 'Muito Satisfeito', Comentario_Pesquisa: null },
    ]);

    const r = await atualizarRespostasPendentes(pool);

    const filtros = buscas()[0].chamadas;
    expect(tem(filtros, 'is', 'data_resposta', null)).toBe(true);
    expect(filtros.some(([m]) => m === 'or')).toBe(false);
    expect(tem(filtros, 'eq', 'status', 'pendente')).toBe(true);
    expect(tem(filtros, 'eq', 'origem', 'sql_server')).toBe(true);
    expect(r.atualizados).toBe(1);
    expect(updates()).toEqual([
      { id: 'id-9000001', dados: { data_resposta: '2026-10-22T12:27:28', resposta: 'Muito Satisfeito', comentario_pesquisa: null } },
    ]);
  });

  it('busca as pendentes em páginas de 1.000, ordenadas por id, até acabar', async () => {
    pendentes = Array.from({ length: 2500 }, (_, i) => pendente(i));
    const { pool } = criarPoolFake(() => []);

    const r = await atualizarRespostasPendentes(pool);

    expect(buscas().map((c) => c.chamadas.find(([m]) => m === 'range')![1])).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(buscas().every((c) => tem(c.chamadas, 'order', 'id'))).toBe(true);
    expect(r.total_verificados).toBe(2500);
  });

  it('atualiza a resposta de pendente que estava além das primeiras 1.000', async () => {
    pendentes = Array.from({ length: 1500 }, (_, i) => pendente(i));
    const alvo = pendentes[1200];
    const { pool, queries } = criarPoolFake((q) =>
      q.includes(`'${alvo.nro_caso}'`)
        ? [{ Nro_Caso: alvo.nro_caso, Data_Resposta: new Date('2026-10-01T10:00:00'), Resposta: 'Satisfeito', Comentario_Pesquisa: 'ok' }]
        : []
    );

    const r = await atualizarRespostasPendentes(pool);

    expect(queries).toHaveLength(15); // 1.500 casos em lotes de 100
    expect(r.atualizados).toBe(1);
    expect(updates()).toEqual([
      { id: alvo.id, dados: { data_resposta: '2026-10-01T10:00:00', resposta: 'Satisfeito', comentario_pesquisa: 'ok' } },
    ]);
  });
});
