import { describe, it, expect } from 'vitest';
import { SQL_ESPECIALISTAS_ATIVOS, validarEspecialistas } from '../validacaoEspecialistas';
import { criarPoolFake } from '../../__tests__/helpers/poolFake';

/** Supabase fake: registra os filtros eq e devolve a contagem pedida */
function criarSupabaseFake(count: number | null, error: any = null) {
  const filtros: [string, any][] = [];
  let tabela = '';
  const consulta: any = {
    select: () => consulta,
    eq: (coluna: string, valor: any) => {
      filtros.push([coluna, valor]);
      return consulta;
    },
    then: (resolve: any) => resolve({ count, error }),
  };
  const supabase: any = {
    from: (nome: string) => {
      tabela = nome;
      return consulta;
    },
  };
  return { supabase, filtros, tabela: () => tabela };
}

describe('validacaoEspecialistas', () => {
  describe('SQL_ESPECIALISTAS_ATIVOS', () => {
    it('conta só os ativos com nome, uma vez por e-mail (ou por nome quando não há e-mail), como o sync grava', () => {
      expect(SQL_ESPECIALISTAS_ATIVOS).toContain('FROM AMSespecialistas');
      expect(SQL_ESPECIALISTAS_ATIVOS).toContain('user_active = 1');
      expect(SQL_ESPECIALISTAS_ATIVOS).toMatch(/NULLIF\(LTRIM\(RTRIM\(user_name\)\), ''\) IS NOT NULL/);
      expect(SQL_ESPECIALISTAS_ATIVOS).toMatch(/COUNT\(DISTINCT/);
      expect(SQL_ESPECIALISTAS_ATIVOS).toContain('LOWER(LTRIM(RTRIM(user_email)))');
      expect(SQL_ESPECIALISTAS_ATIVOS).toContain("'|sem_email'");
    });
  });

  describe('validarEspecialistas', () => {
    it('compara os ativos do SQL Server com os ativos de origem sql_server do Supabase', async () => {
      const { pool, queries } = criarPoolFake(() => [{ ativos: 280, total: 430 }]);
      const fake = criarSupabaseFake(280);

      const r = await validarEspecialistas(pool, fake.supabase);

      expect(queries).toEqual([SQL_ESPECIALISTAS_ATIVOS]);
      expect(fake.tabela()).toBe('especialistas');
      expect(fake.filtros).toEqual([
        ['origem', 'sql_server'],
        ['status', 'ativo'],
      ]);
      expect(r).toMatchObject({ sql_server: 280, sql_server_total: 430, supabase: 280, diferenca: 0, status: '✅ OK' });
    });

    it('diferença positiva quando faltam ativos no Supabase', async () => {
      const { pool } = criarPoolFake(() => [{ ativos: 282, total: 430 }]);

      const r = await validarEspecialistas(pool, criarSupabaseFake(280).supabase);

      expect(r.diferenca).toBe(2);
      expect(r.status).toBe('⚠️ Faltam 2 registros');
    });

    it('diferença negativa quando o Supabase tem ativos a mais', async () => {
      const { pool } = criarPoolFake(() => [{ ativos: 279, total: 430 }]);

      const r = await validarEspecialistas(pool, criarSupabaseFake(280).supabase);

      expect(r.diferenca).toBe(-1);
      expect(r.status).toBe('🔄 Supabase tem 1 a mais');
    });

    it('repassa o erro do Supabase', async () => {
      const { pool } = criarPoolFake(() => [{ ativos: 1, total: 1 }]);

      await expect(
        validarEspecialistas(pool, criarSupabaseFake(null, { message: 'falhou' }).supabase)
      ).rejects.toMatchObject({ message: 'falhou' });
    });
  });
});
