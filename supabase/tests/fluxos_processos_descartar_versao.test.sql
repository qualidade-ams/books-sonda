-- =====================================================================
-- Teste da migration 20261212000003_fluxos_processos_descartar_versao
--
-- "Descartar versão" apaga o rascunho aberto por "Nova versão" e volta o
-- processo para a última versão publicada, com os dados, o fluxo e o mapa
-- dela. Só vale para rascunho (ou em revisão) que tenha versão publicada
-- antes. Quem só visualiza não descarta.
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
  v_grupo_b uuid;
  v_proc uuid;
  v_novo uuid;
  v_fluxo jsonb := '{"nodes": [{"id": "n1", "type": "tarefa", "position": {"x": 0, "y": 0}, "data": {"rotulo": "Original"}}], "edges": []}';
  v_r record;
  v_falhou boolean;
BEGIN
  IF v_editor IS NULL OR v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um administrador e de um usuário sem acesso à tela';
  END IF;

  INSERT INTO processos_grupos (nome) VALUES ('Teste — descartar A') RETURNING id INTO v_grupo;
  INSERT INTO processos_grupos (nome) VALUES ('Teste — descartar B') RETURNING id INTO v_grupo_b;
  INSERT INTO user_groups (name) VALUES ('Teste — leitores (descartar)') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  INSERT INTO processos (grupo_id, codigo, nome, objetivo, regras, fluxo, mapa_mental)
  VALUES (v_grupo, 'DV.1', 'Original', 'Objetivo original', ARRAY['Regra 1'], v_fluxo, '{"id": "raiz"}')
  RETURNING id INTO v_proc;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_grupo_b, 'DV.2', 'Nunca publicado')
  RETURNING id INTO v_novo;

  -- Rascunho que nunca foi publicado não tem para onde voltar
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_novo, 'descartar_versao', NULL);
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Descartou rascunho sem versão publicada'; END IF;

  PERFORM processo_mudar_status(v_proc, 'publicar', NULL);

  -- Publicado não se descarta
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_proc, 'descartar_versao', NULL);
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Descartou versão publicada'; END IF;

  -- Nova versão com alterações salvas, inclusive mudança de pasta
  PERFORM processo_mudar_status(v_proc, 'nova_versao', NULL);
  UPDATE processos
     SET nome = 'Alterado', objetivo = 'Objetivo alterado', regras = ARRAY['Outra'],
         fluxo = '{"nodes": [], "edges": []}', mapa_mental = NULL, grupo_id = v_grupo_b
   WHERE id = v_proc;

  -- Quem só visualiza não descarta
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_proc, 'descartar_versao', NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor descartou a versão'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  -- A pasta de origem some: o processo fica onde está
  DELETE FROM processos_grupos WHERE id = v_grupo;

  PERFORM processo_mudar_status(v_proc, 'descartar_versao', NULL);
  SELECT * INTO v_r FROM processos WHERE id = v_proc;
  IF v_r.status <> 'publicado' OR v_r.versao <> '0.1' THEN
    RAISE EXCEPTION 'Descartar deixou status % versão %', v_r.status, v_r.versao;
  END IF;
  IF v_r.nome <> 'Original' OR v_r.objetivo <> 'Objetivo original' OR v_r.regras <> ARRAY['Regra 1']
     OR v_r.fluxo <> v_fluxo OR v_r.mapa_mental <> '{"id": "raiz"}'::jsonb THEN
    RAISE EXCEPTION 'Descartar não voltou o conteúdo publicado: % / %', v_r.nome, v_r.objetivo;
  END IF;
  IF v_r.grupo_id <> v_grupo_b THEN
    RAISE EXCEPTION 'Pasta apagada não deveria voltar';
  END IF;
  IF EXISTS (SELECT 1 FROM processos_versoes WHERE processo_id = v_proc AND versao = '0.2') THEN
    RAISE EXCEPTION 'Rascunho 0.2 continua no histórico';
  END IF;
  IF (SELECT status FROM processos_versoes WHERE processo_id = v_proc AND versao = '0.1') <> 'publicado' THEN
    RAISE EXCEPTION 'Versão 0.1 perdeu o status publicado';
  END IF;

  -- Depois de descartar, a próxima versão volta a ser a 0.2
  PERFORM processo_mudar_status(v_proc, 'nova_versao', NULL);
  IF (SELECT versao FROM processos WHERE id = v_proc) <> '0.2' THEN
    RAISE EXCEPTION 'Nova versão depois de descartar não é a 0.2';
  END IF;

  -- Em revisão também se descarta
  UPDATE processos SET grupo_id = v_grupo_b WHERE id = v_proc;
  PERFORM processo_mudar_status(v_proc, 'enviar_revisao', NULL);
  PERFORM processo_mudar_status(v_proc, 'descartar_versao', NULL);
  SELECT * INTO v_r FROM processos WHERE id = v_proc;
  IF v_r.status <> 'publicado' OR v_r.versao <> '0.1' THEN
    RAISE EXCEPTION 'Descartar em revisão deixou status % versão %', v_r.status, v_r.versao;
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $teste$;
