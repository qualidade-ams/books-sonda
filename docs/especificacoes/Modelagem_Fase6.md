# Modelagem da Fase 6: telas novas para todos e virada do cadastro de empresas

Versão 0.2, 16/12/2026: aprovada. As perguntas da seção 12 foram todas respondidas conforme a proposta em 16/12/2026; na P1, Administradores e Qualidade editam e Coordenadores e Gerentes veem.

Andamento: etapa A (migration `20261216000002_fase6_permissoes_telas_novas` + teste `fase6_01`), validada no PGlite com as permissões reais de produção.

Base:

- Especificação v2.0: seções 7.2 (Fase 6), 7.3 (sincronização), 7.5 (critérios da virada) e anexo B.2;
- Inventário, seção 5 (Cadastro de Empresas: RE-01 a RE-46, E-01 a E-44, recomendações 1 a 6);
- `Modelagem_Fase1.md`, seção 6 (sincronização atual → nova), e `Modelagem_Fase3.md`, seção 3.4 (contatos, grupos e anexos);
- levantamento do código e de produção em 16/12/2026 (seção 2).

---

## 1. O que a Fase 6 entrega

| Entra                                                                                                                                | Fica para depois                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Etapa A:** as telas novas liberadas para os grupos que usam as telas atuais equivalentes (migration de permissões)                 | Religação de Books, Disparos, Elogios, Pesquisas, Taxas e Requerimentos à tabela `empresas` (Fase 7) |
| **Etapa B:** a tela nova de Empresas passa a criar e editar a identidade, o Book, as soluções, os grupos de responsáveis e os anexos | Tirar as telas antigas do menu e apagar as tabelas atuais (Fase 8)                                   |
| A tela atual `/admin/empresas-clientes` fica só leitura e aponta para a nova                                                         | Solução FINANCEIRAS no legado (o legado não tem esse produto)                                        |
| Sincronização invertida: `empresas` → `empresas_clientes` (e satélites), para os módulos ainda não religados                         | Normalizar `template_padrao` (fica como texto, igual ao legado)                                      |
| Regras de inativação (contatos e taxas) e de vigência vencida no servidor, sobre `empresas`                                          |                                                                                                      |
| Importar e exportar Excel na tela nova, com ida e volta sem perda (Inventário, recomendação 5)                                       |                                                                                                      |

**Regra geral:** os módulos que ainda leem `empresas_clientes` (Books, Disparos, Requerimentos, Taxas, Elogios, Pesquisas, Dashboard, sync-api) não mudam nesta fase. Eles continuam lendo a tabela atual, que passa a ser mantida pela sincronização.

---

## 2. Situação em 16/12/2026 (produção)

- **Empresas:** 191 no total, 168 ativas e 130 no modelo múltiplo. Nenhuma está suspensa, e não há nome completo nem nome abreviado repetido (comparação sem maiúsculas e sem espaços nas pontas).
- **Ainda em Legado, ativas e com AMS: 12.** Nenhuma delas está na Comparação, porque nenhuma tem fechamento no legado:
  - com banco na tela nova: BRASCOD (2 bancos), TELHANORTE (2) e HYPERA PHARMA (1);
  - sem banco: COPASA, COPREL, GOODYEAR, MAT INCENDIO, OI, TIM, V.TAL, VIBRA e VOTORANTIM. São as empresas da carga da Fase 1 com cadastro incompleto.
- **Tipo de cobrança no legado:** 179 banco de horas, 5 ticket e 7 outros. Requerimentos (RE-36), Saldo Parcial e o Dashboard leem esse campo, mas ele não existe em `empresas`.
- **Segmentação de baseline:** 1 empresa (ANGLO). O modelo novo resolve isso com bancos e filtro por IC.

**Permissões hoje:**

| Tela nova (chave)                                         | Quem vê hoje                          | Tela atual equivalente (chave)                          | Quem vê a atual                                                                                                                                                         |
| --------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empresas (`empresas`)                                     | Administradores, Configurações (edit) | Cadastro de Empresas (`empresas_clientes`)              | Administradores, Qualidade, Requerimento ADM (edit); APP&D, Coordenadores e Gerentes, Customer Success, Financeiro, Pré-Vendas, Req. Consultores, Req. e Elogios (view) |
| Parâmetros dos bancos (`bancos_horas_parametros`)         | Administradores, Configurações (edit) | Aba Parâmetros do Cadastro de Empresas                  | Mesma lista acima                                                                                                                                                       |
| Controle novo (`bancos_horas_controle`)                   | Administradores, Configurações (edit) | Controle de Banco de Horas (`controle_banco_horas`)     | Administradores, Qualidade (edit); Coordenadores e Gerentes (view)                                                                                                      |
| Apontamentos Retroativos (`bancos_horas_retroativos`)     | Administradores                       | Ajustes Retroativos (`banco_horas_ajustes_retroativos`) | Administradores, Qualidade (edit)                                                                                                                                       |
| Auditoria nova (`bancos_horas_auditoria`)                 | Administradores                       | Auditoria (`auditoria_banco_horas`)                     | Administradores                                                                                                                                                         |
| De-para de Grupos, Produtos e Módulos, Regras de contagem | Administradores                       | não há                                                  | —                                                                                                                                                                       |
| Ramos de Atividade (`ramos_atividade`)                    | Administradores, Configurações (edit) | não há                                                  | —                                                                                                                                                                       |

---

## 3. Etapa A: liberar as telas novas

Uma migration só, `2026121600000x_fase6_permissoes_telas_novas.sql`, com teste SQL autorreversível.

- **Regra:** a tela nova recebe, para cada grupo, o mesmo nível que o grupo tem na tela atual equivalente (tabela da seção 2). Ela nunca rebaixa um nível que já existe: se o grupo já tem `edit`, continua com `edit`.
- **Idempotente:** `INSERT ... ON CONFLICT (group_id, screen_key) DO UPDATE` só quando o nível novo for maior.
- **Telas sem equivalente** (De-para, Produtos e Módulos, Regras de contagem, Ramos): a proposta é dar `edit` a quem tem `edit` no Cadastro de Empresas atual e `view` a quem tem `view` (pergunta P2).
- **Parâmetros dos bancos:** é regra de faturamento, e por isso tem permissão própria (Fase 1, P4). A proposta é copiar o nível do Controle atual, e não o do Cadastro (pergunta P1).

A Etapa A não depende da virada e pode ir para produção antes. Enquanto a Etapa B não sai, a tela nova mostra a identidade só para leitura, com o link "Editar na tela atual", como hoje.

---

## 4. Etapa B: o que a tela nova passa a editar

| Bloco                  | Campos                                                                                                                                                       | Onde grava                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Identidade             | nome completo e abreviado (MAIÚSCULAS), grupo empresarial, status e justificativa, e-mails de CS, Comercial e T&M, vigência inicial e final, observação      | `empresas`                                     |
| Soluções               | contratar ou cancelar COMEX, FISCAIS e FINANCEIRAS (com AMS, Em projeto e justificativa, que já são editáveis)                                               | `empresas_solucoes` (períodos, PR #72)         |
| Book                   | tipo de Book, template padrão, link SharePoint, Book personalizado, anexo, empresa consolidadora, meta de SLA, mínimo de chamados, **tipo de cobrança** (P4) | `empresas`                                     |
| Grupos de responsáveis | escolher os grupos da empresa                                                                                                                                | `empresa_grupos` (tabela atual, Fase 3 3.4)    |
| Anexos                 | enviar e excluir (máximo 5, 10 MB)                                                                                                                           | `empresa_anexos` + bucket `anexos-permanentes` |
| Contatos               | continuam na tela Cadastro de Clientes (`/admin/clientes`). A aba Contatos da tela nova continua só leitura, com link para lá (P5)                           | `clientes`                                     |
| Nova empresa           | o botão "Nova empresa" cria na tela nova                                                                                                                     | `empresas` + `empresas_informacoes_contrato`   |

**Regras que vêm junto, todas no servidor** (funções `SECURITY DEFINER SET search_path = public`, e não no navegador; Inventário, recomendação 6):

- RE-01 a RE-03, RE-05: nomes obrigatórios e em maiúsculas, e-mail do CS obrigatório e em minúsculas. **Nome completo e nome abreviado únicos** sem diferenciar maiúsculas: índice único em `empresas`, que hoje é possível porque não há repetição (seção 2).
- RE-06 e RE-07: status `ativo` ou `inativo`; inativo exige justificativa; a mudança grava `data_status`. O "suspenso" deixa de existir.
- RE-08 e RE-09: inativar a empresa inativa os contatos ativos e encerra as taxas vigentes **na mesma transação**, pela função `alterar_status_empresa`.
- RE-11 e RE-12: a inativação por vigência vencida passa a gravar em `empresas`. A função `inativar_empresas_vencidas` é reescrita, com a mesma assinatura, para os chamadores atuais (agendador, Monitoramento de Vigências) continuarem funcionando.
- RE-14 a RE-19: as regras de Book (sem AMS zera o Book etc.) entram no schema Zod do formulário e num CHECK onde for possível.
- RE-15: **não há exclusão física** na tela nova. "Excluir" vira "Inativar" (D-14). A exclusão da tela atual some com ela.
- **Nova empresa:** nasce com `modelo_calculo = 'multiplo'`, porque não tem histórico no legado. A Comparação não a mostra.

**Renomear (RE-34):** no modelo novo, o vínculo com o Aranda é pelas organizações, e renomear não o quebra. Mas as outras seções do Book (volumetria, SLA, backlog, pesquisas) ainda cruzam pelo nome completo até a Fase 7. A tela avisa ao trocar o nome completo, com o texto "As seções do Book além do consumo usam este nome para achar os chamados no Aranda." (P6).

---

## 5. Sincronização invertida (nova → atual)

Os princípios da Fase 1 (seção 6.1) valem iguais: o gatilho é AFTER, roda em `BEGIN … EXCEPTION`, grava falha em `sincronizacao_legado_falhas`, é idempotente e marca `app.origem = 'sincronizacao'`, para os gatilhos não entrarem em laço.

### 5.1 Gatilhos novos

| Tabela nova                        | Evento          | Efeito na atual                                                                                                                                               |
| ---------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `empresas`                         | INSERT          | Cria `empresas_clientes` com o mesmo id e os campos de identidade e de Book. Os parâmetros de banco do legado ficam vazios, e `tipo_cobranca` vem da empresa. |
| `empresas`                         | UPDATE          | Atualiza os mesmos campos (mapa 5.2).                                                                                                                         |
| `empresas_solucoes`                | INSERT / UPDATE | Mantém `empresa_produtos` (mapa 5.3).                                                                                                                         |
| `empresa_grupos`, `empresa_anexos` | —               | Não precisam: as duas telas usam as mesmas tabelas.                                                                                                           |

### 5.2 Campos de `empresas` → `empresas_clientes`

É o mapa da Fase 1 ao contrário: nome completo e abreviado, status, data e justificativa do status, e-mails, link SharePoint, observação, Em projeto, Tem AMS, consolidadora, tipo de Book, template, meta de SLA, mínimo de chamados, `vigencia_inicio` → `vigencia_inicial`, `vigencia_fim` → `vigencia_final`, `book_anexo` → `anexo`, e `tipo_cobranca` (P4).

**Não voltam para o legado:** os parâmetros de banco (tipo de contrato, período, baseline, repasse, segmentação). Com todas as empresas no modelo múltiplo, ninguém calcula pelo legado, e esses campos ficam congelados como estão hoje (P3).

### 5.3 Soluções → `empresa_produtos`

O legado tem COMEX, FISCAL e GALLERY; o modelo novo tem as soluções COMEX, FISCAIS e FINANCEIRAS. Taxas (RE-37: taxa GALLERY ou OUTROS) e as estatísticas leem `empresa_produtos`.

- COMEX aberta ↔ linha COMEX.
- FISCAIS aberta: **mantém** as linhas FISCAL e GALLERY que já existem. Se não houver nenhuma, grava FISCAL. FISCAIS encerrada apaga as duas.
- FINANCEIRAS: não vai para o legado.
- Uma empresa só GALLERY recém-criada precisa marcar isso. Proposta: na solução FISCAIS, um campo "Taxa GALLERY" (sim/não) até a Fase 7 (P7).

### 5.4 O gatilho antigo (atual → nova)

Ele fica, mas deixa de agir quando a gravação vem da sincronização inversa (`app.origem = 'sincronizacao'`). Depois da Etapa B, a única gravação direta em `empresas_clientes` que sobra é a de `inativar_empresas_vencidas`, que passa a gravar em `empresas` (seção 4). Um teste SQL garante que nenhum caminho cria laço.

### 5.5 Conferência diária

Critério 7.5 da spec: "sincronização sem divergências durante a convivência". A consulta de conferência da Fase 1 (CA-18) vira uma função `conferir_sincronizacao_empresas()`. O resultado aparece num aviso na tela nova quando houver diferença, como o aviso de falha de sincronização do PR #69 (P8).

---

## 6. Tela atual só leitura

- Saem: Nova empresa, Editar, Excluir, Importar e o upload de anexos. Ficam: Visualizar, Exportar e os filtros.
- Uma faixa no topo: "Esta tela é só para consulta. O cadastro de empresas agora é feito em Empresas." com link para `/admin/empresas`. O link `?editar=<id>` (`useAberturaPeloLink`) passa a abrir a empresa na tela nova.
- **No banco:** a política de escrita de `empresas_clientes` e `empresa_produtos` deixa de aceitar gravação vinda do navegador. Só as funções de sincronização (`SECURITY DEFINER`) gravam. É a barreira real; o botão escondido é só UX.
- Os links "Editar na tela atual" da tela nova (`EditarNaTelaAtual`, "Nova empresa na tela atual", "Abrir na tela atual") somem, junto com os textos do i18n que falam em "até a virada".

---

## 7. Importar e exportar Excel na tela nova

- **Exportar:** já existe (`MenuExportar`). Ganha as colunas que faltam para a ida e volta: grupo empresarial, e-mail T&M, consolidadora (pelo nome abreviado), tipo de cobrança, soluções com AMS e Em projeto, grupos de responsáveis.
- **Importar:** prévia com validação por linha, igual à tela atual (duplicadas, "Atualizar empresas existentes"), mas:
  - procura a empresa pelo **id** quando a coluna existir; senão, pelo nome completo e depois pelo abreviado (RE-44);
  - coluna vazia **não** sobrescreve o valor atual (corrige E-44);
  - template e tipo de cobrança aceitam o mesmo texto que a exportação gera (corrige E-16);
  - o botão fica atrás de `ProtectedAction` com `edit` (corrige E-03);
  - **não importa bancos nem parâmetros de banco**, que continuam na aba Bancos (P9).

---

## 8. As 12 empresas ainda em Legado

Elas não têm fechamento no legado, então a Comparação não as mostra e não há botão Liberar para elas. Com a tela atual só leitura, o cadastro delas só pode ser completado na nova.

Proposta (P10): uma migration as passa para `multiplo` sem fechamento de transição, porque não há saldo de legado para carregar. As 9 sem banco ficam com a pendência "sem banco" na tela nova, até alguém cadastrar o banco.

---

## 9. Sequência de entrega

| #   | Entrega                                                                                                                                                   | PR         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| A   | Migration de permissões + teste SQL                                                                                                                       | 1          |
| B1  | Protótipo da tela nova com a edição (identidade, Book, soluções, grupos, anexos, nova empresa, importar)                                                  | 2 (branch) |
| B2  | Migration: colunas novas em `empresas` (`tipo_cobranca`), índices únicos de nome, `alterar_status_empresa`, `inativar_empresas_vencidas` sobre `empresas` | 2          |
| B3  | Migration: sincronização invertida (seção 5) + conferência                                                                                                | 2          |
| B4  | Service e hooks da edição (TDD), formulários da tela nova                                                                                                 | 2          |
| B5  | Importar e exportar Excel (TDD)                                                                                                                           | 2          |
| B6  | Tela atual só leitura + política de escrita fechada (a última migration, aplicada junto com o deploy)                                                     | 2          |
| B7  | As 12 empresas em Legado (P10)                                                                                                                            | 2          |

**Ordem de publicação da Etapa B:** migrations B2 e B3 antes do deploy do frontend (a tela atual ainda grava e a sincronização antiga continua valendo); B6 só depois que o frontend novo estiver no ar.

**sync-api:** não muda. Ele só lê `empresas_clientes`, que continua atualizada pela sincronização.

---

## 10. Riscos

| Risco                                                                     | Mitigação                                                                                                |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Laço entre os gatilhos das duas direções                                  | `app.origem` nas duas pontas; teste SQL que grava dos dois lados e confere que cada gatilho roda uma vez |
| Módulo antigo deixa de achar a empresa nova                               | O INSERT em `empresas` cria a linha em `empresas_clientes` na mesma transação; teste por empresa criada  |
| Falha na sincronização invertida deixa o legado desatualizado em silêncio | Falha registrada + conferência diária com aviso na tela (5.5)                                            |
| Alguém grava `empresas_clientes` por um caminho esquecido                 | A política fechada (B6) faz o caminho falhar com erro, e não divergir                                    |
| Renomear quebra as outras seções do Book                                  | Aviso na tela (seção 4); o cruzamento pelo nome some na Fase 7                                           |

---

## 11. Critérios de aceite da virada (spec 7.5)

- Todas as funcionalidades do Cadastro de Empresas do Inventário (seção 5) existem na tela nova, menos as que esta modelagem retira de propósito: exclusão física, status suspenso, parâmetros de banco do legado e segmentação.
- A conferência diária fica sem divergência durante o período de convivência (pergunta 9.3-12 da spec, P11).
- Exportar e reimportar a mesma planilha não muda nenhum dado.

---

## 12. Perguntas

| #   | Pergunta                                                                                                  | Proposta                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Parâmetros dos bancos: copiar o nível de quem tem o Controle atual ou de quem tem o Cadastro de Empresas? | **Controle atual** (Administradores e Qualidade editam; Coordenadores e Gerentes veem). Requerimento ADM não muda regra de faturamento. |
| P2  | De-para, Produtos e Módulos, Regras de contagem e Ramos: quem vê e quem edita?                            | Mesmo nível do Cadastro de Empresas atual                                                                                               |
| P3  | Os parâmetros de banco do legado ficam congelados?                                                        | **Sim.** Ninguém calcula mais pelo legado                                                                                               |
| P4  | Tipo de cobrança (banco de horas, ticket, outros) passa a ser campo da empresa nova?                      | **Sim**, na aba Book, copiado do legado na migration, e volta pela sincronização. Requerimentos e Saldo Parcial seguem lendo o legado   |
| P5  | Contatos continuam na tela Cadastro de Clientes?                                                          | **Sim** nesta fase. Trazer para a aba Contatos fica para depois                                                                         |
| P6  | Renomear a empresa: só avisar, ou bloquear até a Fase 7?                                                  | **Avisar**                                                                                                                              |
| P7  | Empresa nova só GALLERY: campo "Taxa GALLERY" na solução FISCAIS até a Fase 7?                            | **Sim**                                                                                                                                 |
| P8  | Conferência diária: aviso só na tela, ou também e-mail?                                                   | Só na tela                                                                                                                              |
| P9  | A importação cobre bancos e parâmetros?                                                                   | **Não**: só identidade, Book, soluções e grupos                                                                                         |
| P10 | As 12 empresas em Legado passam para `multiplo` direto?                                                   | **Sim**, sem fechamento de transição                                                                                                    |
| P11 | Prazo de convivência (spec 9.3-12) antes de fechar a escrita na tela atual (B6)?                          | Fechar a escrita junto com o deploy da Etapa B. A tela atual continua no menu, só leitura, até a Fase 8                                 |
