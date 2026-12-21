-- =====================================================================
-- Opções de Produto/Módulo por empresa (aba "Opções" da planilha dos
-- requerimentos retroativos). Só leitura. Ver levantamento_requerimentos_sem_produto.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Produtos/módulos que cada empresa pode receber
-- (bancos ativos e não padrão; escopo de produto inteiro vira uma linha
-- por módulo ativo, como na tela de Lançar Requerimentos)
-- ---------------------------------------------------------------------
WITH destinos AS (
  -- Módulo marcado no escopo
  SELECT b.empresa_id, b.id AS banco_id, e.produto_id, e.modulo_id
    FROM bancos_horas b
    JOIN bancos_horas_escopo e ON e.banco_id = b.id
    JOIN produto_modulos m     ON m.id = e.modulo_id AND m.ativo
   WHERE b.ativo AND NOT b.padrao
  UNION
  -- Produto inteiro com módulos: uma linha por módulo ativo
  SELECT b.empresa_id, b.id, e.produto_id, m.id
    FROM bancos_horas b
    JOIN bancos_horas_escopo e ON e.banco_id = b.id AND e.modulo_id IS NULL
    JOIN produto_modulos m     ON m.produto_id = e.produto_id AND m.ativo
   WHERE b.ativo AND NOT b.padrao
  UNION
  -- Produto inteiro sem módulos
  SELECT b.empresa_id, b.id, e.produto_id, NULL::uuid
    FROM bancos_horas b
    JOIN bancos_horas_escopo e ON e.banco_id = b.id AND e.modulo_id IS NULL
   WHERE b.ativo AND NOT b.padrao
     AND NOT EXISTS (SELECT 1 FROM produto_modulos m WHERE m.produto_id = e.produto_id AND m.ativo)
),
-- Módulo obrigatório, como na tela: os módulos do produto vão para bancos
-- diferentes, ou só parte dos módulos ativos tem banco
bancos_por_produto AS (
  SELECT d.empresa_id, d.produto_id,
         count(DISTINCT d.banco_id) AS n_bancos,
         count(DISTINCT d.modulo_id) AS n_modulos_com_banco,
         (SELECT count(*) FROM produto_modulos pm
           WHERE pm.produto_id = d.produto_id AND pm.ativo) AS n_modulos
    FROM destinos d
   GROUP BY d.empresa_id, d.produto_id
)
SELECT
  em.nome_abreviado                      AS empresa,
  bh.nome                                AS banco,
  bh.inicio_vigencia,
  bh.fim_vigencia,
  p.nome                                 AS produto,
  m.nome                                 AS modulo,
  CASE WHEN bp.n_bancos > 1 OR bp.n_modulos_com_banco < bp.n_modulos
       THEN 'Sim' ELSE 'Não' END AS modulo_obrigatorio
FROM destinos d
JOIN empresas em            ON em.id = d.empresa_id
JOIN bancos_horas bh        ON bh.id = d.banco_id
JOIN produtos p             ON p.id = d.produto_id AND p.ativo
LEFT JOIN produto_modulos m ON m.id = d.modulo_id
JOIN bancos_por_produto bp  ON bp.empresa_id = d.empresa_id AND bp.produto_id = d.produto_id
ORDER BY em.nome_abreviado, p.ordem, p.nome, m.ordem NULLS FIRST, m.nome, bh.ordem;
