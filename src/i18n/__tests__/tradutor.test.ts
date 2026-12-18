import { describe, it, expect } from 'vitest';
import { criarTradutor } from '../tradutor';

describe('criarTradutor', () => {
  it('traduz pelos mesmos textos do app, no idioma pedido', () => {
    const chave = 'controleBancoHoras.saldoParcial.excel.abaObservacoes';
    expect(criarTradutor('pt-BR')(chave)).toBe('Observações');
    expect(criarTradutor('en')(chave)).toBe('Notes');
    expect(criarTradutor('es')(chave)).toBe('Observaciones');
  });

  it('interpola valores, sem escapar (o texto vai para Excel e e-mail, não para o DOM)', () => {
    expect(
      criarTradutor('pt-BR')('controleBancoHoras.saldoParcial.excel.arquivo', {
        empresa: 'A & B',
        mes: 'Setembro 2026',
      })
    ).toBe('Consumo de Horas A & B - Setembro 2026.xlsx');
  });

  it('idioma sem tradução cai no português', () => {
    expect(criarTradutor('fr')('controleBancoHoras.saldoParcial.excel.abaObservacoes')).toBe(
      'Observações'
    );
  });
});
