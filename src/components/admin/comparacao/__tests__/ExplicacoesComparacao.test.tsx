import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ComposicaoSaldo, DetalheDoMotivo, NotaDuracaoAlterada } from '../ExplicacoesComparacao';
import type { DiferencaItem, MesComparacao } from '@/types/comparacao';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (chave: string, valores?: Record<string, unknown>) =>
      valores ? `${chave} ${JSON.stringify(valores)}` : chave,
    i18n: { language: 'pt-BR' },
  }),
}));

// Caso real: trimestre abr–jun/2026, 164:00 por mês, repasse de 50% dentro do período
const zero = { consumo: 0, requerimentos: 0, reajustes: 0, saldo: 0, repasse: 0, excedente: 0 };
const lado = (h: Partial<typeof zero> & { repasseAnterior?: number }) => ({
  horas: { ...zero, baseline: 9840, ...h },
  tickets: { ...zero },
  valorAFaturar: 0,
});
const item = (v: Partial<DiferencaItem> = {}): DiferencaItem => ({
  chave: 'u',
  fonte: 'apontamento',
  chamado: '8383587',
  data: '2026-04-24T15:00:00Z',
  grupo: 'AMS APL - CAMBIO - N2',
  minutosLegado: 30,
  minutosNovo: 1470,
  ticketsLegado: null,
  ticketsNovo: null,
  motivo: 'acima_24h',
  explicado: true,
  tarefa: 'TK-8562175',
  ...v,
});
const mes = (m: number, v: Partial<MesComparacao>): MesComparacao => ({
  mes: { mes: m, ano: 2026 },
  situacao: 'explicada',
  legado: lado({}),
  novo: { ...lado({}), porBanco: [] },
  origemSaldo: null,
  itens: [],
  itensTotal: 0,
  fechamentoLegadoEm: '2026-07-07T15:15:29Z',
  justificativa: null,
  ...v,
});

const ABR = mes(4, {
  legado: lado({ repasseAnterior: 0, consumo: 4980, saldo: 4650, repasse: 2325 }),
  novo: {
    ...lado({ repasseAnterior: 0, consumo: 6420, saldo: 3210, repasse: 1605 }),
    porBanco: [],
  },
  itens: [item()],
  fechamentoLegadoEm: '2026-07-07T15:14:57Z',
});
const alterada = item({
  chave: 'a',
  chamado: '8665006',
  tarefa: 'TK-8675203',
  minutosLegado: null,
  minutosNovo: 180,
  motivo: 'duracao_alterada',
  alteradoEm: '2026-07-13T19:06:07Z',
});
const MAI = mes(5, {
  legado: lado({ repasseAnterior: 2325, consumo: 4195, saldo: 7970, repasse: 3985 }),
  novo: {
    ...lado({ repasseAnterior: 1605, consumo: 4315, saldo: 7130, repasse: 3565 }),
    porBanco: [],
  },
  itens: [alterada],
});
const JUN = mes(6, {
  legado: lado({ repasseAnterior: 0, consumo: 7880, saldo: 1960 }),
  novo: { ...lado({ repasseAnterior: 3565, consumo: 7880, saldo: 5525 }), porBanco: [] },
  fechamentoLegadoEm: '2026-07-01T21:04:10Z',
});

describe('ComposicaoSaldo', () => {
  it('maio: 12:00 herdadas de abril pelo repasse de 50% e 02:00 de consumo', () => {
    render(<ComposicaoSaldo mes={MAI} anterior={ABR} />);
    expect(screen.getByText('comparacaoBancosHoras.composicao.titulo')).toBeInTheDocument();
    const herdado = screen.getByText(/composicao\.partes\.herdadoPercentual/);
    expect(herdado.textContent).toContain('"mes":"Abr/2026"');
    expect(herdado.textContent).toContain('"percentual":50');
    expect(herdado.textContent).toContain('"saldoAnterior":"−24:00"');
    expect(herdado.textContent).toContain('"valor":"−12:00"');
    const consumo = screen.getByText(/composicao\.partes\.consumoChamados/);
    expect(consumo.textContent).toContain('8665006');
    expect(consumo.textContent).toContain('TK-8675203');
    expect(screen.getByText('−12:00')).toBeInTheDocument();
    expect(screen.getByText('−02:00')).toBeInTheDocument();
  });

  it('junho: o legado fechou antes de maio e não recebeu o repasse', () => {
    render(<ComposicaoSaldo mes={JUN} anterior={MAI} />);
    const linha = screen.getByText(/composicao\.partes\.legadoForaDeOrdem/);
    expect(linha.textContent).toContain('"mesAtual":"Jun/2026"');
    expect(linha.textContent).toContain('"mes":"Mai/2026"');
    expect(linha.textContent).toContain('"repassado":"66:25"');
    expect(linha.textContent).toContain('"recebido":"00:00"');
  });

  it('mês gravado antes da explicação do saldo: pede para recalcular', () => {
    const antigo = mes(5, {
      legado: { ...lado({ saldo: 60 }), horas: { ...zero, saldo: 60 } },
      novo: { ...lado({}), horas: { ...zero }, porBanco: [] },
    });
    render(<ComposicaoSaldo mes={antigo} anterior={null} />);
    expect(screen.getByText('comparacaoBancosHoras.composicao.recalcular')).toBeInTheDocument();
  });

  it('saldo igual: nada', () => {
    const { container } = render(<ComposicaoSaldo mes={mes(7, {})} anterior={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('DetalheDoMotivo', () => {
  it('acima de 24 h: quanto tinha no Aranda e quanto o legado contou sem o dia', () => {
    render(<DetalheDoMotivo item={item()} />);
    const texto = screen.getByText(/detalhe\.acima24h/).textContent;
    expect(texto).toContain('"novo":"24:30"');
    expect(texto).toContain('"legado":"00:30"');
    expect(texto).toContain('"perdido":"24:00"');
    expect(texto).toContain('detalhe.dias.um');
    expect(texto).toContain('"resto":"00:30"');
  });

  it('duração alterada: quando a tarefa mudou no Aranda', () => {
    render(<DetalheDoMotivo item={alterada} />);
    expect(screen.getByText(/detalhe\.alteradaEm/)).toBeInTheDocument();
  });

  it('outros motivos: nada além do texto do motivo', () => {
    const { container } = render(<DetalheDoMotivo item={item({ motivo: 'fuso' })} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('NotaDuracaoAlterada', () => {
  it('quanto o novo conta a mais nas tarefas alteradas e os chamados', () => {
    const m = { ...MAI, itens: [alterada, { ...alterada, chave: 'b', chamado: '8636312' }] };
    render(<NotaDuracaoAlterada mes={m} />);
    const texto = screen.getByText(/detalhe\.duracaoAlterada\.mais/).textContent;
    expect(texto).toContain('"minutos":"02:00"');
    expect(texto).toContain('8636312');
    expect(texto).toContain('8665006');
  });

  it('sem tarefa alterada: nada', () => {
    const { container } = render(<NotaDuracaoAlterada mes={ABR} />);
    expect(container).toBeEmptyDOMElement();
  });
});
