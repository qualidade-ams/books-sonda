-- =====================================================================
-- Teste da migration 20261213000003_fluxos_processos_alterar_codigo
--
-- processo_alterar_codigo muda o código do processo em qualquer status,
-- inclusive publicado, sem mudar versão; os retratos das versões acompanham
-- o código e o resto do retrato fica igual. Vazio = sem código. Código
-- repetido é recusado. Quem só visualiza não altera.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_editor uuid := (
    SELECT uga.user_id FROM user_group_assignments uga
      JOIN user_groups ug ON ug.id = uga.group_id
     WHERE ug.name = 'Administradores'
     ORDER BY uga.user_id LIMIT 1);
  v_leitor uuid := (
    SELECT u.id FROM auth.users u
     WHERE NOT EXISTS (SELECT 1 FROM user_group_assignments uga
                         JOIN screen_permissions sp ON sp.group_id = uga.group_id
                        WHERE uga.user_id = u.id AND sp.screen_key = 'fluxos_processos'
                          AND sp.permission_level IN ('view', 'edit'))
     ORDER BY u.id LIMIT 1);
  v_grupo_leitor uuid;
  v_pasta uuid;
  v_rascunho uuid;
  v_publicado uuid;
  v_retrato jsonb;
  v_falhou boolean;
BEGIN
  IF v_editor IS NULL OR v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um administrador e de um usuário sem acesso à tela';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'processo_alterar_codigo'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'processo_alterar_codigo sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.processo_alterar_codigo(uuid, text)', 'execute') THEN
    RAISE EXCEPTION 'processo_alterar_codigo executável por anon';
  END IF;

  INSERT INTO processos_grupos (nome) VALUES ('Teste — código') RETURNING id INTO v_pasta;
  INSERT INTO user_groups (name) VALUES ('Teste — leitores (código)') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_pasta, 'TC.1', 'Rascunho') RETURNING id INTO v_rascunho;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_pasta, 'TC.2', 'Publicado') RETURNING id INTO v_publicado;
  PERFORM processo_mudar_status(v_publicado, 'publicar', NULL);
  SELECT conteudo INTO v_retrato FROM processos_versoes WHERE processo_id = v_publicado AND versao = '0.1';

  -- Quem só visualiza não altera
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM processo_alterar_codigo(v_rascunho, 'TC.9');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor alterou o código'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  -- Rascunho: código novo, sem espaços nas pontas
  PERFORM processo_alterar_codigo(v_rascunho, '  TC.10 ');
  IF (SELECT codigo FROM processos WHERE id = v_rascunho) IS DISTINCT FROM 'TC.10' THEN
    RAISE EXCEPTION 'Rascunho não ficou com o código novo';
  END IF;

  -- Publicado: muda o código, sem nova versão; o retrato acompanha só no código
  PERFORM processo_alterar_codigo(v_publicado, 'TC.20');
  IF (SELECT codigo FROM processos WHERE id = v_publicado) IS DISTINCT FROM 'TC.20'
     OR (SELECT status FROM processos WHERE id = v_publicado) <> 'publicado'
     OR (SELECT versao FROM processos WHERE id = v_publicado) <> '0.1' THEN
    RAISE EXCEPTION 'Publicado não ficou com o código novo na mesma versão';
  END IF;
  IF (SELECT conteudo FROM processos_versoes WHERE processo_id = v_publicado AND versao = '0.1')
     IS DISTINCT FROM jsonb_set(v_retrato, '{codigo}', '"TC.20"') THEN
    RAISE EXCEPTION 'O retrato publicado não acompanhou o código (ou mudou além dele)';
  END IF;

  -- Vazio = sem código, no processo e no retrato
  PERFORM processo_alterar_codigo(v_publicado, '  ');
  IF (SELECT codigo FROM processos WHERE id = v_publicado) IS NOT NULL
     OR (SELECT conteudo -> 'codigo' FROM processos_versoes WHERE processo_id = v_publicado AND versao = '0.1') <> 'null'::jsonb THEN
    RAISE EXCEPTION 'Código vazio não virou "sem código"';
  END IF;

  -- Código de outro processo é recusado
  v_falhou := false;
  BEGIN
    PERFORM processo_alterar_codigo(v_publicado, 'TC.10');
  EXCEPTION WHEN unique_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Aceitou código repetido'; END IF;

  -- Processo que não existe
  v_falhou := false;
  BEGIN
    PERFORM processo_alterar_codigo(gen_random_uuid(), 'TC.30');
  EXCEPTION WHEN no_data_found THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Aceitou processo inexistente'; END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $teste$;
