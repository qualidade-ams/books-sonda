-- =====================================================================
-- Teste da migration 20261201000001_fluxos_processos
--
-- Tela Fluxos de Processos: grupos (árvore), cargos (raias e RACI),
-- processos (fluxo BPMN, documentação e mapa mental em JSONB) e versões.
-- O status só muda por processo_mudar_status (rascunho → em revisão →
-- publicado → nova versão), quem tem Edição aprova, e processo publicado
-- não é alterado.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  -- Edição na tela (Administradores recebem Edição na migration)
  v_editor uuid := (
    SELECT uga.user_id FROM user_group_assignments uga
      JOIN user_groups ug ON ug.id = uga.group_id
     WHERE ug.name = 'Administradores'
     ORDER BY uga.user_id LIMIT 1);
  -- Qualquer usuário sem Edição na tela; o teste dá Visualização a ele
  v_leitor uuid := (
    SELECT u.id FROM auth.users u
     WHERE NOT EXISTS (SELECT 1 FROM user_group_assignments uga
                         JOIN screen_permissions sp ON sp.group_id = uga.group_id
                        WHERE uga.user_id = u.id AND sp.screen_key = 'fluxos_processos'
                          AND sp.permission_level IN ('view', 'edit'))
     ORDER BY u.id LIMIT 1);
  v_sem_acesso uuid := gen_random_uuid();
  v_grupo_leitor uuid;
  v_grupo uuid;
  v_subgrupo uuid;
  v_cargo uuid;
  v_processo uuid;
  v_outro uuid;
  v_r record;
  v_n int;
  v_falhou boolean;
  v_msg text;
BEGIN
  IF v_editor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um usuário no grupo Administradores';
  END IF;
  IF v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um usuário sem Edição em Fluxos de Processos';
  END IF;

  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM screens WHERE key = 'fluxos_processos' AND route = '/admin/fluxos-processos') THEN
    RAISE EXCEPTION 'Tela fluxos_processos não registrada com a rota /admin/fluxos-processos';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM screen_permissions sp JOIN user_groups ug ON ug.id = sp.group_id
                  WHERE ug.name = 'Administradores' AND sp.screen_key = 'fluxos_processos'
                    AND sp.permission_level = 'edit') THEN
    RAISE EXCEPTION 'Administradores sem Edição em fluxos_processos';
  END IF;

  SELECT count(*) INTO v_n FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relrowsecurity
     AND c.relname IN ('processos_grupos', 'processos_cargos', 'processos', 'processos_versoes');
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'RLS habilitada em % das 4 tabelas novas', v_n;
  END IF;

  -- Política duplicada é erro recorrente: uma por tabela e comando
  IF EXISTS (SELECT 1 FROM pg_policies
              WHERE schemaname = 'public'
                AND tablename IN ('processos_grupos', 'processos_cargos', 'processos', 'processos_versoes')
              GROUP BY tablename, cmd HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Política duplicada nas tabelas de processos';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'processo_mudar_status'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'processo_mudar_status ausente, sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.processo_mudar_status(uuid, text, text)', 'execute') THEN
    RAISE EXCEPTION 'processo_mudar_status executável por anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname IN ('processos_proteger', 'processos_registrar_criacao',
                                                     'processos_definir_ordem')
                AND pronamespace = 'public'::regnamespace
                AND NOT (prosecdef AND proconfig @> ARRAY['search_path=public'])) THEN
    RAISE EXCEPTION 'Função de gatilho de processos sem SECURITY DEFINER ou sem search_path fixo';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'processos-anexos' AND NOT public) THEN
    RAISE EXCEPTION 'Bucket processos-anexos ausente ou público';
  END IF;

  -- Dados de apoio (como postgres: grupos e cargos vêm da carga)
  INSERT INTO processos_grupos (nome) VALUES ('Teste — raiz') RETURNING id INTO v_grupo;
  INSERT INTO processos_grupos (pai_id, nome) VALUES (v_grupo, 'Teste — folha') RETURNING id INTO v_subgrupo;
  INSERT INTO processos_cargos (nome) VALUES ('Teste — Analista') RETURNING id INTO v_cargo;

  -- Visualização para o leitor, num grupo do próprio teste
  INSERT INTO user_groups (name) VALUES ('Teste — leitores de fluxos') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  -- -------------------------------------------------------------------
  -- 2. Editor cria e edita
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_n FROM processos_grupos WHERE id IN (v_grupo, v_subgrupo);
  IF v_n <> 2 THEN RAISE EXCEPTION 'Editor não lê os grupos (% de 2)', v_n; END IF;

  INSERT INTO processos (grupo_id, codigo, nome, dono_cargo_id)
  VALUES (v_subgrupo, 'T.1', 'Processo de teste', v_cargo)
  RETURNING id INTO v_processo;

  SELECT * INTO v_r FROM processos WHERE id = v_processo;
  IF v_r.status <> 'rascunho' OR v_r.versao <> '0.1' OR v_r.ordem <> 0 OR v_r.created_by <> v_editor THEN
    RAISE EXCEPTION 'Processo criado com status %, versão %, ordem % ou autor errado', v_r.status, v_r.versao, v_r.ordem;
  END IF;
  IF v_r.fluxo <> '{"nodes": [], "edges": []}'::jsonb THEN
    RAISE EXCEPTION 'Fluxo inicial diferente de vazio: %', v_r.fluxo;
  END IF;

  SELECT * INTO v_r FROM processos_versoes WHERE processo_id = v_processo;
  IF v_r IS NULL OR v_r.versao <> '0.1' OR v_r.status <> 'rascunho'
     OR v_r.observacao <> 'Processo criado' OR v_r.autor_id <> v_editor THEN
    RAISE EXCEPTION 'Versão 0.1 não registrada na criação';
  END IF;

  -- Segundo processo do grupo vem depois na ordem
  INSERT INTO processos (grupo_id, nome) VALUES (v_subgrupo, 'Outro processo') RETURNING id INTO v_outro;
  IF (SELECT ordem FROM processos WHERE id = v_outro) <> 1 THEN
    RAISE EXCEPTION 'Ordem do segundo processo do grupo diferente de 1';
  END IF;

  -- Código repetido
  v_falhou := false;
  BEGIN
    INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_subgrupo, 'T.1', 'Repetido');
  EXCEPTION WHEN unique_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Código de processo repetido foi aceito'; END IF;

  -- Pela API o processo nasce rascunho 0.1
  v_falhou := false;
  BEGIN
    INSERT INTO processos (grupo_id, nome, status, versao) VALUES (v_subgrupo, 'Já publicado', 'publicado', '1.0');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Processo criado já publicado pela API'; END IF;

  UPDATE processos
     SET objetivo = 'Objetivo do teste',
         fluxo = '{"nodes": [{"id": "t1", "type": "tarefa", "position": {"x": 0, "y": 0}, "data": {"rotulo": "Etapa"}}], "edges": []}'
   WHERE id = v_processo;
  IF (SELECT objetivo FROM processos WHERE id = v_processo) <> 'Objetivo do teste' THEN
    RAISE EXCEPTION 'Editor não conseguiu alterar o rascunho';
  END IF;

  -- Status e versão não mudam por UPDATE direto
  v_falhou := false;
  BEGIN
    UPDATE processos SET status = 'publicado' WHERE id = v_processo;
  EXCEPTION WHEN OTHERS THEN
    v_falhou := true;
    v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT LIKE '%aprovação%' THEN
    RAISE EXCEPTION 'Status mudou por UPDATE direto (mensagem: %)', v_msg;
  END IF;

  -- -------------------------------------------------------------------
  -- 3. Aprovação
  -- -------------------------------------------------------------------
  -- Transição inválida (publicar direto do rascunho vale desde 20261212000002)
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_processo, 'devolver', NULL);
  EXCEPTION WHEN OTHERS THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Rascunho devolvido sem estar em revisão'; END IF;

  PERFORM processo_mudar_status(v_processo, 'enviar_revisao', NULL);
  SELECT * INTO v_r FROM processos WHERE id = v_processo;
  IF v_r.status <> 'em_revisao' OR v_r.versao <> '0.1' THEN
    RAISE EXCEPTION 'Enviar para revisão deixou status % versão %', v_r.status, v_r.versao;
  END IF;
  IF (SELECT status || '|' || observacao FROM processos_versoes WHERE processo_id = v_processo AND versao = '0.1')
     <> 'em_revisao|Enviado para revisão' THEN
    RAISE EXCEPTION 'Versão 0.1 não acompanhou o envio para revisão';
  END IF;

  PERFORM processo_mudar_status(v_processo, 'devolver', 'Faltou o RACI');
  IF (SELECT status FROM processos WHERE id = v_processo) <> 'rascunho'
     OR (SELECT observacao FROM processos_versoes WHERE processo_id = v_processo AND versao = '0.1') <> 'Faltou o RACI' THEN
    RAISE EXCEPTION 'Devolver não voltou para rascunho com a observação';
  END IF;

  PERFORM processo_mudar_status(v_processo, 'enviar_revisao', NULL);
  PERFORM processo_mudar_status(v_processo, 'publicar', NULL);
  SELECT * INTO v_r FROM processos_versoes WHERE processo_id = v_processo AND versao = '0.1';
  IF v_r.status <> 'publicado' OR v_r.conteudo IS NULL
     OR v_r.conteudo ->> 'objetivo' <> 'Objetivo do teste'
     OR jsonb_array_length(v_r.conteudo -> 'fluxo' -> 'nodes') <> 1 THEN
    RAISE EXCEPTION 'Publicar não guardou o retrato do processo na versão';
  END IF;

  -- Publicado não muda
  v_falhou := false;
  BEGIN
    UPDATE processos SET nome = 'Mudou depois de publicado' WHERE id = v_processo;
  EXCEPTION WHEN OTHERS THEN
    v_falhou := true;
    v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT LIKE '%nova versão%' THEN
    RAISE EXCEPTION 'Processo publicado foi alterado (mensagem: %)', v_msg;
  END IF;

  PERFORM processo_mudar_status(v_processo, 'nova_versao', NULL);
  SELECT * INTO v_r FROM processos WHERE id = v_processo;
  IF v_r.status <> 'rascunho' OR v_r.versao <> '0.2' THEN
    RAISE EXCEPTION 'Nova versão deixou status % versão %', v_r.status, v_r.versao;
  END IF;
  SELECT count(*) INTO v_n FROM processos_versoes WHERE processo_id = v_processo;
  IF v_n <> 2 THEN RAISE EXCEPTION 'Nova versão com % linhas de versão (esperado 2)', v_n; END IF;
  IF (SELECT status FROM processos_versoes WHERE processo_id = v_processo AND versao = '0.1') <> 'publicado' THEN
    RAISE EXCEPTION 'A versão publicada anterior mudou de status';
  END IF;

  -- Ação desconhecida
  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_processo, 'arquivar', NULL);
  EXCEPTION WHEN OTHERS THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Ação desconhecida aceita'; END IF;

  -- Versões não são gravadas direto pela API
  v_falhou := false;
  BEGIN
    INSERT INTO processos_versoes (processo_id, versao, status) VALUES (v_processo, '9.9', 'publicado');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Versão gravada direto pela API'; END IF;

  -- Rascunho nunca publicado pode ser excluído; o que já teve versão publicada, não
  DELETE FROM processos WHERE id = v_processo;
  IF NOT EXISTS (SELECT 1 FROM processos WHERE id = v_processo) THEN
    RAISE EXCEPTION 'Processo com versão publicada foi excluído';
  END IF;

  -- Anexos: editor envia
  INSERT INTO storage.objects (bucket_id, name) VALUES ('processos-anexos', v_processo || '/a/arquivo.pdf');

  -- -------------------------------------------------------------------
  -- 4. Leitor (só Visualização)
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);

  IF NOT EXISTS (SELECT 1 FROM processos WHERE id = v_processo)
     OR NOT EXISTS (SELECT 1 FROM processos_versoes WHERE processo_id = v_processo)
     OR NOT EXISTS (SELECT 1 FROM processos_cargos WHERE id = v_cargo) THEN
    RAISE EXCEPTION 'Leitor não lê processos, versões ou cargos';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'processos-anexos') THEN
    RAISE EXCEPTION 'Leitor não lê os anexos';
  END IF;

  UPDATE processos SET objetivo = 'Alterado pelo leitor' WHERE id = v_processo;
  IF (SELECT objetivo FROM processos WHERE id = v_processo) = 'Alterado pelo leitor' THEN
    RAISE EXCEPTION 'Leitor alterou o processo';
  END IF;

  v_falhou := false;
  BEGIN
    INSERT INTO processos (grupo_id, nome) VALUES (v_subgrupo, 'Do leitor');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor criou processo'; END IF;

  v_falhou := false;
  BEGIN
    PERFORM processo_mudar_status(v_processo, 'enviar_revisao', NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor mudou o status'; END IF;

  v_falhou := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('processos-anexos', v_processo || '/b/leitor.pdf');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor enviou anexo'; END IF;

  -- -------------------------------------------------------------------
  -- 5. Sem acesso
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_acesso, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_n FROM processos;
  IF v_n <> 0 THEN RAISE EXCEPTION 'Usuário sem acesso leu % processos', v_n; END IF;
  SELECT count(*) INTO v_n FROM processos_grupos;
  IF v_n <> 0 THEN RAISE EXCEPTION 'Usuário sem acesso leu % grupos', v_n; END IF;

  -- Rascunho nunca publicado: o editor exclui
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);
  DELETE FROM processos WHERE id = v_outro;
  IF EXISTS (SELECT 1 FROM processos WHERE id = v_outro) THEN
    RAISE EXCEPTION 'Editor não excluiu o rascunho nunca publicado';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
