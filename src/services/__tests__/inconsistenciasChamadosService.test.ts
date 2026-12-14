import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { InconsistenciaChamado } from '@/types/inconsistenciasChamados';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(),
    auth: { getUser: vi.fn() },
  },
}));

import { supabase } from '@/integrations/supabase/client';
import {
  contarEstatisticas,
  inconsistenciasChamadosService,
} from '../inconsistenciasChamadosService';

function criarInconsistencia(
  overrides: Partial<InconsistenciaChamado> = {}
): InconsistenciaChamado {
  return {
    id: 'inc-1',
    origem: 'tickets',
    nro_chamado: 'RF 123',
    nro_tarefa: null,
    data_abertura: '2026-09-01T10:00:00Z',
    data_atividade: '2026-09-01T10:00:00Z',
    data_sistema: null,
    tempo_gasto_horas: null,
    tempo_gasto_minutos: null,
    empresa: 'EMPA',
    analista: 'Analista Teste',
    tipo_chamado: 'RF',
    item_configuracao: null,
    cod_resolucao: null,
    tipo_inconsistencia: 'sem_atualizacao',
    descricao_inconsistencia: 'Descrição',
    ...overrides,
  };
}

describe('inconsistenciasChamadosService.buscarEnviosPorInconsistencia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna objeto vazio sem consultar o banco quando não há ids', async () => {
    const resultado = await inconsistenciasChamadosService.buscarEnviosPorInconsistencia([]);

    expect(resultado).toEqual({});
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('agrupa os envios por inconsistência, do mais recente para o mais antigo', async () => {
    const inMock = vi.fn().mockResolvedValue({
      data: [
        {
          inconsistencia_id: 'inc-1',
          email_analista: 'a@x.com',
          email_cc: null,
          data_envio: '2026-09-10T12:00:00Z',
        },
        {
          inconsistencia_id: 'inc-2',
          email_analista: 'b@x.com',
          email_cc: 'c@x.com',
          data_envio: '2026-09-11T12:00:00Z',
        },
        {
          inconsistencia_id: 'inc-1',
          email_analista: 'a@x.com, d@x.com',
          email_cc: null,
          data_envio: '2026-09-15T12:00:00Z',
        },
      ],
      error: null,
    });
    const selectMock = vi.fn().mockReturnValue({ in: inMock });
    (supabase.from as any).mockReturnValue({ select: selectMock });

    const resultado = await inconsistenciasChamadosService.buscarEnviosPorInconsistencia([
      'inc-1',
      'inc-2',
    ]);

    expect(supabase.from).toHaveBeenCalledWith('historico_inconsistencias_chamados');
    expect(inMock).toHaveBeenCalledWith('inconsistencia_id', ['inc-1', 'inc-2']);
    expect(resultado['inc-1']).toEqual([
      { email_para: 'a@x.com, d@x.com', email_cc: null, data_envio: '2026-09-15T12:00:00Z' },
      { email_para: 'a@x.com', email_cc: null, data_envio: '2026-09-10T12:00:00Z' },
    ]);
    expect(resultado['inc-2']).toEqual([
      { email_para: 'b@x.com', email_cc: 'c@x.com', data_envio: '2026-09-11T12:00:00Z' },
    ]);
  });

  it('propaga o erro do banco', async () => {
    const inMock = vi.fn().mockResolvedValue({ data: null, error: { message: 'falhou' } });
    (supabase.from as any).mockReturnValue({ select: vi.fn().mockReturnValue({ in: inMock }) });

    await expect(
      inconsistenciasChamadosService.buscarEnviosPorInconsistencia(['inc-1'])
    ).rejects.toEqual({ message: 'falhou' });
  });
});

describe('inconsistenciasChamadosService.enviarNotificacao', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function prepararMocks() {
    (supabase.auth.getUser as any).mockResolvedValue({
      data: { user: { id: 'user-1', email: 'user@x.com' } },
    });
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as any).mockImplementation((tabela: string) => {
      if (tabela === 'profiles') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: { full_name: 'Usuário' } }),
            }),
          }),
        };
      }
      return { insert: insertMock };
    });
    return insertMock;
  }

  it('grava o id da inconsistência, todos os destinatários e o CC', async () => {
    const insertMock = prepararMocks();

    await inconsistenciasChamadosService.enviarNotificacao({
      inconsistencias: [
        criarInconsistencia({ id: 'inc-1' }),
        criarInconsistencia({ id: 'inc-2', nro_chamado: 'RF 456' }),
      ],
      mes_referencia: 9,
      ano_referencia: 2026,
      email_analista: 'a@x.com, b@x.com',
      email_cc: 'c@x.com',
    });

    expect(insertMock).toHaveBeenCalledTimes(1);
    const registros = insertMock.mock.calls[0][0];
    expect(registros).toHaveLength(2);
    expect(registros[0]).toMatchObject({
      inconsistencia_id: 'inc-1',
      email_analista: 'a@x.com, b@x.com',
      email_cc: 'c@x.com',
      mes_referencia: 9,
      ano_referencia: 2026,
      data_sistema: null,
    });
    expect(registros[1].inconsistencia_id).toBe('inc-2');
  });

  it('usa o mês atual como mes_referencia quando não informado', async () => {
    const insertMock = prepararMocks();

    await inconsistenciasChamadosService.enviarNotificacao({
      inconsistencias: [criarInconsistencia()],
      ano_referencia: 2026,
      email_analista: 'a@x.com',
    });

    const registros = insertMock.mock.calls[0][0];
    expect(registros[0].mes_referencia).toBe(new Date().getMonth() + 1);
    expect(registros[0].email_cc).toBeNull();
  });

  it('lança erro quando a gravação falha', async () => {
    const insertMock = prepararMocks();
    insertMock.mockResolvedValue({ error: { message: 'violou constraint' } });

    await expect(
      inconsistenciasChamadosService.enviarNotificacao({
        inconsistencias: [criarInconsistencia()],
        ano_referencia: 2026,
        email_analista: 'a@x.com',
      })
    ).rejects.toEqual({ message: 'violou constraint' });
  });
});

describe('contarEstatisticas', () => {
  it('conta o total, por tipo e por origem da lista recebida', () => {
    const estatisticas = contarEstatisticas([
      criarInconsistencia({ id: '1', tipo_inconsistencia: 'ic_999999', origem: 'tickets' }),
      criarInconsistencia({ id: '2', tipo_inconsistencia: 'ic_999999', origem: 'apontamentos' }),
      criarInconsistencia({ id: '3', tipo_inconsistencia: 'mes_diferente', origem: 'tickets' }),
    ]);

    expect(estatisticas.total).toBe(3);
    expect(estatisticas.por_tipo.ic_999999).toBe(2);
    expect(estatisticas.por_tipo.mes_diferente).toBe(1);
    expect(estatisticas.por_origem).toEqual({ apontamentos: 1, tickets: 2 });
  });

  it('lista vazia: tudo zerado', () => {
    expect(contarEstatisticas([])).toEqual({
      total: 0,
      por_tipo: {
        mes_diferente: 0,
        tempo_excessivo: 0,
        ic_999999: 0,
        sem_atualizacao: 0,
        troca_codigo_resolucao: 0,
        validacao_solucao: 0,
        ic_inativo: 0,
      },
      por_origem: { apontamentos: 0, tickets: 0 },
    });
  });
});

describe('inconsistenciasChamadosService.buscarEstatisticas', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('conta a troca de código de resolução por tipo e por origem', async () => {
    vi.spyOn(inconsistenciasChamadosService, 'buscarInconsistencias').mockResolvedValue([
      criarInconsistencia({ id: '1', tipo_inconsistencia: 'troca_codigo_resolucao' }),
      criarInconsistencia({ id: '2', tipo_inconsistencia: 'troca_codigo_resolucao' }),
      criarInconsistencia({ id: '3', tipo_inconsistencia: 'sem_atualizacao' }),
    ]);

    const estatisticas = await inconsistenciasChamadosService.buscarEstatisticas();

    expect(estatisticas.total).toBe(3);
    expect(estatisticas.por_tipo.troca_codigo_resolucao).toBe(2);
    expect(estatisticas.por_tipo.sem_atualizacao).toBe(1);
    expect(estatisticas.por_origem.tickets).toBe(3);
  });

  it('conta a validação do campo Solução por tipo, começando em zero', async () => {
    vi.spyOn(inconsistenciasChamadosService, 'buscarInconsistencias').mockResolvedValue([
      criarInconsistencia({ id: '1', tipo_inconsistencia: 'validacao_solucao' }),
      criarInconsistencia({ id: '2', tipo_inconsistencia: 'sem_atualizacao' }),
    ]);

    const estatisticas = await inconsistenciasChamadosService.buscarEstatisticas();

    expect(estatisticas.por_tipo.validacao_solucao).toBe(1);

    vi.spyOn(inconsistenciasChamadosService, 'buscarInconsistencias').mockResolvedValue([]);
    const vazias = await inconsistenciasChamadosService.buscarEstatisticas();
    expect(vazias.por_tipo.validacao_solucao).toBe(0);
  });

  it('conta o IC inativo por tipo, começando em zero', async () => {
    vi.spyOn(inconsistenciasChamadosService, 'buscarInconsistencias').mockResolvedValue([
      criarInconsistencia({ id: '1', tipo_inconsistencia: 'ic_inativo' }),
      criarInconsistencia({ id: '2', tipo_inconsistencia: 'ic_inativo' }),
    ]);
    expect((await inconsistenciasChamadosService.buscarEstatisticas()).por_tipo.ic_inativo).toBe(2);

    vi.spyOn(inconsistenciasChamadosService, 'buscarInconsistencias').mockResolvedValue([]);
    expect((await inconsistenciasChamadosService.buscarEstatisticas()).por_tipo.ic_inativo).toBe(0);
  });
});

describe('inconsistenciasChamadosService.buscarTarefasAntesDaTroca', () => {
  function mockConsulta(resultado: { data: any; error: any }) {
    const orderMock = vi.fn().mockResolvedValue(resultado);
    const ltMock = vi.fn().mockReturnValue({ order: orderMock });
    const eqMock = vi.fn().mockReturnValue({ lt: ltMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    (supabase.from as any).mockReturnValue({ select: selectMock });
    return { selectMock, eqMock, ltMock, orderMock };
  }

  const troca = criarInconsistencia({
    tipo_inconsistencia: 'troca_codigo_resolucao',
    nro_chamado: 'RF 9420236',
    data_atividade: '2026-10-02T14:30:00Z',
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('busca as tarefas do chamado (sem prefixo) lançadas antes da troca, em ordem de data_sistema', async () => {
    const { eqMock, ltMock, orderMock } = mockConsulta({ data: [], error: null });

    await inconsistenciasChamadosService.buscarTarefasAntesDaTroca(troca);

    expect(supabase.from).toHaveBeenCalledWith('apontamentos_aranda');
    expect(eqMock).toHaveBeenCalledWith('nro_chamado', '9420236');
    expect(ltMock).toHaveBeenCalledWith('data_sistema', '2026-10-02T14:30:00Z');
    expect(orderMock).toHaveBeenCalledWith('data_sistema', { ascending: true });
  });

  it('retorna cada tarefa com tempo em HH:MM e o total somado', async () => {
    mockConsulta({
      data: [
        {
          nro_tarefa: '111',
          data_sistema: '2026-09-10T12:00:00Z',
          analista_tarefa: 'Ana',
          tempo_gasto_minutos: 90,
        },
        {
          nro_tarefa: '222',
          data_sistema: '2026-09-15T12:00:00Z',
          analista_tarefa: 'Bia',
          tempo_gasto_minutos: 6000,
        },
        {
          nro_tarefa: '333',
          data_sistema: '2026-09-20T12:00:00Z',
          analista_tarefa: null,
          tempo_gasto_minutos: null,
        },
      ],
      error: null,
    });

    const resultado = await inconsistenciasChamadosService.buscarTarefasAntesDaTroca(troca);

    expect(resultado.tarefas).toEqual([
      {
        nro_tarefa: '111',
        data_sistema: '2026-09-10T12:00:00Z',
        analista: 'Ana',
        tempo_gasto_minutos: 90,
        tempo_gasto_horas: '01:30',
      },
      {
        nro_tarefa: '222',
        data_sistema: '2026-09-15T12:00:00Z',
        analista: 'Bia',
        tempo_gasto_minutos: 6000,
        tempo_gasto_horas: '100:00',
      },
      {
        nro_tarefa: '333',
        data_sistema: '2026-09-20T12:00:00Z',
        analista: null,
        tempo_gasto_minutos: 0,
        tempo_gasto_horas: '00:00',
      },
    ]);
    expect(resultado.total_minutos).toBe(6090);
    expect(resultado.total_horas).toBe('101:30');
  });

  it('não consulta o banco quando a inconsistência não tem data da troca', async () => {
    const resultado = await inconsistenciasChamadosService.buscarTarefasAntesDaTroca({
      ...troca,
      data_atividade: null,
    });

    expect(supabase.from).not.toHaveBeenCalled();
    expect(resultado).toEqual({ tarefas: [], total_minutos: 0, total_horas: '00:00' });
  });

  it('propaga o erro do banco', async () => {
    mockConsulta({ data: null, error: { message: 'falhou' } });

    await expect(inconsistenciasChamadosService.buscarTarefasAntesDaTroca(troca)).rejects.toEqual({
      message: 'falhou',
    });
  });
});

describe('inconsistenciasChamadosService - filtro por tipos da tela', () => {
  // Builder encadeável: todo método devolve o próprio builder; range/await resolvem vazio
  function mockBuilder() {
    const builder: any = {};
    for (const metodo of ['select', 'eq', 'neq', 'in', 'or', 'order', 'ilike']) {
      builder[metodo] = vi.fn().mockReturnValue(builder);
    }
    builder.range = vi.fn().mockResolvedValue({ data: [], error: null });
    builder.then = (resolve: any) => resolve({ data: [], error: null });
    (supabase.from as any).mockReturnValue(builder);
    return builder;
  }

  beforeEach(() => {
    // restaura o spy de buscarInconsistencias criado em buscarEstatisticas
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('buscarInconsistencias restringe aos tipos informados', async () => {
    const builder = mockBuilder();

    await inconsistenciasChamadosService.buscarInconsistencias({
      tipos: ['troca_codigo_resolucao'],
    });

    expect(builder.in).toHaveBeenCalledWith('tipo_inconsistencia', ['troca_codigo_resolucao']);
  });

  it('buscarResolvidas restringe aos tipos informados', async () => {
    const builder = mockBuilder();

    await inconsistenciasChamadosService.buscarResolvidas({
      tipos: ['mes_diferente', 'ic_999999'],
    });

    expect(builder.in).toHaveBeenCalledWith('tipo_inconsistencia', ['mes_diferente', 'ic_999999']);
  });

  it('não restringe tipos quando a lista não é informada', async () => {
    const builder = mockBuilder();

    await inconsistenciasChamadosService.buscarInconsistencias({});

    expect(builder.in).not.toHaveBeenCalledWith('tipo_inconsistencia', expect.anything());
  });
});

describe('inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente', () => {
  const AGORA = new Date('2026-09-28T12:00:00Z');

  // Cada from() devolve um builder novo; o resultado depende da tabela e da operação
  function mockBanco({
    ativas = [] as any[],
    tickets = [] as any[],
    erroAtivas = null as any,
    erroUpdate = null as any,
  } = {}) {
    const updates: { payload: any; filtros: any[][] }[] = [];
    const buscasAtivas: any[][] = [];
    const buscasTickets: any[][] = [];

    (supabase.from as any).mockImplementation((tabela: string) => {
      const filtros: any[][] = [];
      let resultado: any = { data: [], error: null };
      const builder: any = {
        select: vi.fn((colunas?: string) => {
          if (tabela === 'inconsistencias_chamados') {
            buscasAtivas.push(filtros);
            resultado = { data: erroAtivas ? null : ativas, error: erroAtivas };
          } else {
            filtros.push(['select', colunas]);
            buscasTickets.push(filtros);
            resultado = { data: tickets, error: null };
          }
          return builder;
        }),
        update: vi.fn((payload: any) => {
          updates.push({ payload, filtros });
          resultado = { data: null, error: erroUpdate };
          return builder;
        }),
        range: vi.fn(() => builder),
        then: (resolve: any, reject: any) => Promise.resolve(resultado).then(resolve, reject),
      };
      for (const metodo of ['eq', 'in', 'or', 'order', 'ilike']) {
        builder[metodo] = vi.fn((...args: any[]) => {
          filtros.push([metodo, ...args]);
          return builder;
        });
      }
      return builder;
    });

    return { updates, buscasAtivas, buscasTickets };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolve só as sem_atualizacao ativas cujo chamado recebeu nota pública há menos de 16 dias', async () => {
    const { updates, buscasAtivas, buscasTickets } = mockBanco({
      ativas: [
        { id: 'inc-1', nro_chamado: 'IM 9366968' },
        { id: 'inc-2', nro_chamado: 'IM 9365559' },
        { id: 'inc-3', nro_chamado: 'RF 111' },
      ],
      tickets: [
        { nro_solicitacao: '9366968', data_ultima_nota_publica: '2026-09-20T09:00:00+00:00' }, // 8 dias
        { nro_solicitacao: '9365559', data_ultima_nota_publica: '2026-09-01T09:00:00+00:00' }, // 27 dias
        { nro_solicitacao: '111', data_ultima_nota_publica: null },
      ],
    });

    const resolvidas =
      await inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente();

    expect(resolvidas).toBe(1);
    expect(buscasAtivas[0]).toEqual(
      expect.arrayContaining([
        ['eq', 'status', 'ativa'],
        ['eq', 'tipo_inconsistencia', 'sem_atualizacao'],
      ])
    );
    expect(buscasTickets[0]).toContainEqual([
      'select',
      expect.stringContaining('data_ultima_nota_publica'),
    ]);
    expect(buscasTickets[0]).toContainEqual([
      'in',
      'nro_solicitacao',
      ['9366968', '9365559', '111'],
    ]);
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({
      status: 'resolvida',
      data_resolucao: AGORA.toISOString(),
    });
    expect(updates[0].filtros).toEqual(
      expect.arrayContaining([
        ['in', 'id', ['inc-1']],
        ['eq', 'status', 'ativa'],
      ])
    );
  });

  it('mantém ativa quando a última nota pública tem exatamente 16 dias', async () => {
    const { updates } = mockBanco({
      ativas: [{ id: 'inc-1', nro_chamado: 'IM 9366968' }],
      tickets: [
        { nro_solicitacao: '9366968', data_ultima_nota_publica: '2026-09-12T12:00:00+00:00' },
      ],
    });

    const resolvidas =
      await inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente();

    expect(resolvidas).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('comentário recente não resolve: só a nota pública conta como atualização', async () => {
    const { updates } = mockBanco({
      ativas: [
        { id: 'inc-1', nro_chamado: 'IM 9366968' },
        { id: 'inc-2', nro_chamado: 'RF 111' },
      ],
      tickets: [
        // comentário de 2 dias, nota pública de 27 dias
        {
          nro_solicitacao: '9366968',
          data_ultimo_comentario: '2026-09-26T09:00:00+00:00',
          data_ultima_nota_publica: '2026-09-01T09:00:00+00:00',
        },
        // comentário de 1 dia, sem nota pública
        {
          nro_solicitacao: '111',
          data_ultimo_comentario: '2026-09-27T09:00:00+00:00',
          data_ultima_nota_publica: null,
        },
      ],
    });

    const resolvidas =
      await inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente();

    expect(resolvidas).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('arquiva as sem_atualizacao cujo chamado está Resolved, mesmo sem nota pública recente', async () => {
    const { updates, buscasTickets } = mockBanco({
      ativas: [
        { id: 'inc-1', nro_chamado: 'IM 9366968' },
        { id: 'inc-2', nro_chamado: 'RF 111' },
        { id: 'inc-3', nro_chamado: 'IM 222' },
      ],
      tickets: [
        // Resolved, nota pública de 27 dias
        {
          nro_solicitacao: '9366968',
          status: 'Resolved',
          data_ultima_nota_publica: '2026-09-01T09:00:00+00:00',
        },
        // Resolved, sem nota pública
        { nro_solicitacao: '111', status: 'Resolved', data_ultima_nota_publica: null },
        // Open, nota pública de 27 dias: continua ativa
        {
          nro_solicitacao: '222',
          status: 'Open',
          data_ultima_nota_publica: '2026-09-01T09:00:00+00:00',
        },
      ],
    });

    const resolvidas =
      await inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente();

    expect(resolvidas).toBe(2);
    expect(buscasTickets[0]).toContainEqual(['select', expect.stringContaining('status')]);
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({
      status: 'resolvida',
      data_resolucao: AGORA.toISOString(),
    });
    expect(updates[0].filtros).toEqual(
      expect.arrayContaining([
        ['in', 'id', ['inc-1', 'inc-2']],
        ['eq', 'status', 'ativa'],
      ])
    );
  });

  it('não consulta tickets nem atualiza quando não há sem_atualizacao ativa', async () => {
    const { updates, buscasTickets } = mockBanco({ ativas: [] });

    const resolvidas =
      await inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente();

    expect(resolvidas).toBe(0);
    expect(buscasTickets).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  it('não quebra a tela quando o banco falha', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBanco({
      ativas: [{ id: 'inc-1', nro_chamado: 'IM 9366968' }],
      tickets: [
        { nro_solicitacao: '9366968', data_ultima_nota_publica: '2026-09-20T09:00:00+00:00' },
      ],
      erroUpdate: { message: 'sem permissão' },
    });

    await expect(
      inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente()
    ).resolves.toBe(0);
  });

  it('chamadas simultâneas compartilham a mesma verificação', async () => {
    const { buscasAtivas } = mockBanco({
      ativas: [{ id: 'inc-1', nro_chamado: 'IM 9366968' }],
      tickets: [
        { nro_solicitacao: '9366968', data_ultima_nota_publica: '2026-09-20T09:00:00+00:00' },
      ],
    });

    await Promise.all([
      inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente(),
      inconsistenciasChamadosService.resolverSemAtualizacaoComComentarioRecente(),
    ]);

    expect(buscasAtivas).toHaveLength(1);
  });

  it('buscarInconsistencias e buscarResolvidas verificam antes de consultar as listas', async () => {
    mockBanco();
    const resolverSpy = vi
      .spyOn(inconsistenciasChamadosService, 'resolverSemAtualizacaoComComentarioRecente')
      .mockResolvedValue(0);

    await inconsistenciasChamadosService.buscarInconsistencias({});
    await inconsistenciasChamadosService.buscarResolvidas({});

    expect(resolverSpy).toHaveBeenCalledTimes(2);
    const ordemFrom = (supabase.from as any).mock.invocationCallOrder;
    expect(resolverSpy.mock.invocationCallOrder[0]).toBeLessThan(ordemFrom[0]);
  });

  it('buscarInconsistencias traz a data da última nota pública do chamado junto com o status', async () => {
    const { buscasTickets } = mockBanco({
      ativas: [
        criarInconsistencia({ id: 'inc-1', nro_chamado: 'IM 9366968' }),
        criarInconsistencia({ id: 'inc-2', nro_chamado: 'RF 111' }),
      ],
      tickets: [
        {
          nro_solicitacao: '9366968',
          status: 'Hold',
          data_ultima_nota_publica: '2026-09-01T09:00:00+00:00',
        },
        { nro_solicitacao: '111', status: 'Open', data_ultima_nota_publica: null },
      ],
    });
    vi.spyOn(
      inconsistenciasChamadosService,
      'resolverSemAtualizacaoComComentarioRecente'
    ).mockResolvedValue(0);

    const resultado = await inconsistenciasChamadosService.buscarInconsistencias({});

    expect(buscasTickets[0]).toContainEqual([
      'select',
      expect.stringContaining('data_ultima_nota_publica'),
    ]);
    expect(
      resultado.map((inc) => [inc.id, inc.status_chamado, inc.data_ultima_nota_publica])
    ).toEqual([
      ['inc-1', 'Hold', '2026-09-01T09:00:00+00:00'],
      ['inc-2', 'Open', null],
    ]);
  });
});

describe('inconsistenciasChamadosService.descartarInconsistencias', () => {
  function mockUpdate(resultado: { error: any } = { error: null }) {
    const builder: any = {
      update: vi.fn(() => builder),
      in: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      then: (ok: any, falha: any) => Promise.resolve(resultado).then(ok, falha),
    };
    vi.mocked(supabase.from).mockReturnValue(builder);
    return builder;
  }

  beforeEach(() => {
    vi.mocked(supabase.from).mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('marca as ativas como descartadas e arquivadas manualmente, sem ir para o histórico', async () => {
    const builder = mockUpdate();

    await inconsistenciasChamadosService.descartarInconsistencias(['inc-1', 'inc-2']);

    expect(supabase.from).toHaveBeenCalledWith('inconsistencias_chamados');
    expect(builder.update).toHaveBeenCalledWith({
      status: 'descartada',
      data_resolucao: expect.any(String),
      // impede a detecção do sync-api de recriar a inconsistência
      arquivado_manualmente: true,
    });
    expect(builder.in).toHaveBeenCalledWith('id', ['inc-1', 'inc-2']);
    expect(builder.eq).toHaveBeenCalledWith('status', 'ativa');
  });

  it('não chama o banco quando a lista está vazia', async () => {
    mockUpdate();

    await inconsistenciasChamadosService.descartarInconsistencias([]);

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('propaga o erro do banco', async () => {
    mockUpdate({ error: { message: 'violates check constraint', code: '23514' } });

    await expect(
      inconsistenciasChamadosService.descartarInconsistencias(['inc-1'])
    ).rejects.toMatchObject({
      code: '23514',
    });
  });
});
