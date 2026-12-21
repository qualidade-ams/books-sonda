-- =====================================================================
-- Levantamento: requerimentos de Banco de Horas já enviados para
-- faturamento que ainda não têm Produto/Módulo do banco de horas.
--
-- Só leitura (SELECT). Rode no SQL Editor do Supabase e exporte em CSV:
-- vira a aba "Requerimentos" (uma linha por requerimento). A aba "Opções"
-- (produtos/módulos válidos por empresa) sai de
-- levantamento_opcoes_produto_modulo.sql.
--
-- Na planilha, preencha as colunas "produto" e "modulo". Elas já vêm com a
-- sugestão do de-para do campo Módulo antigo (modulos_requerimento_produto),
-- o mesmo que a tela usa num lançamento novo. Use os nomes exatamente como
-- aparecem na aba Opções. O módulo só é obrigatório quando os módulos do
-- produto ficam em bancos diferentes (coluna modulo_obrigatorio).
--
-- Mantenha a coluna requerimento_id na planilha: o script de
-- preenchimento vai usar ela como chave.
-- =====================================================================


-- banco_hoje reproduz a regra do cálculo (bancoDoRequerimento):
--   1. banco gravado em requerimentos_bancos, se estiver vigente no mês;
--   2. senão, o primeiro banco não padrão (na ordem) cujo escopo vigente
--      cobre o produto/módulo do de-para do Módulo antigo;
--   3. senão, o banco padrão.
-- Requerimento sem banco_hoje (mês fora de toda vigência) não entra em
-- nenhum banco.
WITH req AS (
  SELECT r.*,
         CASE WHEN r.mes_cobranca ~ '^(0[1-9]|1[0-2])/[0-9]{4}$'
              THEN to_date('01/' || r.mes_cobranca, 'DD/MM/YYYY') END AS mes
    FROM requerimentos r
   WHERE r.tipo_cobranca = 'Banco de Horas'
     -- Mesmo filtro do cálculo (bancos_horas_requerimentos)
     AND r.enviado_faturamento
     AND r.status IN ('enviado_faturamento', 'faturado')
)
SELECT
  r.chamado                              AS numero_requerimento,
  e.nome_abreviado                       AS empresa,
  CASE WHEN e.modelo_calculo = 'multiplo' THEN 'Sim' ELSE 'Não' END AS empresa_liberada,
  r.mes_cobranca,
  r.status,
  r.data_envio_faturamento,
  r.modulo                               AS modulo_antigo,
  r.descricao,
  r.horas_funcional,
  r.horas_tecnico,
  r.horas_total,
  r.quantidade_tickets,
  b.nome                                 AS banco_gravado,    -- vazio = segue pelo módulo antigo
  hoje.nome                              AS banco_hoje,       -- onde o requerimento conta hoje
  -- Unidade do banco_hoje: em "tickets" conta quantidade_tickets, não as horas;
  -- em "ambos", contam as horas e os tickets
  hoje.tipo_contrato                     AS banco_hoje_unidade,
  -- Colunas a preencher na planilha; já vêm com a sugestão do Módulo antigo
  p.nome                                 AS produto,          -- preencher/revisar
  m.nome                                 AS modulo,           -- preencher quando obrigatório (aba Opções)
  r.id                                   AS requerimento_id   -- chave da carga: não apagar
FROM req r
LEFT JOIN empresas e                     ON e.id = r.cliente_id
LEFT JOIN requerimentos_bancos rb        ON rb.requerimento_id = r.id
LEFT JOIN bancos_horas b                 ON b.id = rb.banco_id
LEFT JOIN modulos_requerimento_produto d ON d.modulo_requerimento = r.modulo
LEFT JOIN produtos p                     ON p.id = d.produto_id
LEFT JOIN produto_modulos m              ON m.id = d.modulo_id
LEFT JOIN LATERAL (
  SELECT x.nome, x.tipo_contrato
    FROM bancos_horas x
   WHERE x.empresa_id = r.cliente_id
     AND x.ativo
     AND x.inicio_vigencia <= r.mes
     AND (x.fim_vigencia IS NULL OR x.fim_vigencia >= r.mes)
     AND (
       x.id = rb.banco_id
       OR (NOT x.padrao
           AND x.filtro_ic_operador IS NULL   -- requerimento não tem item de configuração
           AND EXISTS (SELECT 1 FROM bancos_horas_escopo s
                        WHERE s.banco_id = x.id
                          AND s.produto_id = d.produto_id
                          AND (s.modulo_id IS NULL OR s.modulo_id = d.modulo_id)
                          AND (s.inicio_vigencia IS NULL OR s.inicio_vigencia <= r.mes)
                          AND (s.fim_vigencia IS NULL OR s.fim_vigencia >= r.mes)))
       OR x.padrao
     )
   ORDER BY (x.id = rb.banco_id) DESC NULLS LAST, x.padrao, x.ordem
   LIMIT 1
) hoje ON true
WHERE rb.produto_id IS NULL
ORDER BY e.nome_abreviado, r.mes NULLS LAST, r.chamado;
