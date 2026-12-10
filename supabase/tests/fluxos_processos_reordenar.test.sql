-- =====================================================================
-- Teste da migration 20261213000002_fluxos_processos_reordenar
--
-- processos_reordenar grava a ordem dos processos de uma pasta na ordem da
-- lista recebida (ordem alfabética ou arrastar dentro da pasta), inclusive
-- dos publicados, sem mudar versão nem retrato. A lista precisa ter
-- exatamente os processos da pasta. Quem só visualiza não reordena.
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
  v_outra uuid;
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_fora uuid;
  v_retrato jsonb;
  v_falhou boolean;
BEGIN
  IF v_editor IS NULL OR v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um administrador e de um usuário sem acesso à tela';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'processos_reordenar'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'processos_reordenar sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.processos_reordenar(uuid, uuid[])', 'execute') THEN
    RAISE EXCEPTION 'processos_reordenar executável por anon';
  END IF;

  INSERT INTO processos_grupos (nome) VALUES ('Teste — reordenar') RETURNING id INTO v_pasta;
  INSERT INTO processos_grupos (nome) VALUES ('Teste — reordenar outra') RETURNING id INTO v_outra;
  INSERT INTO user_groups (name) VALUES ('Teste — leitores (reordenar)') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_pasta, 'RO.1', 'Primeiro') RETURNING id INTO v_a;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_pasta, 'RO.2', 'Segundo') RETURNING id INTO v_b;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_pasta, 'RO.3', 'Terceiro') RETURNING id INTO v_c;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_outra, 'RO.4', 'Fora') RETURNING id INTO v_fora;
  PERFORM processo_mudar_status(v_b, 'publicar', NULL);
  SELECT conteudo INTO v_retrato FROM processos_versoes WHERE processo_id = v_b AND versao = '0.1';

  -- Quem só visualiza não reordena
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM processos_reordenar(v_pasta, ARRAY[v_c, v_b, v_a]);
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor reordenou a pasta'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  -- Nova ordem, inclusive do publicado, que não muda de versão nem de retrato
  PERFORM processos_reordenar(v_pasta, ARRAY[v_c, v_b, v_a]);
  IF ARRAY(SELECT id FROM processos WHERE grupo_id = v_pasta ORDER BY ordem) <> ARRAY[v_c, v_b, v_a] THEN
    RAISE EXCEPTION 'A pasta não ficou na ordem pedida';
  END IF;
  IF (SELECT status FROM processos WHERE id = v_b) <> 'publicado'
     OR (SELECT conteudo FROM processos_versoes WHERE processo_id = v_b AND versao = '0.1') <> v_retrato THEN
    RAISE EXCEPTION 'Reordenar mexeu no publicado além da ordem';
  END IF;

  -- Lista que não bate com a pasta (faltando, sobrando ou de outra pasta) é recusada
  v_falhou := false;
  BEGIN
    PERFORM processos_reordenar(v_pasta, ARRAY[v_a, v_b]);
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Aceitou lista faltando processo'; END IF;

  v_falhou := false;
  BEGIN
    PERFORM processos_reordenar(v_pasta, ARRAY[v_a, v_b, v_c, v_fora]);
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Aceitou processo de outra pasta'; END IF;

  v_falhou := false;
  BEGIN
    PERFORM processos_reordenar(v_pasta, ARRAY[v_a, v_a, v_b]);
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Aceitou processo repetido'; END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $teste$;
