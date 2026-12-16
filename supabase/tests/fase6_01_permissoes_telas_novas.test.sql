-- =====================================================================
-- Teste da migration 20261216000002_fase6_permissoes_telas_novas (Fase 6, etapa A).
--
-- Só lê. Um único bloco DO: se todas as verificações passarem, termina com o
-- ERRO proposital "TESTE OK — tudo revertido". Qualquer outra mensagem diz qual
-- verificação falhou.
--
-- Regra (Modelagem_Fase6.md, seção 3, P1 e P2): cada tela nova dá a cada grupo
-- pelo menos o nível que ele tem na tela atual equivalente, sem rebaixar quem
-- já tinha mais.
-- =====================================================================
DO $teste$
DECLARE
  v_par record;
  v_falta record;
  v_nivel text;
BEGIN
  -- 1. Para cada par (tela nova, tela atual), nenhum grupo vê menos na nova
  FOR v_par IN
    SELECT * FROM (VALUES
      ('empresas',                 'empresas_clientes'),
      ('de_para_grupos',           'empresas_clientes'),
      ('produtos_modulos',         'empresas_clientes'),
      ('regras_contagem',          'empresas_clientes'),
      ('ramos_atividade',          'empresas_clientes'),
      ('bancos_horas_parametros',  'controle_banco_horas'),
      ('bancos_horas_controle',    'controle_banco_horas'),
      ('bancos_horas_retroativos', 'banco_horas_ajustes_retroativos'),
      ('bancos_horas_auditoria',   'auditoria_banco_horas')
    ) AS m(destino, origem)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM screens WHERE key = v_par.destino) THEN
      RAISE EXCEPTION 'tela % não existe em screens', v_par.destino;
    END IF;

    SELECT ug.name AS grupo, o.permission_level AS na_atual,
           coalesce(d.permission_level, 'none') AS na_nova
      INTO v_falta
      FROM screen_permissions o
      JOIN user_groups ug ON ug.id = o.group_id
      LEFT JOIN screen_permissions d
             ON d.group_id = o.group_id AND d.screen_key = v_par.destino
     WHERE o.screen_key = v_par.origem
       AND (CASE o.permission_level WHEN 'edit' THEN 2 WHEN 'view' THEN 1 ELSE 0 END)
         > (CASE coalesce(d.permission_level, 'none') WHEN 'edit' THEN 2 WHEN 'view' THEN 1 ELSE 0 END)
     LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION 'grupo "%" tem % em % mas % em %',
        v_falta.grupo, v_falta.na_atual, v_par.origem, v_falta.na_nova, v_par.destino;
    END IF;
  END LOOP;

  -- 2. P1: parâmetros dos bancos seguem o Controle, não o Cadastro
  SELECT sp.permission_level INTO v_nivel
    FROM screen_permissions sp JOIN user_groups ug ON ug.id = sp.group_id
   WHERE ug.name = 'Qualidade' AND sp.screen_key = 'bancos_horas_parametros';
  IF v_nivel IS DISTINCT FROM 'edit' THEN
    RAISE EXCEPTION 'Qualidade deveria editar bancos_horas_parametros, tem %', coalesce(v_nivel, 'nada');
  END IF;

  SELECT sp.permission_level INTO v_nivel
    FROM screen_permissions sp JOIN user_groups ug ON ug.id = sp.group_id
   WHERE ug.name = 'Coordenadores e Gerentes' AND sp.screen_key = 'bancos_horas_parametros';
  IF v_nivel IS DISTINCT FROM 'view' THEN
    RAISE EXCEPTION 'Coordenadores e Gerentes deveriam ver bancos_horas_parametros, têm %', coalesce(v_nivel, 'nada');
  END IF;

  IF EXISTS (SELECT 1 FROM screen_permissions sp JOIN user_groups ug ON ug.id = sp.group_id
              WHERE ug.name = 'Requerimento ADM' AND sp.screen_key = 'bancos_horas_parametros'
                AND sp.permission_level = 'edit') THEN
    RAISE EXCEPTION 'Requerimento ADM não deveria editar bancos_horas_parametros (P1)';
  END IF;

  -- 3. Nada foi rebaixado: Configurações continua editando o que já editava
  IF NOT EXISTS (SELECT 1 FROM screen_permissions sp JOIN user_groups ug ON ug.id = sp.group_id
                  WHERE ug.name = 'Configurações' AND sp.screen_key = 'bancos_horas_parametros'
                    AND sp.permission_level = 'edit') THEN
    RAISE EXCEPTION 'Configurações perdeu o edit em bancos_horas_parametros';
  END IF;

  -- 4. Sem linha duplicada por grupo e tela
  IF EXISTS (SELECT 1 FROM screen_permissions GROUP BY group_id, screen_key HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'há permissão duplicada para o mesmo grupo e tela';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
