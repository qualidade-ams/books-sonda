import { describe, it, expect } from 'vitest';
import { criarSupabaseFake, tem, chamadasDe, type Chamada } from '../../__tests__/helpers/supabaseFake';
import { criarPoolFake } from '../../__tests__/helpers/poolFake';
import {
  SQL_CHAMADOS_CANCELADOS,
  removerApontamentosDeChamadosCancelados,
} from '../apontamentosChamadosCanceladosService';

// Chamados da AJINOMOTO cancelados em 23/12/2026: o Aranda tirou as tarefas do
// AMSapontamento, mas não as gravou em AMSTarefas_Eliminadas
const TAREFA_A = { id: 'id-a', id_externo: 'AMSapontamento|9876913|TK-9883870', nro_chamado: '9876913', nro_tarefa: 'TK-9883870' };
const TAREFA_B = { id: 'id-b', id_externo: 'AMSapontamento|9910868|TK-9911400', nro_chamado: '9910868', nro_tarefa: 'TK-9911400' };

interface Cenario {
  cancelados?: string[];
  noSupabase?: (typeof TAREFA_A)[];
  aindaNoAranda?: { Nro_Chamado: string; Nro_Tarefa: string }[];
  emFechamento?: string[];
  emRetroativo?: string[];
  erroAoApagar?: boolean;
}

function montar(c: Cenario) {
  const { pool, queries, entradas } = criarPoolFake((q) => {
    if (q === SQL_CHAMADOS_CANCELADOS) return (c.cancelados ?? []).map((n) => ({ Nro_Chamado: n }));
    if (/FROM\s+AMSapontamento\b/.test(q)) return c.aindaNoAranda ?? [];
    return [];
  });
  const fake = criarSupabaseFake((tabela, chamadas: Chamada[]) => {
    const metodos = chamadas.map(([m]) => m);
    if (tabela === 'apontamentos_aranda' && metodos.includes('delete')) {
      return c.erroAoApagar ? { data: null, error: { message: 'falha simulada' } } : { data: null, error: null };
    }
    if (tabela === 'apontamentos_aranda') {
      const lote = (chamadas.find(([m, a]) => m === 'in' && a[0] === 'nro_chamado')?.[1][1] ?? []) as string[];
      return { data: (c.noSupabase ?? []).filter((t) => lote.includes(t.nro_chamado)), error: null };
    }
    if (tabela === 'bancos_horas_fechamento_itens') {
      return { data: (c.emFechamento ?? []).map((item_id) => ({ item_id })), error: null };
    }
    if (tabela === 'bancos_horas_retroativos_itens') {
      return { data: (c.emRetroativo ?? []).map((item_id) => ({ item_id })), error: null };
    }
    return null;
  });
  return { pool, queries, entradas, supabase: fake.cliente, consultas: fake.consultas };
}

describe('removerApontamentosDeChamadosCancelados', () => {
  it('lê os chamados cancelados em AMSticketsabertos', () => {
    expect(SQL_CHAMADOS_CANCELADOS).toContain('FROM AMSticketsabertos');
    expect(SQL_CHAMADOS_CANCELADOS).toContain("Status = 'Cancelled'");
    expect(SQL_CHAMADOS_CANCELADOS).toContain('LTRIM(RTRIM(Nro_Solicitacao))');
  });

  it('apaga do Supabase as tarefas de chamado cancelado que sumiram do AMSapontamento', async () => {
    const m = montar({ cancelados: ['9876913', '9910868', '9000001'], noSupabase: [TAREFA_A, TAREFA_B] });

    const r = await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    expect(r).toMatchObject({ total_deletados: 2, preservados: 0, erros: 0 });
    expect(r.ids_externos_deletados).toEqual([TAREFA_A.id_externo, TAREFA_B.id_externo]);
    const deletes = m.consultas.filter((c) => c.tabela === 'apontamentos_aranda' && c.chamadas.some(([mt]) => mt === 'delete'));
    expect(deletes).toHaveLength(1);
    expect(tem(deletes[0].chamadas, 'in', 'id', ['id-a', 'id-b'])).toBe(true);
    expect(tem(deletes[0].chamadas, 'eq', 'origem', 'sql_server')).toBe(true);
  });

  it('procura no Supabase só tarefas de origem sql_server dos chamados cancelados', async () => {
    const m = montar({ cancelados: ['9876913'], noSupabase: [TAREFA_A] });

    await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    const selects = m.consultas.filter((c) => c.tabela === 'apontamentos_aranda' && !c.chamadas.some(([mt]) => mt === 'delete'));
    expect(tem(selects[0].chamadas, 'eq', 'origem', 'sql_server')).toBe(true);
    expect(tem(selects[0].chamadas, 'in', 'nro_chamado', ['9876913'])).toBe(true);
  });

  it('mantém a tarefa que ainda está no AMSapontamento, mesmo com o chamado cancelado', async () => {
    const m = montar({
      cancelados: ['9876913', '9910868'],
      noSupabase: [TAREFA_A, TAREFA_B],
      aindaNoAranda: [{ Nro_Chamado: ' 9910868 ', Nro_Tarefa: 'TK-9911400 ' }],
    });

    const r = await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    expect(r.ids_externos_deletados).toEqual([TAREFA_A.id_externo]);
    const deletes = chamadasDe(m.consultas, 'apontamentos_aranda', 'in').filter(([col]) => col === 'id');
    expect(deletes).toEqual([['id', ['id-a']]]);
  });

  it('confere no AMSapontamento só os chamados que têm tarefa no Supabase, por parâmetro', async () => {
    const m = montar({ cancelados: ['9876913', '9000001'], noSupabase: [TAREFA_A] });

    await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    const consultaAranda = m.queries.filter((q) => /FROM\s+AMSapontamento\b/.test(q));
    expect(consultaAranda).toHaveLength(1);
    expect(consultaAranda[0]).toContain('LTRIM(RTRIM(Nro_Chamado)) IN (@chamado0)');
    expect(m.entradas.map(([nome, , valor]) => [nome, valor])).toEqual([['chamado0', '9876913']]);
  });

  it('não apaga a tarefa que já está em fechamento ou retroativo e avisa no detalhe', async () => {
    const m = montar({
      cancelados: ['9876913', '9910868'],
      noSupabase: [TAREFA_A, TAREFA_B],
      emFechamento: ['id-a'],
      emRetroativo: ['id-b'],
    });

    const r = await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    expect(r).toMatchObject({ total_deletados: 0, preservados: 2 });
    expect(chamadasDe(m.consultas, 'apontamentos_aranda', 'delete')).toHaveLength(0);
    expect(tem(m.consultas.find((c) => c.tabela === 'bancos_horas_fechamento_itens')!.chamadas, 'eq', 'tipo', 'apontamento')).toBe(true);
    expect(tem(m.consultas.find((c) => c.tabela === 'bancos_horas_retroativos_itens')!.chamadas, 'in', 'item_id', ['id-a', 'id-b'])).toBe(true);
    expect(r.detalhes.join(' ')).toContain(TAREFA_A.id_externo);
    expect(r.detalhes.join(' ')).toContain(TAREFA_B.id_externo);
  });

  it('sem chamado cancelado, não consulta o Supabase', async () => {
    const m = montar({ cancelados: [] });

    const r = await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    expect(r.total_deletados).toBe(0);
    expect(m.consultas).toHaveLength(0);
  });

  it('sem tarefa dos cancelados no Supabase, não consulta o AMSapontamento nem apaga', async () => {
    const m = montar({ cancelados: ['9876913'], noSupabase: [] });

    await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    expect(m.queries.some((q) => /FROM\s+AMSapontamento\b/.test(q))).toBe(false);
    expect(chamadasDe(m.consultas, 'apontamentos_aranda', 'delete')).toHaveLength(0);
  });

  it('busca os chamados cancelados no Supabase em lotes de 100', async () => {
    const cancelados = Array.from({ length: 150 }, (_, i) => String(9000000 + i));
    const m = montar({ cancelados });

    await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    const lotes = chamadasDe(m.consultas, 'apontamentos_aranda', 'in').map(([, valores]) => valores.length);
    expect(lotes).toEqual([100, 50]);
  });

  it('conta o erro ao apagar sem lançar exceção', async () => {
    const m = montar({ cancelados: ['9876913'], noSupabase: [TAREFA_A], erroAoApagar: true });

    const r = await removerApontamentosDeChamadosCancelados(m.pool, m.supabase);

    expect(r).toMatchObject({ total_deletados: 0, erros: 1 });
    expect(r.ids_externos_deletados).toEqual([]);
  });
});
