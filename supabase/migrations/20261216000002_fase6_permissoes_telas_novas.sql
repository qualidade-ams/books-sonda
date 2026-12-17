-- =====================================================================
-- Fase 6, etapa A: liberar as telas novas para os grupos que usam as atuais
-- (Modelagem_Fase6.md, seção 3; decisões de 16/12/2026: P1 e P2).
--
-- Cada tela nova recebe, para cada grupo, o nível que o grupo tem na tela atual
-- equivalente. Nunca rebaixa: quem já tem nível maior na tela nova o mantém.
-- Só mexe em screen_permissions; nenhuma tabela, política ou função muda.
--
-- Pode ser reaplicada sem efeito novo.
-- Teste: supabase/tests/fase6_01_permissoes_telas_novas.test.sql
-- =====================================================================

-- As telas de origem e de destino precisam existir; senão, nada é gravado
DO $$
DECLARE
  v_faltando text;
BEGIN
  SELECT string_agg(k, ', ') INTO v_faltando
    FROM unnest(ARRAY[
      'empresas', 'de_para_grupos', 'produtos_modulos', 'regras_contagem', 'ramos_atividade',
      'bancos_horas_parametros', 'bancos_horas_controle', 'bancos_horas_retroativos',
      'bancos_horas_auditoria', 'empresas_clientes', 'controle_banco_horas',
      'banco_horas_ajustes_retroativos', 'auditoria_banco_horas'
    ]) AS k
   WHERE NOT EXISTS (SELECT 1 FROM screens s WHERE s.key = k);

  IF v_faltando IS NOT NULL THEN
    RAISE EXCEPTION 'Telas não encontradas em screens: %', v_faltando;
  END IF;
END $$;

WITH mapa (destino, origem) AS (
  VALUES
    -- Cadastro de Empresas atual → Empresas e os cadastros de apoio (P2)
    ('empresas',                 'empresas_clientes'),
    ('de_para_grupos',           'empresas_clientes'),
    ('produtos_modulos',         'empresas_clientes'),
    ('regras_contagem',          'empresas_clientes'),
    ('ramos_atividade',          'empresas_clientes'),
    -- Parâmetros dos bancos são regra de faturamento: seguem o Controle (P1)
    ('bancos_horas_parametros',  'controle_banco_horas'),
    ('bancos_horas_controle',    'controle_banco_horas'),
    ('bancos_horas_retroativos', 'banco_horas_ajustes_retroativos'),
    ('bancos_horas_auditoria',   'auditoria_banco_horas')
)
INSERT INTO screen_permissions (group_id, screen_key, permission_level)
SELECT sp.group_id, m.destino, sp.permission_level
  FROM mapa m
  JOIN screen_permissions sp ON sp.screen_key = m.origem
 WHERE sp.group_id IS NOT NULL
   AND sp.permission_level IN ('view', 'edit')
ON CONFLICT (group_id, screen_key) DO UPDATE
   SET permission_level = EXCLUDED.permission_level,
       updated_at = NOW()
 WHERE (CASE screen_permissions.permission_level WHEN 'edit' THEN 2 WHEN 'view' THEN 1 ELSE 0 END)
     < (CASE EXCLUDED.permission_level WHEN 'edit' THEN 2 WHEN 'view' THEN 1 ELSE 0 END);
