import { describe, it, expect } from 'vitest';
import { LIMITE_TEXTO_CELULA_EXCEL, limitarCelulasExcel } from '../textoCelulaExcel';

describe('limitarCelulasExcel', () => {
  it('o limite é o da célula do Excel', () => {
    expect(LIMITE_TEXTO_CELULA_EXCEL).toBe(32767);
  });

  it('corta o texto longo no limite e marca o corte com [...]', () => {
    const [[celula]] = limitarCelulasExcel([['a'.repeat(40000)]]);
    expect(celula).toHaveLength(32767);
    expect(celula).toBe('a'.repeat(32767 - 5) + '[...]');
  });

  it('não mexe em texto até o limite, número, vazio ou nulo', () => {
    const exato = 'b'.repeat(32767);
    const linhas = [[exato, 'curto', 12.5, 0, '', null, undefined]];
    expect(limitarCelulasExcel(linhas)).toEqual(linhas);
  });

  it('não corta no meio de um caractere fora do plano básico (emoji)', () => {
    const texto = 'c'.repeat(32761) + '😀'.repeat(10);
    const [[celula]] = limitarCelulasExcel([[texto]]);
    expect((celula as string).length).toBeLessThanOrEqual(32767);
    expect(celula).toBe('c'.repeat(32761) + '[...]');
  });

  it('linhas vazias continuam vazias', () => {
    expect(limitarCelulasExcel([[], ['x']])).toEqual([[], ['x']]);
  });
});
