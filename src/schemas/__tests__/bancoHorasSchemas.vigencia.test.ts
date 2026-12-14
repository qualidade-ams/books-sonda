import { describe, it, expect } from 'vitest';
import { validarInicioBancoNaVigencia } from '../bancoHorasSchemas';

// D-12: o banco de horas não começa antes do mês de início da vigência do contrato
describe('validarInicioBancoNaVigencia', () => {
  it('aceita banco que começa depois do início da vigência', () => {
    expect(validarInicioBancoNaVigencia('2026-03-07', '09/2026')).toBeNull();
  });

  it('aceita banco que começa no mesmo mês da vigência, mesmo com a vigência no meio do mês', () => {
    expect(validarInicioBancoNaVigencia('2026-09-15', '09/2026')).toBeNull();
  });

  it('recusa banco que começa antes da vigência e diz as duas datas', () => {
    expect(validarInicioBancoNaVigencia('2027-03-07', '09/2026')).toBe(
      'O banco de horas começa em 09/2026, antes do início da vigência do contrato (07/03/2027). Ajuste uma das duas datas.'
    );
  });

  it('recusa banco que começa no mês anterior ao da vigência', () => {
    expect(validarInicioBancoNaVigencia('2026-09-15', '08/2026')).not.toBeNull();
  });

  it('aceita o início do banco no formato YYYY-MM-DD', () => {
    expect(validarInicioBancoNaVigencia('2026-03-07', '2026-02-01')).not.toBeNull();
    expect(validarInicioBancoNaVigencia('2026-03-07', '2026-03-01')).toBeNull();
  });

  it('não valida quando falta uma das datas ou o formato é inválido', () => {
    expect(validarInicioBancoNaVigencia('', '09/2026')).toBeNull();
    expect(validarInicioBancoNaVigencia(undefined, '09/2026')).toBeNull();
    expect(validarInicioBancoNaVigencia('2026-03-07', '')).toBeNull();
    expect(validarInicioBancoNaVigencia('2026-03-07', undefined)).toBeNull();
    expect(validarInicioBancoNaVigencia('2026-03-07', '13/2026')).toBeNull();
  });
});
