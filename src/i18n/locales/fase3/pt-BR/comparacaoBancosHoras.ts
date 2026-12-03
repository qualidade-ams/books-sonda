/** Tela Comparação Legado x Novo (Fase 4) */
const comparacaoBancosHoras = {
  titulo: 'Comparação Legado x Novo',
  subtitulo:
    'O cálculo novo, em sombra, comparado com o que o cliente recebeu no Book em todos os meses fechados desde fev/2024, início dos apontamentos.',
  atualizadoEm: 'Atualizado em {{data}}',
  semRodada: 'A rotina do modo sombra ainda não rodou.',
  grupos: {
    conferem: 'Conferem',
    explicada: 'Explicadas',
    divergente: 'Divergentes',
    validada: 'Validadas',
    liberada: 'Liberadas',
  },
  situacoes: {
    identico: 'Idêntico',
    soma_confere: 'Soma confere',
    explicada: 'Explicada',
    divergente: 'Divergente',
  },
  situacoesMes: {
    igual: 'Igual',
    explicada: 'Explicada',
    divergente: 'Divergente',
  },
  semResultado: 'Sem resultado',
  validada: 'Validada',
  validadaPor: 'Validada por {{nome}} em {{data}}',
  validadaEm: 'Validada em {{data}}',
  liberada: 'Liberada',
  liberadaPor: 'Liberada por {{nome}} em {{data}}',
  liberadaEm: 'Liberada em {{data}}',
  liberadaTexto:
    'Book, imagem do e-mail e Saldo Parcial saem pelo modelo novo, um bloco por banco, desde {{mes}}.',
  liberadaTextoSemCorte:
    'Book, imagem do e-mail e Saldo Parcial saem pelo modelo novo, um bloco por banco.',
  erroRotina: 'Falha na última rodada: {{erro}}',
  buscar: 'Buscar empresa',
  ver: 'Ver a comparação de {{empresa}}',
  lista: 'Empresas em validação',
  carregando: 'Carregando a comparação',
  erro: 'Não foi possível carregar a comparação',
  vazio: {
    semDados: 'Nenhuma comparação para mostrar',
    semDadosDescricao:
      'A comparação aparece depois que a rotina do modo sombra roda no sync-api, para as empresas em Legado com mês fechado desde fev/2024.',
    filtro: 'Nenhuma empresa encontrada',
  },
  colunas: {
    empresa: 'Empresa',
    bancos: 'Bancos',
    meses: 'Meses',
    consumoLegado: 'Consumo legado',
    consumoNovo: 'Consumo novo',
    diferenca: 'Diferença',
  },
  criterio: {
    umBanco: '1 banco:',
    umBancoTexto: 'consumo, saldo e repasse iguais ao legado.',
    varios: 'Vários bancos:',
    variosTexto: 'a soma do consumo dos bancos igual ao consumo do legado.',
  },
  detalhe: {
    meses: {
      um: '{{n}} mês comparado',
      varios: '{{n}} meses comparados',
    },
    atualizado: 'atualizado em {{data}}',
    mesAMes: 'Mês a mês',
    verDiferencas: 'Ver as diferenças de {{mes}}',
    diferencasEm: 'Diferenças em {{mes}}',
    mostrando: 'Mostrando {{n}} de {{total}} itens com diferença',
    semItens:
      'A diferença deste mês não vem de apontamentos nem de tickets: está em requerimentos, reajustes ou no saldo.',
    origemSaldo: 'saldo herdado de {{mes}}',
    ticketsNaoContam: 'Não conta: os bancos deste mês são só de horas',
    ticketsNaoContamNota:
      '— nos tickets: os bancos do mês são só de horas, e o modelo novo não conta ticket neles. O legado soma os tickets fechados mesmo sem contrato de tickets; a diferença não entra na situação.',
    carregando: 'Carregando os meses',
    erro: 'Não foi possível carregar os meses',
    acima24h:
      'Tarefa com {{novo}} no Aranda ({{dias}} e {{resto}}). O legado lê só as horas e os minutos da duração e ignora o dia: contou {{legado}}, {{perdido}} a menos.',
    dias: { um: '{{n}} dia', varios: '{{n}} dias' },
    alteradaEm: 'Alterada no Aranda em {{data}}',
    legadoNaoGuarda: 'O legado não guarda a duração de cada tarefa',
    duracaoAlterada: {
      mais: 'O novo conta {{minutos}} a mais nestas tarefas, alteradas no Aranda depois do fechamento do legado ({{data}}). O legado contou a duração de antes da alteração, que não fica guardada: o histórico das tarefas no Aranda mostra qual mudou. Chamados: {{chamados}}.',
      menos:
        'O novo conta {{minutos}} a menos nestas tarefas, alteradas no Aranda depois do fechamento do legado ({{data}}). O legado contou a duração de antes da alteração, que não fica guardada: o histórico das tarefas no Aranda mostra qual mudou. Chamados: {{chamados}}.',
    },
    chamadoAlteradoEm: '{{chamado}} (alterado em {{data}})',
  },
  composicao: {
    titulo: 'Por que o saldo difere',
    resumo: 'Saldo {{legado}} no legado e {{novo}} no novo: diferença de {{diferenca}}.',
    recalcular:
      'Este mês foi calculado antes da explicação do saldo. Recalcule para ver de onde vem a diferença.',
    partes: {
      herdado:
        'Herdado de {{mes}}: o repasse de {{mes}} foi {{legado}} no legado e {{novo}} no novo.',
      herdadoPercentual:
        'Herdado de {{mes}}: o saldo de {{mes}} diferia em {{saldoAnterior}}, e o repasse de {{percentual}}% trouxe {{valor}} para este mês ({{legado}} no legado, {{novo}} no novo).',
      repasse_recebido:
        'Repasse recebido do mês anterior: {{legado}} no legado e {{novo}} no novo.',
      legado_sem_repasse:
        'O legado recebeu {{recebido}} de repasse, mas {{mes}} repassou {{repassado}} no próprio legado.',
      legadoForaDeOrdem:
        'O legado fechou {{mesAtual}} em {{fechadoEm}}, antes de fechar {{mes}} em {{anteriorFechadoEm}}: recebeu {{recebido}} de repasse em vez dos {{repassado}} de {{mes}}.',
      novo_sem_repasse:
        'O novo recebeu {{recebido}} de repasse, mas {{mes}} repassou {{repassado}} no novo.',
      baseline: 'Baseline: {{legado}} no legado e {{novo}} no novo.',
      reajustes: 'Reajustes do mês: {{legado}} no legado e {{novo}} no novo.',
      consumo: 'Consumo do mês: {{legado}} no legado e {{novo}} no novo.',
      consumoChamados: 'Consumo do mês: {{legado}} no legado e {{novo}} no novo, em {{chamados}}.',
      requerimentos: 'Requerimentos do mês: {{legado}} no legado e {{novo}} no novo.',
      sem_causa: 'Sem causa identificada na conta do saldo.',
    },
    chamado: 'chamado {{chamado}}',
    chamadoComTarefas: 'chamado {{chamado}} ({{tarefas}})',
    maisChamados: { um: 'mais {{n}} chamado', varios: 'mais {{n}} chamados' },
  },
  resumo: {
    identico: 'Consumo, saldo e repasse iguais ao legado em todos os meses comparados.',
    soma_confere: 'A soma dos bancos é igual ao consumo do legado em todos os meses comparados.',
    explicada:
      'As diferenças têm explicação: correções do modelo novo ou justificativa da área. A empresa pode ser validada.',
    divergente: {
      um: '{{n}} mês tem diferença sem explicação. Corrija a causa (De-para, Regras de contagem, cadastro do banco) e recalcule, ou explique a diferença no mês.',
      varios:
        '{{n}} meses têm diferença sem explicação. Corrija a causa (De-para, Regras de contagem, cadastro do banco) e recalcule, ou explique a diferença em cada mês.',
    },
  },
  justificativa: {
    explicar: 'Explicar diferença',
    trocar: 'Trocar explicação',
    explicarDeNovo: 'Explicar de novo',
    remover: 'Remover explicação',
    titulo: 'Explicada pela área',
    explicadaPelaArea: 'explicada pela área',
    naoVale: 'Esta explicação não vale mais: os números do mês mudaram depois que ela foi escrita.',
    por: 'Por {{nome}} em {{data}}',
    em: 'Em {{data}}',
    tituloDialogo: 'Explicar a diferença de {{mes}}?',
    descricao:
      'Use quando a causa não pode ser corrigida no cadastro nem no Aranda. A explicação fica registrada com seu nome e a data.',
    contaComoExplicada:
      'O mês passa a contar como Explicada, e a empresa pode ser validada quando não sobrar mês Divergente',
    voltaSeMudar:
      'Se um próximo cálculo mudar os números do mês, a explicação deixa de valer e o mês volta para Divergente',
    texto: 'Explicação',
    placeholder: 'Ex.: o chamado foi fechado no Aranda e não pode ser corrigido',
    removerTitulo: 'Remover a explicação de {{mes}}?',
    voltaDivergente: 'O mês volta para Divergente no próximo cálculo, que começa agora',
  },
  acoes: {
    recalcular: 'Recalcular',
    recalculando: 'Recalculando',
    validar: 'Marcar como validada',
    desfazer: 'Desfazer validação',
    liberar: 'Liberar',
    voltar: 'Voltar para legado',
    verBookTeste: 'Ver Book de teste',
    enviarSaldoTeste: 'Enviar Saldo Parcial de teste para mim',
  },
  colunasMes: {
    mes: 'Mês',
    consumoLegado: 'Consumo legado',
    consumoNovo: 'Consumo novo',
    somaBancos: 'Soma dos bancos',
    diferenca: 'Diferença',
    saldo: 'Saldo legado / novo',
    repasse: 'Repasse legado / novo',
    tickets: 'Tickets legado / novo',
    porBanco: 'Por banco',
  },
  colunasItem: {
    chamado: 'Chamado',
    tarefa: 'Tarefa',
    data: 'Data',
    grupo: 'Grupo do Aranda',
    legado: 'Legado',
    novo: 'Novo',
    motivo: 'Motivo',
  },
  explicado: 'Explicado',
  semExplicacao: 'Sem explicação',
  motivos: {
    acima_24h: 'Apontamento acima de 24 h: o legado lê só as horas e os minutos e ignora os dias',
    fuso: 'Fuso de Brasília: o legado conta o mês em UTC',
    depois_do_fechamento: 'Lançado ou alterado no Aranda depois do fechamento do legado',
    removido_do_aranda: 'Saiu do Aranda depois do fechamento do legado',
    organizacao_so_no_novo: 'Organização vinculada só no cadastro novo',
    organizacao_curinga: 'O legado achou a organização por curinga (_ ou %)',
    codigo_trocado: 'Código de resolução trocado no Aranda depois do fechamento do legado',
    regra_do_legado: 'O legado mudou os códigos que contam depois de fechar o mês',
    lancado_depois_do_mes:
      'Lançado no Aranda no mês seguinte ao da atividade: o legado trata como retroativo',
    duracao_alterada:
      'Duração alterada no Aranda depois do fechamento do legado: o legado contou a duração de antes',
    retroativo_descartado:
      'Retroativo descartado na Quarentena do legado: o item entrou no fechamento sem somar no consumo',
    retroativo_aprovado:
      'Retroativo aprovado na Quarentena do legado: o legado lançou como reajuste, não como consumo do mês',
    organizacao_fora_do_cadastro: 'Organização que falta no cadastro novo da empresa',
    codigo_sem_regra: 'Código de resolução que não conta nas Regras de contagem',
    fora_do_escopo: 'Nenhum banco da empresa recebe este grupo',
    sem_motivo: 'Sem motivo identificado',
  },
  validar: {
    titulo: 'Validar {{empresa}}?',
    descricao: 'Fica registrado que a área conferiu a comparação dos meses acima.',
    caiValidacao: 'Se um mês novo divergir, a validação cai e a empresa volta para Divergente',
    clienteContinua:
      'O cliente continua recebendo o Book e o Saldo Parcial do legado até a liberação',
  },
  desfazer: {
    titulo: 'Desfazer a validação de {{empresa}}?',
    motivo: 'Motivo',
    placeholder: 'Ex.: o Book de setembro foi retificado',
  },
  liberar: {
    titulo: 'Liberar {{empresa}}?',
    descricao: 'A partir de {{mes}}, o cliente recebe o Book e o Saldo Parcial pelo modelo novo.',
    descricaoSemCorte: 'O cliente passa a receber o Book e o Saldo Parcial pelo modelo novo.',
    saldoUmBanco: 'O saldo continua do último Book do legado ({{mes}})',
    saldoVarios:
      'Cada banco parte do saldo do modelo novo. A diferença para o saldo do legado ({{mes}}) vai para o Banco padrão',
    blocoPorBanco:
      'Book, imagem do e-mail e Saldo Parcial passam a ter um bloco por banco que o cliente vê',
    booksEnviados: 'Os Books já enviados não mudam',
    controleConsulta: 'O Controle atual fica só para consulta desta empresa',
  },
  voltar: {
    titulo: 'Voltar {{empresa}} para o legado?',
    descricao:
      'O cliente volta a receber o Book e o Saldo Parcial do legado a partir do próximo envio.',
    lancamentos:
      '{{reajustes}} e {{observacoes}} lançados no Controle novo vão para o Controle atual',
    reajustes: { um: '{{n}} reajuste', varios: '{{n}} reajustes' },
    observacoes: { um: '{{n}} observação', varios: '{{n}} observações' },
    booksEnviados: 'Os Books já enviados pelo modelo novo continuam como foram enviados',
    validacaoDesfeita: 'A validação é desfeita e a empresa volta para a comparação',
    motivo: 'Motivo',
    placeholder: 'Ex.: o Book de outubro saiu com o banco errado',
  },
  bookTeste: {
    voltar: 'Voltar para a empresa',
    subtitulo: 'Book de teste · consumo por banco de {{mes}}',
    aviso:
      'Calculado agora pelo modelo novo, como sairia no Book. Nada é gravado, nenhum mês é fechado e o cliente não recebe nada.',
    carregando: 'Calculando o Book de teste',
    erro: 'Não foi possível calcular o Book de teste',
    vazio: 'A empresa não tem banco que o cliente vê',
  },
  exportar: {
    arquivo: 'comparacao-legado-novo',
    descricao: {
      um: 'Exporta {{n}} empresa, dos filtros aplicados',
      varios: 'Exporta {{n}} empresas, dos filtros aplicados',
    },
    descricaoEmpresa: 'Exporta o mês a mês e as diferenças de {{empresa}}',
    abaDiferencas: 'Diferenças',
    colunas: {
      ticketsLegado: 'Tickets legado',
      ticketsNovo: 'Tickets novo',
      validadaPor: 'Validada por',
      validadaEm: 'Validada em',
      calculadoEm: 'Calculado em',
      erro: 'Erro da rotina',
      legado: 'legado',
      novo: 'novo',
      requerimentos: 'Requerimentos',
      reajustes: 'Reajustes',
      saldo: 'Saldo',
      repasse: 'Repasse',
      excedente: 'Excedente',
      tickets: 'Tickets',
      horas: 'Horas',
      origemSaldo: 'Saldo herdado de',
      explicado: 'Explicação',
    },
  },
};

export default comparacaoBancosHoras;
