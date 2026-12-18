# Modelagem da Fase 7: religação dos demais módulos à tabela nova de empresas

Versão 0.2, 17/12/2026: aprovada (P1 a P10 como propostas, seção 11). C0 entregue na migration `20261217000001_fase7_c0_base_religacao.sql`. C1: migration `20261217000003_fase7_c1_chaves_empresas.sql` (FKs novas) e a lista compartilhada lendo `empresas`; os parâmetros de banco do legado são juntados por id a partir da tabela antiga (P1). O status `suspenso` saiu da lista, dos filtros de Clientes e Histórico e da tela atual de empresas; nos contadores do Dashboard (`useEstatisticasEmpresas`, aba Empresas) sai na C5. C2: migration `20261217000004_fase7_c2_chave_requerimentos.sql` (FK nova em `requerimentos.cliente_id`); Requerimentos e Faturamento leem o cliente (nome, tipo de cobrança, AMS, status) de `empresas`. A segmentação do formulário segue no cadastro antigo (parâmetro de banco do legado, P1) e o `requerimentosBookService` (nome e `tipo_contrato` no Book) fica para a C4. C3: migration `20261217000005_fase7_c3_chaves_disparos.sql` (FKs novas em `controle_mensal` e `historico_disparos`); Disparos de Books e Histórico leem `empresas` com lista explícita de colunas (`src/services/empresaFormatoAntigo.ts`), e os nomes antigos voltam por alias do PostgREST (`vigencia_inicial:vigencia_inicio`, `vigencia_final:vigencia_fim`, `anexo:book_anexo`); filtros usam os nomes novos. C4a (P3): migration `20261217000006_fase7_c4a_usuario_tecnico_pdf.sql` cria o grupo "PDF do Book (usuário técnico)" (só ver Empresas e Organograma); a função `api/pdf/generate` confere o token de quem pede (tela: usuário logado; sync-api: o próprio usuário técnico) e abre a rota do PDF com a sessão do usuário técnico (`PDF_USUARIO_EMAIL`, entrada sem senha por link gerado com a chave de serviço), trocando o Authorization só nas chamadas à API REST do Supabase. Ler com a sessão de quem pede foi descartado: quatro grupos com Books não têm Organograma. As leituras sem login seguem abertas; a C4b troca as leituras do Book para `empresas`. C4b: migration `20261218000001_fase7_c4b_chaves_books.sql` (FKs novas em `books` e `book_generation_queue`); os Books leem nome, status, AMS, tipo de book, e-mails (organogramas) e meta de SLA de `empresas`, e os produtos da view `empresas_produtos_derivados`. Tipo de contrato, baseline, apuração e a vigência do banco antigo continuam vindo de `empresas_clientes` (P1), por `src/services/empresaParametrosLegado.ts`; as leituras só de parâmetro do legado (consumo antigo, segmentação) ficam como estão. `geracaoBooks.cjs` regerado. C5 (sem migration): o sync-api lê de `empresas` o e-mail do Customer Success (IC inativos e cópia do Saldo Parcial) e, na detecção de retroativos, o nome e o tipo de cobrança; o período de apuração segue do cadastro antigo (P1). O Dashboard (aba Empresas) lê `empresas` e a view de produtos, e o contador de `suspenso` saiu (P5); vigência (`vigencia_final:vigencia_fim`), pré-carga, Auditoria e Inconsistências leem `empresas`. C6 (fechamento): migration `20261218000002_fase7_c6_chaves_banco_legado.sql` (chave para `empresas` nas 12 tabelas do banco de horas antigo), lista para a Fase 8 e roteiro de teste rápido (seções 12 e 13).

Base:

- Especificação v2.0: seções 7.1 (princípios), 7.2 (Fase 7), 7.3 (sincronização), 9.1 (fora de escopo) e anexo B.3 (teste rápido por tela);
- `Modelagem_Fase3.md`, seção 3 (as FKs passam de `empresas_clientes` para `empresas` na religação), e `Modelagem_Fase6.md` (virada do cadastro, sincronização nova → atual);
- levantamento do código e de produção em 17/12/2026 (seção 2).

---

## 1. O que a Fase 7 entrega

| Entra                                                                                                                                       | Fica para depois                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Cada módulo que lê a **identidade** da empresa (nomes, status, e-mails, configuração de Book, tipo de cobrança, AMS) passa a ler `empresas` | Apagar `empresas_clientes`, `empresa_produtos` e a sincronização nova → atual (Fase 8)      |
| Produtos COMEX/FISCAL/GALLERY lidos das soluções (`empresas_solucoes` + `taxa_fiscal` e `taxa_gallery`), com a mesma regra da sincronização | Tirar as telas antigas do menu (Fase 8)                                                     |
| FKs das 26 tabelas filhas passam a apontar para `empresas` (seção 4)                                                                        | Trocar o cruzamento com o Aranda pelo nome por organizações (P2)                            |
| Funções e view do banco que leem `empresas_clientes` passam a ler `empresas`                                                                | Reconstruir volumetria, SLA, backlog, pesquisas, Elogios e Pesquisas (spec 9.1: só religar) |
| Código morto de escrita do cadastro antigo sai                                                                                              | Requerimentos, Faturamento e Dashboard: só trocam a fonte, sem mudar regra (spec 9.1)       |

**Regra geral:** para o usuário nada muda (spec 7.2). A sincronização nova → atual continua ligada a fase inteira, então cada módulo pode ser religado sozinho, e voltar atrás é só reverter o código daquele módulo.

**O que não é religado:** os parâmetros de banco do legado (tipo de contrato, período de apuração, baseline, repasse, segmentação). Eles só existem em `empresas_clientes`, estão congelados desde a Fase 6 (P3) e servem ao cálculo antigo: Controle de Banco de Horas, Ajustes Retroativos, Auditoria e Saldo Parcial antigos, e a página de consumo dos Books gerados antes da liberação. Essas leituras ficam como estão até a Fase 8 (P1).

---

## 2. Situação em 17/12/2026 (produção e código)

**Dados:** 191 empresas nas duas tabelas, com os mesmos ids. Nenhuma linha das 26 tabelas filhas aponta para uma empresa que não exista em `empresas`. Trocar as FKs não exige conversão.

**Empresas no modelo antigo:** nenhuma ativa com AMS (B7). Continuam em `legado` 26 ativas sem AMS (sem banco) e as inativas.

**Código:** cerca de 124 consultas em 45 arquivos leem `empresas_clientes` ou `empresa_produtos`. Edge Functions e `api/` não leem nenhuma das duas.

| Módulo                                                | Consultas | Observação                                                                                      |
| ----------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| Lista compartilhada `useEmpresas()` e cadastro antigo | 20        | Alimenta ~25 telas (filtros e selects de empresa). As 7 escritas não têm mais tela que as chame |
| Books (geração, visualização e PDF)                   | 24        | Parte é identidade, parte é parâmetro de banco do legado. O PDF lê como `anon` (sem login)      |
| Disparos de Books e Histórico                         | 20        | `select('*')`; usa `vigencia_inicial`/`vigencia_final` e `anexo` (nomes antigos)                |
| Banco de horas antigo (Controle, retroativos)         | 17        | Quase tudo parâmetro de banco do legado: **não religa** (P1)                                    |
| Requerimentos e Faturamento                           | 9         | Embutido `empresas_clientes!cliente_id`; segmentação do legado no formulário                    |
| Dashboard, estatísticas, vigência, pré-carga          | 5         | Status `suspenso` (não existe mais), produtos, vigência                                         |
| sync-api (código próprio)                             | 5         | Chave de serviço: o RLS não o afeta                                                             |
| Pesquisas, Taxas, Auditoria, Clientes                 | 4 cada    | Taxas lê `empresa_produtos` embutido                                                            |
| Saldo Parcial antigo                                  | 3         | Parâmetro de banco do legado: **não religa** (P1)                                               |
| Plano de ação, Organograma do Book, Elogios           | 1 a 2     | Organograma lê os e-mails de CS, comercial e TM                                                 |

**Dois portadores escondidos:**

- `useEmpresas()` (via `empresasClientesService.listarEmpresasPaginado`) entrega a lista de empresas a cerca de 25 telas. Trocá-lo religa muitas telas de uma vez.
- Os pacotes `sync-api/vendor/geracaoBooks.cjs` e `saldoParcial.cjs` embutem services do `src`. Toda etapa que mexer nesses services regera os pacotes, e o sync-api é publicado depois do merge.

**Banco:** 27 FKs para `empresas_clientes` (26 tabelas filhas mais a consolidadora). A view `books_com_empresa` e as funções `buscar_books_por_periodo`, `buscar_historico_com_anexos`, `gerar_caminho_anexo`, `notificacoes_nome_empresa`, `validar_limite_anexos_empresa` e `user_has_baseline_permission` leem `empresas_clientes`. Dessas, só a view e três funções passam para `empresas` na C0: `buscar_historico_com_anexos` (colunas que não existem em `empresas_clientes` nem em `historico_disparos`) e `validar_limite_anexos_empresa` (coluna e tabelas que não existem) já estão quebradas e sem uso, e saem na Fase 8; `user_has_baseline_permission` é do baseline legado (P1). As funções de sincronização e conferência (`sinc_*`, `conferir_sincronizacao_empresas`, `sync_percentual_repasse_*`) ficam até a Fase 8.

---

## 3. Mapa de colunas: legado → novo

| Lido hoje em `empresas_clientes` / `empresa_produtos`                                                                                                                                                                                                                                                            | Em `empresas`                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nome_completo`, `nome_abreviado`, `status`, `email_gestor`, `email_comercial`, `email_tm`, `tem_ams`, `em_projeto`, `tipo_book`, `book_personalizado`, `template_padrao`, `link_sharepoint`, `empresa_consolidadora_id`, `meta_sla_percentual`, `quantidade_minima_chamados_sla`, `tipo_cobranca`, `observacao` | mesmo nome                                                                                                                                                                                                                            |
| `vigencia_inicial`, `vigencia_final`                                                                                                                                                                                                                                                                             | `vigencia_inicio`, `vigencia_fim`                                                                                                                                                                                                     |
| `anexo`                                                                                                                                                                                                                                                                                                          | `book_anexo`                                                                                                                                                                                                                          |
| `empresa_produtos.produto` (COMEX, FISCAL, GALLERY)                                                                                                                                                                                                                                                              | derivado: COMEX se a solução COMEX está vigente; com a FISCAIS vigente, FISCAL pela `taxa_fiscal` (e-docs) e GALLERY pela `taxa_gallery`, podendo ser as duas (mesma regra de `sinc_empresa_para_legado`, migration `20261217000002`) |
| status `suspenso`                                                                                                                                                                                                                                                                                                | não existe (D-13): sai dos filtros e contadores (P5)                                                                                                                                                                                  |
| `tipo_contrato`, `periodo_apuracao`, `inicio_vigencia`, `dia_inicio/fim_apuracao`, `baseline_*`, `percentual_*`, `possui_repasse_especial`, `tipo_repasse_especial`, `ciclos_para_zerar`, `duracao_periodo_meses`, `periodos_ate_zerar`, `ciclo_atual`, `segmentacao_config`, `baseline_segmentado`              | **não existem**: parâmetros de banco do legado, lidos da tabela antiga congelada até a Fase 8 (P1)                                                                                                                                    |

---

## 4. Como trocar sem quebrar

**FKs: a nova ao lado da antiga.** O embutido do Supabase (`books → empresas_clientes(...)`) depende da FK. Se a FK trocar de alvo antes do código, a tela quebra (foi o 400 da lista de Empresas em 16/12). Por isso:

1. a migration de cada etapa **acrescenta** uma FK `<coluna> → empresas(id)` às tabelas filhas daquele módulo, sem tirar a antiga. Uma coluna pode ter duas FKs para tabelas diferentes, e o embutido antigo continua resolvendo;
2. o código passa a embutir `empresas(...)`;
3. a FK antiga sai na Fase 8, junto com a tabela (P7).

O `ON DELETE` da FK nova copia o da antiga. Na prática não dispara: `empresas` não tem exclusão física (Fase 6).

**Produtos:** uma view `empresas_produtos_derivados (empresa_id, produto)` com a regra da seção 3, `security_invoker` (segue o RLS de `empresas_solucoes`). Taxas, Dashboard e o Book leem dela no lugar de `empresa_produtos` (P6).

**RLS de `empresas`:** só lê quem tem `view` na tela Empresas. Hoje todos os grupos que usam Books, Requerimentos, Elogios, Pesquisas, Taxas e Clientes já têm. A exceção é **Arquitetura**, que só vê o Dashboard (P4). O sync-api usa a chave de serviço e não é afetado.

**PDF do Book:** o Puppeteer abre `/pdf/book/:id` sem login e lê como `anon`. `empresas` não tem leitura para `anon`. Religar o Book sem resolver isso tira os dados da empresa do PDF (P3).

**Testes:** o banco falso dos testes não confere relações (foi o que deixou passar o 400). Cada etapa ganha teste que checa o `select` enviado (sem `empresas_clientes` nem `empresa_produtos`) e um teste SQL das FKs e da view, rodado no PGlite e no SQL Editor.

---

## 5. Etapas

| #   | Etapa                                                                                                                                                                                                                                                                  | Banco                                                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C0  | Base: view `empresas_produtos_derivados`; view `books_com_empresa` e as 3 funções em uso passam a ler `empresas`; permissão do Arquitetura (P4)                                                                                                                        | migration + teste                                                                                                                                                           |
| C1  | Lista compartilhada: `useEmpresas()` passa a ler `empresas` (+ soluções e produtos derivados) devolvendo o mesmo formato; status `suspenso` sai; escritas mortas do cadastro antigo e `historicoAlternativo` saem. Clientes, Plano de ação, Elogios, Pesquisas e Taxas | FKs novas: `clientes`, `empresa_grupos`, `elogios`, `pesquisas_satisfacao`, `taxas_clientes`, `empresa_anexos`, `anexos_temporarios`, `notificacoes`, consolidadora         |
| C2  | Requerimentos e Faturamento (embutido `cliente_id`, tipo de cobrança)                                                                                                                                                                                                  | FK nova: `requerimentos.cliente_id`                                                                                                                                         |
| C3  | Disparos de Books e Histórico (`vigencia_inicio`, `book_anexo`, `select('*')` vira colunas explícitas)                                                                                                                                                                 | FKs novas: `controle_mensal`, `historico_disparos`                                                                                                                          |
| C4  | Books: identidade, organogramas (e-mails), produtos derivados; PDF conforme P3; pacotes do sync-api regerados                                                                                                                                                          | FKs novas: `books`, `book_generation_queue`                                                                                                                                 |
| C5  | sync-api (e-mail de IC inativos, agendador do Saldo Parcial, detecção de retroativos: só a identidade), Dashboard e estatísticas (com o `suspenso` dos contadores), vigência, pré-carga, Auditoria e Inconsistências                                                   | —                                                                                                                                                                           |
| C6  | Fechamento: busca no código confirma que só os parâmetros de banco do legado ainda leem a tabela antiga; lista para a Fase 8; roteiro de teste rápido por tela (anexo B.3)                                                                                             | FKs novas das tabelas do banco de horas antigo (`banco_horas_*`, `baseline_historico`, `percentual_repasse_historico`, `controle_mensal` já feita), para a Fase 8 só apagar |

**Um PR por etapa**, na ordem acima: do menor risco (listas e cadastros auxiliares) ao maior (Books e sync-api). Cada etapa: migration antes do deploy do frontend (a FK nova não quebra nada), depois o código.

---

## 6. sync-api

- Etapas C4 e C5 mudam o que vai para o servidor: pacotes `geracaoBooks.cjs`/`saldoParcial.cjs` (C4) e o código próprio (C5). Publicar o sync-api depois do merge de cada uma.
- O cruzamento com o Aranda continua pelo nome (P2). A fonte do nome passa a ser `empresas.nome_completo`; o valor é o mesmo, porque a sincronização copia.

---

## 7. Riscos

| Risco                                                                | Mitigação                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Embutido apontando para relação que não existe (400 em produção)     | FK nova antes do código; teste do `select` enviado; conferência das FKs no teste SQL                                                                                                                                                                                    |
| Usuário que perdia a leitura da empresa pelo RLS                     | Levantamento dos grupos (seção 4) e P4; teste rápido por tela com um usuário de cada grupo                                                                                                                                                                              |
| PDF do Book sem dados da empresa                                     | P3 resolvida antes da etapa C4                                                                                                                                                                                                                                          |
| Coluna renomeada lida pelo nome antigo (`vigencia_inicial`, `anexo`) | Adaptador no service devolve o formato antigo à tela; `select('*')` vira lista explícita                                                                                                                                                                                |
| Pacote do sync-api desatualizado                                     | Regerar e testar os pacotes na mesma etapa; publicar o sync-api depois do merge                                                                                                                                                                                         |
| Book antigo (gerado antes da liberação) perde a página de consumo    | Parâmetros de banco do legado continuam lidos da tabela antiga (P1)                                                                                                                                                                                                     |
| Empresa com FISCAL e GALLERY juntos no legado (só a SUZANO)          | **Decidido em 17/12/2026:** a FISCAIS ganha a "Taxa FISCAL" (e-docs) ao lado da "Taxa GALLERY"; as duas podem valer juntas e a FISCAIS precisa de ao menos uma (tela, planilha e `salvar_empresa`). Carga: taxa FISCAL = produto FISCAL no cadastro atual (96 empresas) |

---

## 8. Critérios de aceite

- Fora os parâmetros de banco do legado (P1) e a sincronização, nenhum código lê `empresas_clientes` nem `empresa_produtos`.
- Toda tabela filha tem FK para `empresas`.
- Teste rápido por tela do anexo B.3 (abrir, listar e uma operação típica) feito depois de cada deploy.
- Book e PDF de uma empresa liberada e de uma em legado iguais aos de antes.

---

## 9. Fora de escopo

- Trocar o cruzamento por nome com o Aranda por organizações (P2).
- Reconstruir as seções do Book, Elogios e Pesquisas (spec 9.1).
- Mudar regra de Requerimentos, Faturamento ou Dashboard (spec 9.1).
- Apagar tabelas, FKs antigas, sincronização e telas antigas (Fase 8).

---

## 10. Sequência de publicação

Por etapa: migration da etapa no SQL Editor (FK nova e o que mais tiver) → merge e deploy do frontend → publicar o sync-api quando a etapa mexer nele (C4, C5) → teste rápido das telas daquela etapa.

---

## 11. Perguntas

Todas aprovadas como propostas em 17/12/2026.

| #   | Pergunta                                                                                                                                                     | Proposta                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Os parâmetros de banco do legado (tipo de contrato, baseline, repasse, segmentação, período) continuam lidos da tabela antiga até a Fase 8?                  | **Sim.** Só servem ao cálculo antigo e aos Books gerados antes da liberação. A Fase 8 decide como guardar esse histórico                                                                                                                                                                                                  |
| P2  | O cruzamento com o Aranda pelo nome (volumetria, SLA, backlog, pesquisas, elogios, inconsistências) continua pelo nome, só trocando a fonte para `empresas`? | **Sim** (spec 9.1). Trocar por organizações Aranda é um projeto à parte. O aviso ao renomear continua                                                                                                                                                                                                                     |
| P3  | PDF do Book: como ler `empresas` sem login?                                                                                                                  | **Usuário técnico**: o sync-api faz login com um usuário só de leitura (Books e Empresas) e o Puppeteer abre o PDF com essa sessão. Com isso a leitura sem login de `books`, `empresas_clientes`, `empresa_produtos` e `organizacao_*` também pode fechar. Alternativa: o PDF continua lendo a tabela antiga até a Fase 8 |
| P4  | O grupo Arquitetura (só Dashboard) perde os nomes das empresas ao religar o Dashboard. Dar `view` na tela Empresas a ele?                                    | **Sim**, `view`                                                                                                                                                                                                                                                                                                           |
| P5  | Status `suspenso` sai dos filtros e contadores (Clientes, Histórico, Dashboard)?                                                                             | **Sim**: nenhuma empresa tem, e o modelo novo não aceita (D-13)                                                                                                                                                                                                                                                           |
| P6  | Produtos COMEX/FISCAL/GALLERY por uma view derivada das soluções, com a regra da sincronização?                                                              | **Sim**                                                                                                                                                                                                                                                                                                                   |
| P7  | FK nova ao lado da antiga, e a antiga só sai na Fase 8?                                                                                                      | **Sim**                                                                                                                                                                                                                                                                                                                   |
| P8  | Ordem e PRs da seção 5 (C0 a C6, um PR por etapa)?                                                                                                           | **Sim**                                                                                                                                                                                                                                                                                                                   |
| P9  | As escritas mortas do cadastro antigo (`empresasClientesService`, importação Excel antiga, `historicoAlternativo`) saem na C1?                               | **Sim**                                                                                                                                                                                                                                                                                                                   |
| P10 | Teste rápido por tela (anexo B.3): eu entrego o roteiro por etapa e a área homologa depois de cada deploy?                                                   | **Sim**                                                                                                                                                                                                                                                                                                                   |

---

## 12. Fechamento (C6, 18/12/2026)

**Chaves:** a migration `20261218000002_fase7_c6_chaves_banco_legado.sql` põe a chave para `empresas` nas 12 tabelas do banco de horas antigo (`banco_horas_ajustes_retroativos`, `_alocacoes`, `_audit_log`, `_calculos`, `_envio_agendamento_empresas`, `_envio_execucoes`, `_fechamentos`, `_observacoes`, `_reajustes`, `_versoes`, `baseline_historico`, `percentual_repasse_historico`), ao lado da antiga e com o mesmo ON DELETE (CASCADE). Em 18/12/2026 nenhuma linha dessas tabelas apontava para empresa fora de `empresas`. Com isso toda tabela filha de `empresas_clientes` tem chave também para `empresas`; ficam de fora só `empresa_produtos` e a consolidadora da própria tabela antiga, que saem com ela. O teste `supabase/tests/fase7_08_c6_chaves_banco_legado.test.sql` confere todas.

**Código:** a busca confirma que só o cálculo antigo (P1) lê `empresas_clientes`; `empresa_produtos` não é mais lida. O teste `src/services/__tests__/fase7C6.leiturasLegado.test.ts` guarda a lista abaixo e falha com leitura nova. Nesses módulos a tabela antiga também dá o nome da empresa (e, no Saldo Parcial antigo, status, AMS e CS); os valores são os mesmos de `empresas` enquanto a sincronização nova → atual estiver ligada.

### 12.1 Lista para a Fase 8

| Módulo (P1)                                         | Arquivos                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Controle de Banco de Horas antigo                   | `bancoHorasService`, `bancoHorasIntegracaoService`, `bancoHorasTableService`, `bancoHorasReajustesService`, `VisaoSegmentada`, `useBaselineHistorico`                                                                                                                                                                                          |
| Ajustes Retroativos antigos                         | `bancoHorasQuarentenaService`; sync-api `deteccaoAjustesRetroativosService` (só o período de apuração)                                                                                                                                                                                                                                         |
| Consumo e segmentação do Book antigo                | `BookConsumo`, `BookConsumoSegmentado`, `useEmpresaSegmentacao`, `useEmpresasSegmentacao`, `useConsumoHorasFechados`, `gerarExcelConsumoHoras`, `booksDataCollectorService` (período e segmentação)                                                                                                                                            |
| Saldo Parcial antigo                                | `envioSaldoParcialService`, `saldoParcial/coletorSaldoParcial` (e o pacote `saldoParcial.cjs` do sync-api)                                                                                                                                                                                                                                     |
| Parâmetros de banco do legado nos módulos religados | `empresaParametrosLegado` (Books, C4b), `empresasClientesService` (lista de empresas, C1)                                                                                                                                                                                                                                                      |
| Banco                                               | chaves antigas para `empresas_clientes` (27), funções de sincronização e conferência (`sinc_*`, `conferir_sincronizacao_empresas`, `sync_percentual_repasse_*`), `user_has_baseline_permission`, `buscar_historico_com_anexos` e `validar_limite_anexos_empresa` (quebradas, sem uso), tipos `empresa_produtos` em `src/types/clientBooks*.ts` |

A Fase 8 decide como guardar os parâmetros do legado (P1) antes de apagar a tabela antiga; depois disso, a identidade desses módulos passa a vir de `empresas`.

## 13. Roteiro de teste rápido por tela (anexo B.3)

Depois do deploy de cada etapa, com um usuário de cada grupo que usa a tela: abrir, listar e fazer a operação indicada. O que conferir: nomes de empresa aparecem, filtros por empresa funcionam, nenhum erro na tela.

| Etapa | Tela (rota)                                                                                                            | Operação típica                                                                  | OK  |
| ----- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --- |
| C1    | Clientes e Grupos Responsáveis (`/admin/clientes`, `/admin/grupos-responsaveis`)                                       | Filtrar contatos por empresa; abrir um contato                                   | ☐   |
| C1    | Lançar e Enviar Elogios (`/admin/lancar-elogios`, `/admin/enviar-elogios`)                                             | Filtrar por empresa; abrir um elogio                                             | ☐   |
| C1    | Pesquisas (`/admin/lancar-pesquisas`, `/admin/visualizar-pesquisas`, `/admin/pesquisa-mensal-ams`)                     | Filtrar por empresa; abrir uma pesquisa                                          | ☐   |
| C1    | Cadastro de Taxas de Clientes (`/admin/cadastro-taxas-clientes`)                                                       | Listar; abrir a taxa de uma empresa com COMEX e de uma com FISCAIS               | ☐   |
| C1    | Organograma e Plano de Ação (`/admin/organograma`, `/admin/plano-acao`)                                                | Selecionar uma empresa; abrir um plano                                           | ☐   |
| C2    | Lançar e Faturar Requerimentos (`/admin/lancar-requerimentos`, `/admin/faturar-requerimentos`)                         | Listar o mês; abrir um requerimento; conferir tipo de cobrança e nome do cliente | ☐   |
| C3    | Disparos e Histórico (`/admin/controle-disparos`, `/admin/disparos-personalizados`, `/admin/historico-books`)          | Listar o mês; conferir vigência e anexo de uma empresa                           | ☐   |
| C4    | Geração de Books (`/admin/geracao-books`)                                                                              | Abrir um Book; gerar o PDF de uma empresa liberada e de uma em legado            | ☐   |
| C5    | Dashboard, aba Empresas (`/admin/dashboard`)                                                                           | Conferir contadores (sem "Suspensas") e clicar num card de produto               | ☐   |
| C5    | Monitoramento de Vigências (`/admin/monitoramento-vigencias`)                                                          | Listar; conferir uma vigência vencida                                            | ☐   |
| C5    | Auditoria (`/admin/auditoria/inconsistencia-chamados`, `/admin/auditoria/monitoramento-chamados`, `/admin/audit-logs`) | Buscar por empresa; abrir um log de requerimento (nome do cliente)               | ☐   |
| C5    | Saldo Parcial (`/admin/envio-saldo-parcial`) e e-mail de IC inativos                                                   | "Executar agora" de um agendamento; conferir o CS em cópia                       | ☐   |
| —     | Usuários, Grupos e Permissões; Configurar Permissões; E-mail; Sincronização SQL Server                                 | Abrir e listar (não leem a empresa; só confirmar que nada quebrou)               | ☐   |
