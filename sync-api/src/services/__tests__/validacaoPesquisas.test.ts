import { describe, it, expect } from 'vitest';
import { SQL_PESQUISAS, validarPesquisas } from '../validacaoPesquisas';
import { criarPoolFake } from '../../__tests__/helpers/poolFake';
import { criarSupabaseFake, tem } from '../../__tests__/helpers/supabaseFake';

describe('validacaoPesquisas', () => {
  describe('SQL_PESQUISAS', () => {
    it('conta uma vez por chamado (o sync guarda uma pesquisa por nro_caso), com os filtros do sync', () => {
      expect(SQL_PESQUISAS).toMatch(/COUNT\(DISTINCT NULLIF\(LTRIM\(RTRIM\(Nro_Caso\)\), ''\)\)/);
      expect(SQL_PESQUISAS).toContain("Grupo NOT LIKE 'AMS SAP%' OR Grupo IS NULL");
      expect(SQL_PESQUISAS).toContain("[Data_Fechamento (Date-Hour-Minute-Second)] >= '2026-01-01 00:00:00'");
      expect(SQL_PESQUISAS).toContain("LOWER(LTRIM(RTRIM(Cliente))) != 'user - ams - teste'");
    });

    it('traz também o total de linhas e as sem Data_Ultima_Modificacao, só informativos', () => {
      expect(SQL_PESQUISAS).toMatch(/COUNT\(\*\) AS linhas/);
      expect(SQL_PESQUISAS).toContain('[Data_Ultima_Modificacao (Year)] IS NULL');
    });
  });

  describe('validarPesquisas', () => {
    // 23/12/2026: 15.006 linhas no AMSpesquisa, 9 chamados repetidos (18 linhas a mais)
    const responder = () => [{ chamados: 14988, linhas: 15006, sem_data_modificacao: 0 }];

    it('compara os chamados distintos do SQL Server com as pesquisas sql_server do Supabase', async () => {
      const { pool, queries } = criarPoolFake(responder);
      const fake = criarSupabaseFake(() => ({ count: 14988, error: null }));

      const r = await validarPesquisas(pool, fake.cliente);

      expect(queries).toEqual([SQL_PESQUISAS]);
      expect(fake.consultas[0].tabela).toBe('pesquisas_satisfacao');
      expect(tem(fake.consultas[0].chamadas, 'eq', 'origem', 'sql_server')).toBe(true);
      expect(r).toMatchObject({
        sql_server: 14988,
        sql_server_linhas: 15006,
        supabase: 14988,
        diferenca: 0,
        sem_data_modificacao: 0,
        status: '✅ OK',
        nota: null,
      });
    });

    it('diferença positiva quando falta chamado no Supabase', async () => {
      const { pool } = criarPoolFake(responder);

      const r = await validarPesquisas(pool, criarSupabaseFake(() => ({ count: 14986, error: null })).cliente);

      expect(r.diferenca).toBe(2);
      expect(r.status).toBe('⚠️ Faltam 2 registros');
    });

    it('avisa quando há linhas sem Data_Ultima_Modificacao', async () => {
      const { pool } = criarPoolFake(() => [{ chamados: 10, linhas: 10, sem_data_modificacao: 3 }]);

      const r = await validarPesquisas(pool, criarSupabaseFake(() => ({ count: 10, error: null })).cliente);

      expect(r.sem_data_modificacao).toBe(3);
      expect(r.nota).toContain('3 registros no SQL Server sem Data_Ultima_Modificacao');
    });

    it('propaga o erro do Supabase', async () => {
      const { pool } = criarPoolFake(responder);
      const fake = criarSupabaseFake(() => ({ count: null, error: { message: 'falhou' } }));

      await expect(validarPesquisas(pool, fake.cliente)).rejects.toMatchObject({ message: 'falhou' });
    });
  });
});
