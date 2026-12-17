/**
 * Fase 7, C2 (Modelagem_Fase7.md, seção 5): Requerimentos e Faturamento leem a empresa (nome,
 * tipo de cobrança, AMS, status) do cadastro novo (`empresas`), nunca de `empresas_clientes`.
 * O banco falso só grava as consultas: confere a fonte e os embutidos.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { criarSupabaseGravador, type SupabaseGravador } from '@/test/fakes/supabaseGravador';

const estado = vi.hoisted(() => ({ gravador: null as any }));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return estado.gravador;
  },
}));

import { requerimentosService } from '../requerimentosService';
import { FaturamentoService } from '../faturamentoService';

let gravador: SupabaseGravador;

/** Tabela antiga consultada ou embutida (`empresas_clientes(` / `empresas_clientes!x(`) */
const leCadastroAntigo = (g: SupabaseGravador) =>
  g.consultas.some(
    (c) =>
      c.tabela === 'empresas_clientes' ||
      /(^|[^\w])empresas_clientes(![\w]+)*\(/.test((c.select ?? '').replace(/\s+/g, ''))
  );
const selects = () =>
  gravador.consultas.map((c) => `${c.tabela}:${(c.select ?? '').replace(/\s+/g, '')}`);

const REQ = { id: 'r1', cliente_id: 'e1', status: 'faturado', mes_cobranca: '12/2026' };

describe('Fase 7, C2: Requerimentos e Faturamento leem empresas', () => {
  beforeEach(() => {
    gravador = criarSupabaseGravador({
      requerimentos: [REQ],
      empresas: [{ id: 'e1', nome_abreviado: 'ALFA', nome_completo: 'Empresa Alfa Ltda' }],
    });
    (gravador as any).auth = { getSession: async () => ({ data: { session: null } }) };
    estado.gravador = gravador;
  });

  it('listar e obter requerimento embutem o cliente de empresas', async () => {
    await requerimentosService.listarRequerimentos();
    await requerimentosService.obterRequerimentoPorId('r1');

    expect(leCadastroAntigo(gravador)).toBe(false);
    expect(selects().filter((s) => s.includes('cliente:empresas!cliente_id('))).toHaveLength(2);
  });

  it('faturados e enviados buscam o nome do cliente em empresas', async () => {
    const [faturado] = await requerimentosService.buscarRequerimentosFaturados();
    await requerimentosService.buscarRequerimentosEnviados();

    expect(leCadastroAntigo(gravador)).toBe(false);
    expect(gravador.consultas.filter((c) => c.tabela === 'empresas').length).toBeGreaterThanOrEqual(
      2
    );
    expect(faturado.cliente_nome).toBe('ALFA');
  });

  it('a lista de clientes do formulário vem de empresas, com tipo de cobrança e AMS', async () => {
    await requerimentosService.buscarClientes();

    const [consulta] = gravador.consultas;
    expect(consulta.tabela).toBe('empresas');
    expect(consulta.select).toMatch(/tipo_cobranca/);
    expect(consulta.select).toMatch(/tem_ams/);
    expect(consulta.chamadas).toContainEqual(['eq', ['status', 'ativo']]);
  });

  it('o cliente do requerimento é validado em empresas', async () => {
    await (requerimentosService as any).verificarClienteExiste('e1');

    expect(gravador.consultas.map((c) => c.tabela)).toEqual(['empresas']);
  });

  it('o requerimento criado volta com o cliente embutido de empresas', async () => {
    gravador.respostas.requerimentos = [];
    await requerimentosService
      .criarRequerimento({
        chamado: 'RF-1',
        cliente_id: 'e1',
        modulo: 'Comply',
        descricao: 'Teste',
        data_envio: '2026-12-01',
        horas_funcional: 1,
        horas_tecnico: 0,
        tipo_cobranca: 'Faturado',
      } as any)
      .catch(() => undefined);

    expect(leCadastroAntigo(gravador)).toBe(false);
    expect(selects().some((s) => s.includes('cliente:empresas!cliente_id('))).toBe(true);
  });

  it('Faturamento embute o nome do cliente de empresas', async () => {
    gravador.respostas.requerimentos = [
      { ...REQ, empresas_clientes: { nome_abreviado: 'ALFA', nome_completo: 'Empresa Alfa Ltda' } },
    ];
    const [req] = await new FaturamentoService().buscarRequerimentosParaFaturamento(12, 2026);

    expect(leCadastroAntigo(gravador)).toBe(false);
    expect(selects()[0]).toContain('empresas_clientes:empresas!cliente_id!inner(');
    expect(req.cliente_nome).toBe('ALFA');
  });
});
