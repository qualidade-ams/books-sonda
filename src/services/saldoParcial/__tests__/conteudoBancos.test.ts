import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx-js-style';
import {
  gerarExcelBancos,
  gerarHtmlTabelasBancos,
  montarAbasBancosBook,
  montarWorkbookBancos,
} from '../conteudoBancos';
import type {
  SaldoParcialBanco,
  ChamadoDoBanco,
  DetalheRequerimentoExcel,
} from '@/services/controleSaldoParcialService';
import type { ResultadoUnidade } from '@/services/bancosHoras/motorBancosHoras';
import type { MesAno } from '@/services/bancosHoras/calculo';
import { criarTradutor } from '@/i18n/tradutor';

const t = (chave: string, valores?: Record<string, unknown>) =>
  valores ? `${chave} ${JSON.stringify(valores)}` : chave;
const opcoes = { t, idioma: 'pt-BR' };

const unidade = (saldo: number, extra: Partial<ResultadoUnidade> = {}): ResultadoUnidade =>
  ({
    baseline: 600,
    repasseAnterior: 0,
    saldoAUtilizar: 600,
    consumo: 300,
    requerimentos: 120,
    reajustes: 30,
    consumoTotal: 450,
    saldo,
    consumidoDeOutros: 0,
    cedidoAOutros: 0,
    saldoFinal: saldo,
    repasse: 0,
    excedente: 0,
    valorExcedente: 0,
    taxa: null,
    ...extra,
  }) as ResultadoUnidade;

const mes = (
  m: number,
  situacao: 'fechado' | 'aberto' | 'futuro',
  horas: ResultadoUnidade | null,
  tickets: ResultadoUnidade | null = null
) => ({
  mes: { ano: 2026, mes: m } as MesAno,
  chave: `2026-${String(m).padStart(2, '0')}`,
  situacao,
  resultado: { percentualRepasse: 100, horas, tickets } as any,
});

const BANCOS: SaldoParcialBanco[] = [
  {
    bancoId: 'b1',
    nome: 'BANCO COMEX',
    padrao: false,
    tipoContrato: 'horas',
    consomeOutrosBancos: true,
    meses: [
      mes(9, 'fechado', unidade(150)),
      mes(10, 'aberto', unidade(-90)),
      // Mês que ainda não começou: vai a projeção, marcada
      mes(11, 'futuro', unidade(777, { baseline: 777 })),
    ],
    requerimentos: [
      {
        id: 'rq1',
        chamado: 'RQ-1',
        titulo: '<b>Relatório</b>',
        modulo: 'Comex',
        mes: { ano: 2026, mes: 10 },
        minutos: 120,
        tickets: 0,
        situacao: 'desenvolvimento',
      },
    ],
    reajustes: [
      {
        mes: { ano: 2026, mes: 9 },
        tipo: 'saida',
        minutos: 30,
        tickets: 0,
        justificativa: 'Visita presencial',
      },
      {
        mes: { ano: 2026, mes: 10 },
        tipo: 'entrada',
        minutos: 45,
        tickets: 0,
        justificativa: 'Bônus do contrato',
      },
    ],
    observacoes: [{ mes: { ano: 2026, mes: 10 }, texto: 'Janela de atualização' }],
  },
  {
    bancoId: 'b2',
    nome: 'BANCO TICKETS',
    padrao: false,
    tipoContrato: 'tickets',
    consomeOutrosBancos: false,
    meses: [mes(10, 'aberto', null, unidade(4, { baseline: 10 }))],
    requerimentos: [],
    reajustes: [],
    observacoes: [],
  },
];

describe('gerarHtmlTabelasBancos', () => {
  const html = gerarHtmlTabelasBancos(BANCOS, opcoes);

  it('um bloco por banco, na ordem, com o período', () => {
    expect(html.indexOf('BANCO COMEX')).toBeLessThan(html.indexOf('BANCO TICKETS'));
    expect(html).toContain('controleBancoHoras.saldoParcial.periodo {"periodo":"Set – Nov/2026"}');
  });

  it('quadro do banco com as linhas da tela; mês futuro com a projeção, marcado', () => {
    expect(html).toContain('controleBancoHoras.quadro.baseline');
    expect(html).toContain('controleBancoHoras.quadro.repasse {"n":100}');
    expect(html).toContain('10:00');
    expect(html).toContain('−01:30');
    expect(html).toContain('12:57');
    expect(html).toContain('Nov/2026 (controleBancoHoras.quadro.projetado)');
    expect(html).not.toContain('Out/2026 (controleBancoHoras.quadro.projetado)');
  });

  it('no visual da tela, tema claro: cartão arredondado, cabeçalho cinza em maiúsculas', () => {
    expect(html).toContain('border-radius:9.6px');
    expect(html).toContain('border:1px solid #dde1e6');
    expect(html).toMatch(/<th style="[^"]*background:#f0f2f5[^"]*text-transform:uppercase/);
    // Sem a tabela azul do e-mail antigo
    expect(html).not.toMatch(/#1F497D/i);
  });

  it('20% menor que a tela (18/12/2026): fontes, alturas, espaços e largura', () => {
    expect(html).toContain('max-width:960px');
    expect(html).toMatch(/<table style="[^"]*font-size:11.2px/);
    expect(html).toMatch(/<th style="height:35.2px;padding:0 12.8px;[^"]*font-size:9.6px/);
    expect(html).toContain('<td style="height:35.2px;padding:0 12.8px;');
    expect(html).toMatch(/<h3 style="[^"]*font-size:14.4px/);
    expect(html).not.toContain('height:44px');
  });

  it('escala 1 mantém o tamanho da tela (imagem do Book, já reduzida no e-mail)', () => {
    const cheio = gerarHtmlTabelasBancos(BANCOS, { ...opcoes, escala: 1 });
    expect(cheio).toMatch(/<table style="[^"]*font-size:14px/);
    expect(cheio).toContain('height:44px;padding:0 16px;');
    expect(cheio).toContain('border-radius:12px');
    expect(cheio).not.toContain('max-width:960px');
  });

  it('o mês de referência em destaque no cabeçalho, como o mês atual na tela', () => {
    expect(html).toMatch(/<th style="[^"]*color:#006f7d[^"]*">Out\/2026<\/th>/);
    expect(html).not.toMatch(/<th style="[^"]*color:#006f7d[^"]*">Set\/2026<\/th>/);
  });

  it('linhas de total em destaque e o saldo em verde ou vermelho', () => {
    expect(html).toMatch(
      /<tr style="background:#f0f2f5;font-weight:700;">[^]*?controleBancoHoras\.quadro\.disponivel/
    );
    expect(html).toContain('<span style="color:#b42328;">−01:30</span>');
    expect(html).toContain('<span style="color:#1e7a3d;">02:30</span>');
  });

  it('banco de tickets mostra a quantidade', () => {
    const bloco = html.slice(html.indexOf('BANCO TICKETS'));
    expect(bloco).toMatch(/>10</);
    expect(bloco).not.toContain('controleBancoHoras.saldoParcial.requerimentos');
  });

  it('requerimentos, reajustes e observações, com o texto escapado', () => {
    expect(html).toContain('RQ-1');
    expect(html).toContain('&lt;b&gt;Relatório&lt;/b&gt;');
    expect(html).not.toContain('<b>Relatório</b>');
    expect(html).toContain('controleBancoHoras.saldoParcial.desenvolvimento');
    expect(html).toContain('+00:30');
    expect(html).toContain('Visita presencial');
    expect(html).toContain('Janela de atualização');
  });

  it('saldo negativo de quem consome dos outros: avisa a cobertura no fim do período', () => {
    expect(html).toContain('controleBancoHoras.saldoParcial.saldoNegativo {"mes":"Nov/2026"}');
    expect(
      gerarHtmlTabelasBancos([{ ...BANCOS[0], consomeOutrosBancos: false }], opcoes)
    ).not.toContain('saldoNegativo');
  });
});

describe('montarWorkbookBancos (layout do Excel do legado)', () => {
  const pt = { t: criarTradutor('pt-BR'), idioma: 'pt-BR' };
  const CABECALHO_LEGADO = [
    'CHAMADO',
    'CÓDIGO RESOLUÇÃO',
    'EMPRESA',
    'CATEGORIA',
    'ESTADO',
    'TAREFA',
    'TIPO TAREFA',
    'SERVIÇO TAREFA',
    'DATA SISTEMA',
    'DATA ATIVIDADE',
    'DATA ABERTURA',
    'DATA SOLUÇÃO',
    'ANALISTA',
    'RESPONSÁVEL PELO CHAMADO',
    'SOLICITANTE',
    'HORAS',
    'TEMPO (MINUTOS)',
    'ATIVIDADE INTERNA',
    'GRUPO SOLUÇÃO',
    'DESCRIÇÃO TAREFA',
    'DESCRIÇÃO DA SOLICITAÇÃO',
    'SOLUÇÃO',
  ];
  const CABECALHO_REQUERIMENTOS = [
    'CHAMADO',
    'CLIENTE',
    'MÓDULO',
    'DESCRIÇÃO',
    'H. FUNCIONAL',
    'H. TÉCNICO',
    'H. TOTAL',
    'TIPO COBRANÇA',
    'DATA ENVIO',
    'DATA APROVAÇÃO',
    'MÊS COBRANÇA',
    'VALOR TOTAL',
    'OBSERVAÇÃO',
  ];
  const CABECALHO_OBSERVACOES = [
    'TIPO',
    'PERÍODO',
    'OBSERVAÇÃO',
    'USUÁRIO',
    'DATA',
    'TIPO AJUSTE',
    'VALOR HORAS',
  ];

  const apontamento = (extra: Partial<ChamadoDoBanco> = {}): ChamadoDoBanco => ({
    mes: { ano: 2026, mes: 10 },
    fonte: 'apontamento',
    chamado: 'CH-1',
    tarefa: 'T-1',
    data: '2026-10-02T15:00:00Z',
    grupo: 'G-COMEX',
    itemConfiguracao: 'IC-1',
    analista: 'Analista A',
    solicitante: 'Solicitante A',
    descricaoTarefa: 'Ajuste',
    descricaoChamado: 'Relatório com erro',
    solucaoChamado: 'Corrigido',
    tipoChamado: 'IM',
    codResolucao: 'Consultoria (Banco=S| SLA=S)',
    empresa: 'ACME LTDA',
    categoria: 'Relatórios',
    estado: 'Fechado',
    dataSistema: '2026-10-11T15:00:00Z',
    dataAbertura: '2026-10-01T15:00:00Z',
    dataSolucao: '2026-10-12T15:00:00Z',
    responsavel: 'Responsável A',
    atividadeInterna: 'Não',
    minutos: 90,
    tickets: 0,
    ...extra,
  });
  const CHAMADOS: Record<string, ChamadoDoBanco[]> = {
    b1: [
      // Setembro já passou: o Excel traz só o mês de referência, como o legado
      apontamento({ mes: { ano: 2026, mes: 9 }, chamado: 'CH-SET', minutos: 15 }),
      apontamento(),
      apontamento({ chamado: 'CH-2', tarefa: 'T-2', responsavel: null, minutos: 30 }),
    ],
    b2: [
      apontamento({
        fonte: 'ticket',
        chamado: 'TK-1',
        tarefa: null,
        tipoChamado: 'RF',
        minutos: 0,
        tickets: 1,
      }),
    ],
  };
  const REQUERIMENTOS: Record<string, DetalheRequerimentoExcel> = {
    rq1: {
      horasFuncional: 1.5,
      horasTecnico: 0.5,
      horasTotal: 2,
      tipoCobranca: 'Banco de Horas',
      dataEnvio: '2026-10-02',
      dataAprovacao: '2026-10-05',
      mesCobranca: '10/2026',
      valorTotal: 300,
      observacao: 'Urgente',
    },
  };
  const montar = (bancos: SaldoParcialBanco[]) =>
    montarWorkbookBancos(bancos, CHAMADOS, {
      ...pt,
      empresa: 'ACME',
      requerimentos: REQUERIMENTOS,
    });
  const linhas = (wb: XLSX.WorkBook, aba: string) =>
    XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[aba], { header: 1, raw: true, defval: '' });

  describe('um banco só', () => {
    const wb = montar([BANCOS[0]]);
    const aba = linhas(wb, 'Consumo de Horas');

    it('as abas do legado: Consumo de Horas, Requerimentos e Observações, sem resumo', () => {
      expect(wb.SheetNames).toEqual(['Consumo de Horas', 'Requerimentos', 'Observações']);
    });

    it('as 22 colunas do legado, na mesma ordem, com o cabeçalho azul', () => {
      expect(aba[0]).toEqual(CABECALHO_LEGADO);
      const celula = wb.Sheets['Consumo de Horas'].A1;
      expect(celula.s.fill.fgColor.rgb).toBe('2563EB');
      expect(celula.s.font).toMatchObject({ bold: true, color: { rgb: 'FFFFFF' } });
    });

    it('cada apontamento do mês de referência com os campos do legado', () => {
      expect(aba.map((l) => l[0])).not.toContain('CH-SET');
      const ch1 = aba.find((l) => l[0] === 'CH-1')!;
      expect(ch1).toEqual([
        'CH-1',
        'Consultoria',
        'ACME LTDA',
        'Relatórios',
        'Fechado',
        'T-1',
        'IM',
        'IC-1',
        '11/10/2026',
        '02/10/2026',
        '01/10/2026',
        '12/10/2026',
        'Analista A',
        'Responsável A',
        'Solicitante A',
        90 / 1440,
        90,
        'Não',
        'G-COMEX',
        'Ajuste',
        'Relatório com erro',
        'Corrigido',
      ]);
      // Sem responsável pelo chamado, vale o analista, como no legado
      expect(aba.find((l) => l[0] === 'CH-2')![13]).toBe('Analista A');
    });

    it('HORAS em tempo do Excel ([h]:mm:ss) e o total de horas no fim', () => {
      const ws = wb.Sheets['Consumo de Horas'];
      expect(ws.P2.t).toBe('n');
      expect(ws.P2.s.numFmt).toBe('[h]:mm:ss');
      const total = aba.find((l) => l[14] === 'Total de Horas:')!;
      expect(total[15]).toBeCloseTo(120 / 1440);
      // Uma linha em branco antes do total
      expect(aba[aba.indexOf(total) - 1].every((c) => c === '')).toBe(true);
    });

    it('não traz o quadro do banco', () => {
      expect(aba.flat()).not.toContain('Baseline');
    });

    it('requerimentos do mês com os campos do legado', () => {
      const req = linhas(wb, 'Requerimentos');
      expect(req[0]).toEqual(CABECALHO_REQUERIMENTOS);
      expect(req[1]).toEqual([
        'RQ-1',
        'ACME',
        'Comex',
        '<b>Relatório</b>',
        '1:30',
        '0:30',
        '2:00',
        'Banco de Horas',
        '02/10/2026',
        '05/10/2026',
        '10/2026',
        300,
        'Urgente',
      ]);
    });

    it('observações e reajustes do mês, como Manual e Ajuste', () => {
      const obs = linhas(wb, 'Observações');
      expect(obs[0]).toEqual(CABECALHO_OBSERVACOES);
      expect(obs.slice(1)).toEqual([
        ['Manual', 'Outubro/2026', 'Janela de atualização', '', '', '', ''],
        ['Ajuste', 'Outubro/2026', 'Bônus do contrato', '', '', 'Entrada', '0:45'],
      ]);
    });
  });

  describe('vários bancos', () => {
    const wb = montar(BANCOS);

    it('uma aba de consumo por banco, com o nome do banco', () => {
      expect(wb.SheetNames).toEqual([
        'BANCO COMEX',
        'BANCO TICKETS',
        'Requerimentos',
        'Observações',
      ]);
      expect(linhas(wb, 'BANCO COMEX')[0]).toEqual(CABECALHO_LEGADO);
    });

    it('banco de tickets: o ticket entra e o total de tickets aparece', () => {
      const aba = linhas(wb, 'BANCO TICKETS');
      expect(aba.find((l) => l[0] === 'TK-1')![6]).toBe('RF');
      expect(aba.find((l) => l[14] === 'Total de Tickets:')![15]).toBe(1);
    });

    it('requerimentos e observações dizem de qual banco são', () => {
      expect(linhas(wb, 'Requerimentos')[0]).toEqual(['BANCO', ...CABECALHO_REQUERIMENTOS]);
      expect(linhas(wb, 'Requerimentos')[1][0]).toBe('BANCO COMEX');
      expect(linhas(wb, 'Observações')[0]).toEqual(['BANCO', ...CABECALHO_OBSERVACOES]);
    });
  });

  it('sem requerimento nem observação no mês: só a aba de consumo', () => {
    const wb = montarWorkbookBancos([BANCOS[1]], CHAMADOS, { ...pt, empresa: 'ACME' });
    expect(wb.SheetNames).toEqual(['Consumo de Horas']);
  });

  it('nome do arquivo como o do legado', () => {
    const arquivo = gerarExcelBancos([BANCOS[0]], CHAMADOS, {
      ...pt,
      empresa: 'ACME',
      requerimentos: REQUERIMENTOS,
    });
    expect(arquivo.name).toBe('Consumo de Horas ACME - Outubro 2026.xlsx');
  });

  it('nome de aba sem caracteres proibidos, até 31 e sem repetir', () => {
    const nomes = montarWorkbookBancos(
      [
        {
          ...BANCOS[1],
          bancoId: 'x1',
          nome: 'Banco: horas/tickets [especial] com nome muito longo',
        },
        {
          ...BANCOS[1],
          bancoId: 'x2',
          nome: 'Banco: horas/tickets [especial] com nome muito longo',
        },
      ],
      {},
      { ...pt, empresa: 'ACME' }
    ).SheetNames;
    expect(nomes.every((n) => n.length <= 31 && !/[:\\/?*[\]]/.test(n))).toBe(true);
    expect(new Set(nomes).size).toBe(2);
  });

  it('[bug] texto acima do limite da célula do Excel (32.767) é cortado e o arquivo é gerado', () => {
    // Uma descrição de tarefa com 37.027 caracteres fazia o xlsx lançar
    // "Text length must not exceed 32767 characters" e o Saldo Parcial não saía.
    const longo = 'd'.repeat(37027);
    const chamado = apontamento({ descricaoTarefa: longo, solucaoChamado: longo });
    const opcoesExcel = { ...pt, empresa: 'ACME' };
    expect(() => gerarExcelBancos([BANCOS[0]], { b1: [chamado] }, opcoesExcel)).not.toThrow();
    const celulas = linhas(
      montarWorkbookBancos([BANCOS[0]], { b1: [chamado] }, opcoesExcel),
      'Consumo de Horas'
    )
      .flat()
      .filter((c) => String(c).startsWith('ddd'));
    expect(celulas).toHaveLength(2);
    for (const c of celulas) {
      expect(c).toHaveLength(32767);
      expect(String(c).endsWith('[...]')).toBe(true);
    }
  });
});

describe('montarAbasBancosBook (abas de consumo do Excel do Book, formato mantido)', () => {
  const CHAMADOS: Record<string, ChamadoDoBanco[]> = {
    b1: [
      {
        mes: { ano: 2026, mes: 10 },
        fonte: 'apontamento',
        chamado: 'CH-1',
        tarefa: 'T-1',
        data: '2026-10-02T15:00:00Z',
        grupo: 'G-COMEX',
        itemConfiguracao: 'IC-1',
        analista: 'Analista A',
        solicitante: 'Solicitante A',
        descricaoTarefa: 'Ajuste',
        descricaoChamado: 'Relatório com erro',
        solucaoChamado: 'Corrigido',
        tipoChamado: 'IM',
        codResolucao: null,
        empresa: null,
        categoria: null,
        estado: null,
        dataSistema: null,
        dataAbertura: null,
        dataSolucao: null,
        responsavel: null,
        atividadeInterna: null,
        minutos: 90,
        tickets: 0,
      },
    ],
    b2: [],
  };
  const wb = montarAbasBancosBook(BANCOS, CHAMADOS, opcoes);
  const linhas = (aba: string) =>
    XLSX.utils.sheet_to_json<string[]>(wb.Sheets[aba], { header: 1, raw: false, defval: '' });

  it('uma aba de resumo e uma por banco', () => {
    // Nome de aba vai até 31 caracteres: a chave do teste é cortada
    const RESUMO = 'controleBancoHoras.saldoParcial.abaResumo'.slice(0, 31);
    expect(wb.SheetNames).toEqual([RESUMO, 'BANCO COMEX', 'BANCO TICKETS']);
    const resumo = linhas(RESUMO);
    expect(resumo[1]).toEqual(expect.arrayContaining(['BANCO COMEX', 'Set – Nov/2026', '−01:30']));
  });

  it('a aba do banco traz o quadro e os chamados, com data em Brasília e o total', () => {
    const aba = linhas('BANCO COMEX').map((l) => l.join('|'));
    expect(
      aba.some((l) => l.includes('controleBancoHoras.quadro.baseline') && l.includes('10:00'))
    ).toBe(true);
    expect(
      aba.some((l) => l.includes('controleBancoHoras.quadro.baseline') && l.includes('12:57'))
    ).toBe(true);
    expect(aba.some((l) => l.includes('Nov/2026 (controleBancoHoras.quadro.projetado)'))).toBe(
      true
    );
    const chamado = aba.find((l) => l.includes('CH-1'))!;
    expect(chamado).toContain('02/10/2026');
    expect(chamado).toContain('01:30');
    expect(chamado).toContain('Relatório com erro');
    expect(
      aba.some((l) => l.includes('controleBancoHoras.saldoParcial.total') && l.includes('01:30'))
    ).toBe(true);
  });
});
