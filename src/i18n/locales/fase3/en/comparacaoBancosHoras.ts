/** Legacy x New Comparison screen (Phase 4) */
const comparacaoBancosHoras = {
  titulo: 'Legacy x New Comparison',
  subtitulo:
    'The new calculation, in shadow mode, compared with what the client received in the Book in every closed month since Feb/2024, when time entries began.',
  atualizadoEm: 'Updated on {{data}}',
  semRodada: 'The shadow mode routine has not run yet.',
  grupos: {
    conferem: 'Matching',
    explicada: 'Explained',
    divergente: 'Divergent',
    validada: 'Validated',
    liberada: 'Released',
  },
  situacoes: {
    identico: 'Identical',
    soma_confere: 'Sum matches',
    explicada: 'Explained',
    divergente: 'Divergent',
  },
  situacoesMes: {
    igual: 'Equal',
    explicada: 'Explained',
    divergente: 'Divergent',
  },
  semResultado: 'No result',
  validada: 'Validated',
  validadaPor: 'Validated by {{nome}} on {{data}}',
  validadaEm: 'Validated on {{data}}',
  liberada: 'Released',
  liberadaPor: 'Released by {{nome}} on {{data}}',
  liberadaEm: 'Released on {{data}}',
  liberadaTexto:
    'Book, e-mail image and Partial Balance come from the new model, one block per bank, since {{mes}}.',
  liberadaTextoSemCorte:
    'Book, e-mail image and Partial Balance come from the new model, one block per bank.',
  erroRotina: 'Last run failed: {{erro}}',
  buscar: 'Search company',
  ver: 'See the comparison of {{empresa}}',
  lista: 'Companies under validation',
  carregando: 'Loading the comparison',
  erro: 'Could not load the comparison',
  vazio: {
    semDados: 'No comparison to show',
    semDadosDescricao:
      'The comparison shows up after the shadow mode routine runs in the sync-api, for the Legacy companies with a closed month since Feb/2024.',
    filtro: 'No company found',
  },
  colunas: {
    empresa: 'Company',
    bancos: 'Banks',
    meses: 'Months',
    consumoLegado: 'Legacy usage',
    consumoNovo: 'New usage',
    diferenca: 'Difference',
  },
  criterio: {
    umBanco: '1 bank:',
    umBancoTexto: 'usage, balance and carry-over equal to the legacy.',
    varios: 'Several banks:',
    variosTexto: 'the sum of the banks usage equal to the legacy usage.',
  },
  detalhe: {
    meses: {
      um: '{{n}} month compared',
      varios: '{{n}} months compared',
    },
    atualizado: 'updated on {{data}}',
    mesAMes: 'Month by month',
    verDiferencas: 'See the differences of {{mes}}',
    diferencasEm: 'Differences in {{mes}}',
    mostrando: 'Showing {{n}} of {{total}} items with differences',
    semItens:
      'The difference of this month does not come from time entries or tickets: it is in requests, adjustments or the balance.',
    origemSaldo: 'balance carried from {{mes}}',
    ticketsNaoContam: 'Not counted: the banks of this month are hours only',
    ticketsNaoContamNota:
      '— in tickets: the banks of the month are hours only, and the new model does not count tickets in them. The legacy adds up closed tickets even without a tickets contract; the difference does not affect the status.',
    carregando: 'Loading the months',
    erro: 'Could not load the months',
  },
  resumo: {
    identico: 'Usage, balance and carry-over equal to the legacy in all compared months.',
    soma_confere: 'The sum of the banks equals the legacy usage in all compared months.',
    explicada:
      'The differences are explained: fixes of the new model or the team’s justification. The company can be validated.',
    divergente: {
      um: '{{n}} month has an unexplained difference. Fix the cause (Group mapping, Counting rules, bank register) and recalculate, or explain the difference in the month.',
      varios:
        '{{n}} months have unexplained differences. Fix the cause (Group mapping, Counting rules, bank register) and recalculate, or explain the difference in each month.',
    },
  },
  justificativa: {
    explicar: 'Explain difference',
    trocar: 'Change explanation',
    explicarDeNovo: 'Explain again',
    remover: 'Remove explanation',
    titulo: 'Explained by the team',
    explicadaPelaArea: 'explained by the team',
    naoVale:
      'This explanation no longer applies: the month’s numbers changed after it was written.',
    por: 'By {{nome}} on {{data}}',
    em: 'On {{data}}',
    tituloDialogo: 'Explain the difference in {{mes}}?',
    descricao:
      'Use it when the cause cannot be fixed in the register or in Aranda. The explanation is recorded with your name and the date.',
    contaComoExplicada:
      'The month counts as Explained, and the company can be validated once no month is Divergent',
    voltaSeMudar:
      'If a later calculation changes the month’s numbers, the explanation stops applying and the month goes back to Divergent',
    texto: 'Explanation',
    placeholder: 'E.g.: the ticket was closed in Aranda and cannot be fixed',
    removerTitulo: 'Remove the explanation of {{mes}}?',
    voltaDivergente: 'The month goes back to Divergent in the next calculation, which starts now',
  },
  acoes: {
    recalcular: 'Recalculate',
    recalculando: 'Recalculating',
    validar: 'Mark as validated',
    desfazer: 'Undo validation',
    liberar: 'Release',
    voltar: 'Return to legacy',
    verBookTeste: 'View test Book',
    enviarSaldoTeste: 'Send me a test Partial Balance',
  },
  colunasMes: {
    mes: 'Month',
    consumoLegado: 'Legacy usage',
    consumoNovo: 'New usage',
    somaBancos: 'Sum of the banks',
    diferenca: 'Difference',
    saldo: 'Balance legacy / new',
    repasse: 'Carry-over legacy / new',
    tickets: 'Tickets legacy / new',
    porBanco: 'Per bank',
  },
  colunasItem: {
    chamado: 'Ticket',
    data: 'Date',
    grupo: 'Aranda group',
    legado: 'Legacy',
    novo: 'New',
    motivo: 'Reason',
  },
  explicado: 'Explained',
  semExplicacao: 'Unexplained',
  motivos: {
    acima_24h: 'Time entry over 24 h: the legacy loses the whole days',
    fuso: 'Brasília time zone: the legacy counts the month in UTC',
    depois_do_fechamento: 'Entered or changed in Aranda after the legacy closing',
    removido_do_aranda: 'Removed from Aranda after the legacy closing',
    organizacao_so_no_novo: 'Organization linked only in the new register',
    organizacao_curinga: 'The legacy matched the organization by wildcard (_ or %)',
    codigo_trocado: 'Resolution code changed in Aranda after the legacy closing',
    regra_do_legado: 'The legacy changed the codes that count after closing the month',
    lancado_depois_do_mes:
      'Entered in Aranda in the month after the activity: the legacy treats it as retroactive',
    organizacao_fora_do_cadastro: 'Organization missing in the new company register',
    codigo_sem_regra: 'Resolution code that does not count in the Counting rules',
    fora_do_escopo: 'No bank of the company receives this group',
    sem_motivo: 'No reason identified',
  },
  validar: {
    titulo: 'Validate {{empresa}}?',
    descricao: 'It is recorded that the team checked the comparison of the months above.',
    caiValidacao:
      'If a new month diverges, the validation is dropped and the company goes back to Divergent',
    clienteContinua:
      'The client keeps receiving the legacy Book and Partial Balance until the release',
  },
  desfazer: {
    titulo: 'Undo the validation of {{empresa}}?',
    motivo: 'Reason',
    placeholder: 'E.g.: the September Book was rectified',
  },
  liberar: {
    titulo: 'Release {{empresa}}?',
    descricao:
      'From {{mes}} on, the client receives the Book and the Partial Balance from the new model.',
    descricaoSemCorte:
      'The client starts receiving the Book and the Partial Balance from the new model.',
    saldoUmBanco: 'The balance continues from the last legacy Book ({{mes}})',
    saldoVarios:
      'Each bank starts from the new model balance. The difference to the legacy balance ({{mes}}) goes to the default bank',
    blocoPorBanco: 'Book, e-mail image and Partial Balance get one block per bank the client sees',
    booksEnviados: 'Books already sent do not change',
    controleConsulta: 'The current Control becomes read-only for this company',
  },
  voltar: {
    titulo: 'Return {{empresa}} to the legacy?',
    descricao:
      'The client receives the legacy Book and Partial Balance again from the next delivery.',
    lancamentos:
      '{{reajustes}} and {{observacoes}} posted in the new Control go to the current Control',
    reajustes: { um: '{{n}} adjustment', varios: '{{n}} adjustments' },
    observacoes: { um: '{{n}} note', varios: '{{n}} notes' },
    booksEnviados: 'Books already sent from the new model stay as they were sent',
    validacaoDesfeita: 'The validation is undone and the company returns to the comparison',
    motivo: 'Reason',
    placeholder: 'E.g.: the October Book went out with the wrong bank',
  },
  bookTeste: {
    voltar: 'Back to the company',
    subtitulo: 'Test Book · usage per bank for {{mes}}',
    aviso:
      'Calculated now by the new model, as it would appear in the Book. Nothing is saved, no month is closed and the client receives nothing.',
    carregando: 'Calculating the test Book',
    erro: 'Could not calculate the test Book',
    vazio: 'The company has no bank the client sees',
  },
  exportar: {
    arquivo: 'legacy-new-comparison',
    descricao: {
      um: 'Exports {{n}} company, from the applied filters',
      varios: 'Exports {{n}} companies, from the applied filters',
    },
    descricaoEmpresa: 'Exports the month by month and the differences of {{empresa}}',
    abaDiferencas: 'Differences',
    colunas: {
      ticketsLegado: 'Legacy tickets',
      ticketsNovo: 'New tickets',
      validadaPor: 'Validated by',
      validadaEm: 'Validated on',
      calculadoEm: 'Calculated on',
      erro: 'Routine error',
      legado: 'legacy',
      novo: 'new',
      requerimentos: 'Requests',
      reajustes: 'Adjustments',
      saldo: 'Balance',
      repasse: 'Carry-over',
      excedente: 'Overage',
      tickets: 'Tickets',
      horas: 'Hours',
      origemSaldo: 'Balance carried from',
      explicado: 'Explanation',
    },
  },
};

export default comparacaoBancosHoras;
