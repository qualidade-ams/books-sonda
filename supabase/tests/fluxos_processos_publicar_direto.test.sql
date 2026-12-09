-- =====================================================================
-- Teste da migration 20261212000002_fluxos_processos_publicar_direto
--
-- Sem aprovador: quem edita publica o rascunho direto, sem a etapa de
-- revisão. O que já está em revisão continua podendo ser publicado ou
-- devolvido. Quem só visualiza não publica.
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
  v_grupo uuid;
  v_direto uuid;
  v_revisao uuid;
  v_r record;
  v_falhou boolean;
BEGIN
  IF v_editor IS NULL OR v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um administrador e de um usuário sem acesso à tela';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'processo_mudar_status'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'processo_mudar_status sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.processo_mudar_status(uuid, text, text)', 'execute') THEN
    RAISE EXCEPTION 'processo_mudar_status executável por anon';
  END IF;

  INSERT INTO processos_grupos (nome) VALUES ('Teste — publicar direto') RETURNING id INTO v_grupo;
  INSERT INTO user_groups (name) VALUES ('Teste — leitores (publicar)') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  INSERT INTO processos (grupo_id, codigo, nome, objetivo) VALUES (v_grupo, 'PD.1', 'Direto', 'Objetivo direto')
  RETURNING id INTO v_direto;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_grupo, 'PD.2', 'Em revisão')
  RETURNING id INTO v_revisao;
  PERFORM processo_mudar_status(v_revisao, 'enviar_revisao', NULL);

  -- Quem só visualiza não publica
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_direto, 'publicar', NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor publicou o processo'; END IF;

  -- Editor publica o rascunho direto
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);
  PERFORM processo_mudar_status(v_direto, 'publicar', NULL);
  SELECT * INTO v_r FROM processos WHERE id = v_direto;
  IF v_r.status <> 'publicado' OR v_r.versao <> '0.1' THEN
    RAISE EXCEPTION 'Publicar direto deixou status % versão %', v_r.status, v_r.versao;
  END IF;
  SELECT * INTO v_r FROM processos_versoes WHERE processo_id = v_direto AND versao = '0.1';
  IF v_r.status <> 'publicado' OR v_r.observacao <> 'Publicado' OR v_r.autor_id <> v_editor
     OR v_r.conteudo ->> 'objetivo' <> 'Objetivo direto' THEN
    RAISE EXCEPTION 'Versão publicada direto sem retrato, autor ou observação: % / %', v_r.status, v_r.observacao;
  END IF;

  -- Publicado não publica de novo
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_direto, 'publicar', NULL);
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Processo publicado foi publicado de novo'; END IF;

  -- Nova versão e publicação direta da 0.2
  PERFORM processo_mudar_status(v_direto, 'nova_versao', NULL);
  PERFORM processo_mudar_status(v_direto, 'publicar', 'Ajuste do fluxo');
  SELECT * INTO v_r FROM processos_versoes WHERE processo_id = v_direto AND versao = '0.2';
  IF v_r.status <> 'publicado' OR v_r.observacao <> 'Ajuste do fluxo' THEN
    RAISE EXCEPTION 'Nova versão não foi publicada direto';
  END IF;

  -- O que já estava em revisão ainda publica
  PERFORM processo_mudar_status(v_revisao, 'publicar', NULL);
  IF (SELECT status FROM processos WHERE id = v_revisao) <> 'publicado' THEN
    RAISE EXCEPTION 'Processo em revisão não foi publicado';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $teste$;
