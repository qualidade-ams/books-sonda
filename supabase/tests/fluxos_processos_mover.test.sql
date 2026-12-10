-- =====================================================================
-- Teste da migration 20261213000001_fluxos_processos_mover
--
-- processo_mover leva o processo para outra pasta, no fim dela. Vale para
-- qualquer status (a pasta organiza a árvore e não faz parte da versão), e
-- o publicado continua com a mesma versão e o mesmo retrato. "Descartar
-- versão" não devolve mais a pasta antiga. Quem só visualiza não move.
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
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_ja_em_b uuid;
  v_rascunho uuid;
  v_publicado uuid;
  v_retrato jsonb;
  v_r record;
  v_falhou boolean;
BEGIN
  IF v_editor IS NULL OR v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um administrador e de um usuário sem acesso à tela';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'processo_mover'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'processo_mover sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.processo_mover(uuid, uuid)', 'execute') THEN
    RAISE EXCEPTION 'processo_mover executável por anon';
  END IF;

  INSERT INTO processos_grupos (nome) VALUES ('Teste — mover A') RETURNING id INTO v_a;
  INSERT INTO processos_grupos (nome, pai_id) VALUES ('Teste — mover B', v_a) RETURNING id INTO v_b;
  INSERT INTO processos_grupos (nome) VALUES ('Teste — mover C') RETURNING id INTO v_c;
  INSERT INTO user_groups (name) VALUES ('Teste — leitores (mover)') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_b, 'MV.0', 'Já em B') RETURNING id INTO v_ja_em_b;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_a, 'MV.1', 'Rascunho') RETURNING id INTO v_rascunho;
  INSERT INTO processos (grupo_id, codigo, nome, objetivo) VALUES (v_a, 'MV.2', 'Publicado', 'Objetivo')
  RETURNING id INTO v_publicado;
  PERFORM processo_mudar_status(v_publicado, 'publicar', NULL);
  SELECT conteudo INTO v_retrato FROM processos_versoes WHERE processo_id = v_publicado AND versao = '0.1';

  -- Quem só visualiza não move
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM processo_mover(v_rascunho, v_b);
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor moveu o processo'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  -- Rascunho vai para a subpasta B, no fim dela (depois do que já estava lá)
  PERFORM processo_mover(v_rascunho, v_b);
  SELECT * INTO v_r FROM processos WHERE id = v_rascunho;
  IF v_r.grupo_id <> v_b THEN RAISE EXCEPTION 'Rascunho não foi para a pasta B'; END IF;
  IF v_r.ordem <= (SELECT ordem FROM processos WHERE id = v_ja_em_b) THEN
    RAISE EXCEPTION 'Processo movido não entrou no fim da pasta';
  END IF;

  -- Publicado também muda de pasta, sem mudar versão, status nem retrato
  PERFORM processo_mover(v_publicado, v_c);
  SELECT * INTO v_r FROM processos WHERE id = v_publicado;
  IF v_r.grupo_id <> v_c OR v_r.status <> 'publicado' OR v_r.versao <> '0.1' THEN
    RAISE EXCEPTION 'Mover o publicado deixou pasta %, status %, versão %', v_r.grupo_id, v_r.status, v_r.versao;
  END IF;
  IF (SELECT conteudo FROM processos_versoes WHERE processo_id = v_publicado AND versao = '0.1') <> v_retrato THEN
    RAISE EXCEPTION 'Mover alterou o retrato da versão publicada';
  END IF;

  -- Mesma pasta: nada muda
  PERFORM processo_mover(v_publicado, v_c);
  IF (SELECT ordem FROM processos WHERE id = v_publicado) <> v_r.ordem THEN
    RAISE EXCEPTION 'Mover para a mesma pasta mudou a ordem';
  END IF;

  -- Pasta que não existe
  v_falhou := false;
  BEGIN
    PERFORM processo_mover(v_publicado, gen_random_uuid());
  EXCEPTION WHEN no_data_found THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Moveu para pasta inexistente'; END IF;

  -- Descartar versão não devolve a pasta antiga: a pasta não faz parte da versão
  PERFORM processo_mudar_status(v_publicado, 'nova_versao', NULL);
  PERFORM processo_mover(v_publicado, v_b);
  PERFORM processo_mudar_status(v_publicado, 'descartar_versao', NULL);
  SELECT * INTO v_r FROM processos WHERE id = v_publicado;
  IF v_r.status <> 'publicado' OR v_r.versao <> '0.1' THEN
    RAISE EXCEPTION 'Descartar deixou status % versão %', v_r.status, v_r.versao;
  END IF;
  IF v_r.grupo_id <> v_b THEN
    RAISE EXCEPTION 'Descartar versão devolveu o processo para a pasta antiga';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $teste$;
