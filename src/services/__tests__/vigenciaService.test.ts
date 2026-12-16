/**
 * Fase 6 (B6): o cadastro atual (empresas_clientes) fica só leitura. A verificação de uma
 * empresa lê o cadastro novo e inativa pela função do banco, que grava em empresas e o atual
 * acompanha pela sincronização.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { criarSupabaseEmMemoria, type SupabaseEmMemoria } from '@/test/fakes/supabaseEmMemoria';

const estado = vi.hoisted(() => ({ fake: null as SupabaseEmMemoria | null }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: new Proxy({}, { get: (_alvo, prop) => (estado.fake as any)[prop] }),
}));

import { vigenciaService } from '../vigenciaService';

const LEGADO = {
  id: 'e1',
  nome_completo: 'ALFA LTDA',
  vigencia_final: '2999-12-31',
  status: 'ativo',
};

function cenario(empresa: Record<string, unknown>) {
  estado.fake = criarSupabaseEmMemoria(
    {
      empresas: [{ id: 'e1', nome_completo: 'ALFA LTDA', ...empresa }],
      empresas_clientes: [LEGADO],
    },
    { inativar_empresas_vencidas: () => 1 }
  );
  return estado.fake;
}

describe('vigenciaService.verificarEmpresaEspecifica', () => {
  beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => undefined));

  it('vigência vencida no cadastro novo: inativa pela função do banco, sem gravar o atual', async () => {
    const fake = cenario({ vigencia_fim: '2020-01-31', status: 'ativo' });
    await expect(vigenciaService.verificarEmpresaEspecifica('e1')).resolves.toBe(true);
    expect(fake.chamadasRpc.map((c) => c.nome)).toEqual(['inativar_empresas_vencidas']);
    expect(fake.tabelas.empresas_clientes).toEqual([LEGADO]);
  });

  it('vigência em dia, sem vigência ou já inativa: não faz nada', async () => {
    for (const empresa of [
      { vigencia_fim: '2999-12-31', status: 'ativo' },
      { vigencia_fim: null, status: 'ativo' },
      { vigencia_fim: '2020-01-31', status: 'inativo' },
    ]) {
      const fake = cenario(empresa);
      await expect(vigenciaService.verificarEmpresaEspecifica('e1')).resolves.toBe(false);
      expect(fake.chamadasRpc).toEqual([]);
    }
  });
});
