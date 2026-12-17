/**
 * Agendamento de disparo: sem lista de clientes, o serviço agenda para os clientes ativos que
 * recebem Book. Antes a tela tirava os clientes de `empresa.clientes`, campo que a lista
 * compartilhada nunca trouxe, e o agendamento parava sem avisar (achado na Fase 7, C1).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';
import { FINALIDADES_BOOK } from '@/types/clientBooksTypes';

// Algum módulo importado toca o cliente ao carregar: até o teste montar o gravador, um vazio
const estado = vi.hoisted(() => ({ gravador: null as any }));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return (
      estado.gravador ?? {
        auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      }
    );
  },
}));
let gravador: SupabaseGravador;
vi.mock('../auditService', () => ({ auditService: { registrarLog: vi.fn() } }));

import { booksDisparoService } from '../booksDisparoService';

const DATA = new Date('2026-12-20T12:00:00Z');
const consultas = (tabela: string) => gravador.consultas.filter((c) => c.tabela === tabela);
const inserido = () =>
  consultas('historico_disparos').flatMap((c) =>
    c.chamadas.filter(([m]) => m === 'insert').map(([, a]) => a[0] as any[])
  );

describe('booksDisparoService.agendarDisparo', () => {
  beforeEach(() => {
    gravador = criarSupabaseGravador({ clientes: [{ id: 'c1' }, { id: 'c2' }] });
    estado.gravador = gravador;
    (gravador as any).auth = { getSession: async () => ({ data: { session: null } }) };
  });

  it('sem clientes informados, agenda para os clientes ativos que recebem Book', async () => {
    await booksDisparoService.agendarDisparo({ empresaId: 'e1', dataAgendamento: DATA });

    const [busca] = consultas('clientes');
    expect(busca.chamadas).toContainEqual(['eq', ['empresa_id', 'e1']]);
    expect(busca.chamadas).toContainEqual(['eq', ['status', 'ativo']]);
    expect(busca.chamadas).toContainEqual(['in', ['finalidade_envio', FINALIDADES_BOOK]]);
    expect(inserido()[0].map((l) => l.cliente_id)).toEqual(['c1', 'c2']);
    expect(inserido()[0][0]).toMatchObject({ empresa_id: 'e1', status: 'agendado' });
  });

  it('empresa sem cliente ativo: avisa e não agenda', async () => {
    gravador.respostas.clientes = [];

    await expect(
      booksDisparoService.agendarDisparo({ empresaId: 'e1', dataAgendamento: DATA })
    ).rejects.toThrow('Nenhum cliente ativo');
    expect(inserido()).toEqual([]);
  });

  it('com clientes informados, usa os informados', async () => {
    await booksDisparoService.agendarDisparo({
      empresaId: 'e1',
      clienteIds: ['c9'],
      dataAgendamento: DATA,
    });

    expect(consultas('clientes')).toEqual([]);
    expect(inserido()[0].map((l) => l.cliente_id)).toEqual(['c9']);
  });
});
