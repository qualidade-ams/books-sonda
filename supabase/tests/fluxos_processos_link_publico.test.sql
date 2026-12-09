-- =====================================================================
-- Teste da migration 20261212000001_fluxos_processos_link_publico
--
-- Cada pasta principal (raiz da árvore) tem um link público fixo, só de
-- leitura: quem abre vê os processos daquela pasta na última versão
-- publicada, sem login. Rascunho e revisão não aparecem. O link pode ser
-- desativado, reativado ou trocado por um novo (quem tem Edição).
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
  v_raiz uuid;
  v_folha uuid;
  v_outra_raiz uuid;
  v_cargo uuid;
  v_publicado uuid;
  v_rascunho uuid;
  v_de_fora uuid;
  v_token text;
  v_token_novo text;
  v_j jsonb;
  v_p jsonb;
  v_n int;
  v_falhou boolean;
BEGIN
  IF v_editor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um usuário no grupo Administradores';
  END IF;
  IF v_leitor IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um usuário sem acesso a Fluxos de Processos';
  END IF;

  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'processos_links_publicos'
                    AND relnamespace = 'public'::regnamespace AND relrowsecurity) THEN
    RAISE EXCEPTION 'processos_links_publicos ausente ou sem RLS';
  END IF;
  SELECT count(DISTINCT cmd) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'processos_links_publicos';
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'processos_links_publicos com políticas para % de 4 comandos', v_n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'processos_links_publicos'
              GROUP BY cmd HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Política duplicada em processos_links_publicos';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'processos_links_publicos'
                AND 'anon' = ANY (roles)) THEN
    RAISE EXCEPTION 'Política de processos_links_publicos aberta para anon';
  END IF;

  SELECT count(*) INTO v_n FROM pg_proc
   WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('processos_publico', 'processos_publico_detalhe', 'processos_link_publico_alterar',
                     'processos_link_publico_criar')
     AND prosecdef AND proconfig @> ARRAY['search_path=public'];
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'Funções do link público: % de 4 com SECURITY DEFINER e search_path fixo', v_n;
  END IF;
  IF NOT has_function_privilege('anon', 'public.processos_publico(text)', 'execute')
     OR NOT has_function_privilege('anon', 'public.processos_publico_detalhe(text, uuid)', 'execute') THEN
    RAISE EXCEPTION 'Leitura pública não executável por anon';
  END IF;
  IF has_function_privilege('anon', 'public.processos_link_publico_alterar(uuid, text)', 'execute') THEN
    RAISE EXCEPTION 'processos_link_publico_alterar executável por anon';
  END IF;
  IF has_function_privilege('anon', 'public.processos_link_publico_criar()', 'execute')
     OR has_function_privilege('authenticated', 'public.processos_link_publico_criar()', 'execute') THEN
    RAISE EXCEPTION 'Função de gatilho do link público executável pela API';
  END IF;

  -- Toda pasta principal que já existia ganhou link ativo
  SELECT count(*) INTO v_n FROM processos_grupos g
   WHERE g.pai_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM processos_links_publicos l WHERE l.grupo_id = g.id AND l.ativo);
  IF v_n > 0 THEN
    RAISE EXCEPTION '% pastas principais sem link público ativo', v_n;
  END IF;

  -- -------------------------------------------------------------------
  -- 2. Pasta principal nova ganha link; subpasta não
  -- -------------------------------------------------------------------
  INSERT INTO processos_grupos (nome) VALUES ('Teste — raiz pública') RETURNING id INTO v_raiz;
  INSERT INTO processos_grupos (pai_id, nome) VALUES (v_raiz, 'Teste — folha') RETURNING id INTO v_folha;
  INSERT INTO processos_grupos (nome) VALUES ('Teste — outra raiz') RETURNING id INTO v_outra_raiz;
  INSERT INTO processos_cargos (nome) VALUES ('Teste — Cargo público') RETURNING id INTO v_cargo;

  SELECT token INTO v_token FROM processos_links_publicos WHERE grupo_id = v_raiz AND ativo;
  IF v_token IS NULL THEN
    RAISE EXCEPTION 'Pasta principal nova sem link público';
  END IF;
  IF v_token !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION 'Token fora do formato esperado (32 hexadecimais): %', v_token;
  END IF;
  IF EXISTS (SELECT 1 FROM processos_links_publicos WHERE grupo_id = v_folha) THEN
    RAISE EXCEPTION 'Subpasta ganhou link público';
  END IF;
  IF (SELECT token FROM processos_links_publicos WHERE grupo_id = v_outra_raiz) = v_token THEN
    RAISE EXCEPTION 'Duas pastas com o mesmo token';
  END IF;

  INSERT INTO user_groups (name) VALUES ('Teste — leitores do link') RETURNING id INTO v_grupo_leitor;
  INSERT INTO screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo_leitor, 'fluxos_processos', 'view');
  INSERT INTO user_group_assignments (user_id, group_id) VALUES (v_leitor, v_grupo_leitor);

  -- -------------------------------------------------------------------
  -- 3. Processos: publicado, rascunho e de outra pasta
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  INSERT INTO processos (grupo_id, codigo, nome, dono_cargo_id, objetivo)
  VALUES (v_folha, 'TP.1', 'Processo publicado', v_cargo, 'Objetivo publicado')
  RETURNING id INTO v_publicado;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_folha, 'TP.2', 'Só rascunho')
  RETURNING id INTO v_rascunho;
  INSERT INTO processos (grupo_id, codigo, nome) VALUES (v_outra_raiz, 'TP.3', 'De outra pasta')
  RETURNING id INTO v_de_fora;

  PERFORM processo_mudar_status(v_publicado, 'enviar_revisao', NULL);
  PERFORM processo_mudar_status(v_publicado, 'publicar', NULL);
  PERFORM processo_mudar_status(v_de_fora, 'enviar_revisao', NULL);
  PERFORM processo_mudar_status(v_de_fora, 'publicar', NULL);

  -- Nova versão em elaboração: o link continua mostrando a publicada
  PERFORM processo_mudar_status(v_publicado, 'nova_versao', NULL);
  UPDATE processos SET objetivo = 'Objetivo em elaboração' WHERE id = v_publicado;

  -- -------------------------------------------------------------------
  -- 4. Visitante sem login
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'anon', true);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);

  SELECT count(*) INTO v_n FROM processos_links_publicos;
  IF v_n <> 0 THEN RAISE EXCEPTION 'Visitante lê a tabela de links (% linhas)', v_n; END IF;
  SELECT count(*) INTO v_n FROM processos;
  IF v_n <> 0 THEN RAISE EXCEPTION 'Visitante lê a tabela de processos (% linhas)', v_n; END IF;

  v_j := processos_publico(v_token);
  IF v_j IS NULL THEN RAISE EXCEPTION 'Link ativo não devolveu a pasta'; END IF;
  IF v_j -> 'raiz' ->> 'id' <> v_raiz::text OR v_j -> 'raiz' ->> 'nome' <> 'Teste — raiz pública' THEN
    RAISE EXCEPTION 'Raiz errada no link: %', v_j -> 'raiz';
  END IF;
  IF jsonb_array_length(v_j -> 'grupos') <> 1 OR v_j -> 'grupos' -> 0 ->> 'id' <> v_folha::text
     OR v_j -> 'grupos' -> 0 ->> 'pai_id' <> v_raiz::text THEN
    RAISE EXCEPTION 'Subpastas erradas no link: %', v_j -> 'grupos';
  END IF;
  IF jsonb_array_length(v_j -> 'processos') <> 1 THEN
    RAISE EXCEPTION 'Link devolveu % processos (esperado só o publicado)', jsonb_array_length(v_j -> 'processos');
  END IF;
  v_p := v_j -> 'processos' -> 0;
  IF v_p ->> 'id' <> v_publicado::text OR v_p ->> 'grupo_id' <> v_folha::text
     OR v_p ->> 'versao' <> '0.1' OR v_p ->> 'objetivo' <> 'Objetivo publicado'
     OR v_p ->> 'nome' <> 'Processo publicado' OR v_p ->> 'dono_cargo_id' <> v_cargo::text
     OR v_p ->> 'publicado_em' IS NULL THEN
    RAISE EXCEPTION 'Processo do link diferente da versão publicada: %', v_p;
  END IF;
  -- A lista é leve: o diagrama vem por processo
  IF v_p ? 'fluxo' OR v_p ? 'mapa_mental' THEN
    RAISE EXCEPTION 'Lista do link traz o diagrama dos processos';
  END IF;

  v_p := processos_publico_detalhe(v_token, v_publicado);
  IF v_p IS NULL OR v_p ->> 'versao' <> '0.1' OR jsonb_typeof(v_p -> 'fluxo' -> 'nodes') <> 'array'
     OR NOT (v_p ? 'mapa_mental') THEN
    RAISE EXCEPTION 'Detalhe do processo publicado incompleto: %', v_p;
  END IF;
  IF processos_publico_detalhe(v_token, v_rascunho) IS NOT NULL THEN
    RAISE EXCEPTION 'Detalhe devolveu processo nunca publicado';
  END IF;
  IF processos_publico_detalhe(v_token, v_de_fora) IS NOT NULL THEN
    RAISE EXCEPTION 'Detalhe devolveu processo de outra pasta';
  END IF;
  IF processos_publico_detalhe('0123456789abcdef0123456789abcdef', v_publicado) IS NOT NULL THEN
    RAISE EXCEPTION 'Detalhe abriu com token inexistente';
  END IF;
  IF v_j::text ~* '"(autor|autor_id|observacao|created_by|updated_by)"' THEN
    RAISE EXCEPTION 'Link expõe autoria ou observação da versão';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j -> 'cargos') c
                  WHERE c ->> 'id' = v_cargo::text AND c ->> 'nome' = 'Teste — Cargo público') THEN
    RAISE EXCEPTION 'Cargo do processo ausente no link';
  END IF;

  IF processos_publico('0123456789abcdef0123456789abcdef') IS NOT NULL
     OR processos_publico(NULL) IS NOT NULL OR processos_publico('') IS NOT NULL THEN
    RAISE EXCEPTION 'Token inexistente devolveu dados';
  END IF;

  v_falhou := false;
  BEGIN
    PERFORM processos_link_publico_alterar(v_raiz, 'desativar');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Visitante alterou o link'; END IF;

  -- -------------------------------------------------------------------
  -- 5. Nova versão publicada aparece no mesmo link
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);
  PERFORM processo_mudar_status(v_publicado, 'enviar_revisao', NULL);

  v_p := processos_publico(v_token) -> 'processos' -> 0;
  IF v_p ->> 'versao' <> '0.1' OR v_p ->> 'objetivo' <> 'Objetivo publicado' THEN
    RAISE EXCEPTION 'Versão em revisão apareceu no link: %', v_p ->> 'versao';
  END IF;

  PERFORM processo_mudar_status(v_publicado, 'publicar', NULL);
  v_p := processos_publico(v_token) -> 'processos' -> 0;
  IF v_p ->> 'versao' <> '0.2' OR v_p ->> 'objetivo' <> 'Objetivo em elaboração' THEN
    RAISE EXCEPTION 'Link não mostra a nova versão publicada: % / %', v_p ->> 'versao', v_p ->> 'objetivo';
  END IF;
  IF processos_publico_detalhe(v_token, v_publicado) ->> 'versao' <> '0.2' THEN
    RAISE EXCEPTION 'Detalhe não acompanhou a nova versão publicada';
  END IF;

  -- -------------------------------------------------------------------
  -- 6. Leitor vê o link, mas não altera
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_leitor, 'role', 'authenticated')::text, true);
  IF NOT EXISTS (SELECT 1 FROM processos_links_publicos WHERE grupo_id = v_raiz AND token = v_token) THEN
    RAISE EXCEPTION 'Leitor não vê o link da pasta';
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM processos_link_publico_alterar(v_raiz, 'regenerar');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Leitor trocou o link'; END IF;
  UPDATE processos_links_publicos SET ativo = false WHERE grupo_id = v_raiz;
  IF NOT (SELECT ativo FROM processos_links_publicos WHERE grupo_id = v_raiz) THEN
    RAISE EXCEPTION 'Leitor desativou o link por UPDATE direto';
  END IF;

  -- -------------------------------------------------------------------
  -- 7. Editor desativa, reativa e troca o link
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_editor, 'role', 'authenticated')::text, true);

  PERFORM processos_link_publico_alterar(v_raiz, 'desativar');
  IF processos_publico(v_token) IS NOT NULL THEN
    RAISE EXCEPTION 'Link desativado continua abrindo';
  END IF;

  PERFORM processos_link_publico_alterar(v_raiz, 'ativar');
  IF processos_publico(v_token) IS NULL THEN
    RAISE EXCEPTION 'Link reativado não abre';
  END IF;

  SELECT token INTO v_token_novo FROM processos_link_publico_alterar(v_raiz, 'regenerar');
  IF v_token_novo IS NULL OR v_token_novo = v_token OR v_token_novo !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION 'Novo link não gerou outro token';
  END IF;
  IF processos_publico(v_token) IS NOT NULL THEN
    RAISE EXCEPTION 'Link antigo continua abrindo depois de trocado';
  END IF;
  IF processos_publico(v_token_novo) -> 'raiz' ->> 'id' <> v_raiz::text THEN
    RAISE EXCEPTION 'Novo link não abre a pasta';
  END IF;

  v_falhou := false;
  BEGIN
    PERFORM processos_link_publico_alterar(v_raiz, 'apagar');
  EXCEPTION WHEN invalid_parameter_value THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Ação desconhecida aceita'; END IF;

  -- -------------------------------------------------------------------
  -- 8. Pasta que deixa de ser principal não abre pelo link
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'postgres', true);
  UPDATE processos_grupos SET pai_id = v_outra_raiz WHERE id = v_raiz;
  IF processos_publico(v_token_novo) IS NOT NULL THEN
    RAISE EXCEPTION 'Link abre pasta que virou subpasta';
  END IF;
  -- Subpasta que vira principal ganha link
  UPDATE processos_grupos SET pai_id = NULL WHERE id = v_folha;
  IF NOT EXISTS (SELECT 1 FROM processos_links_publicos WHERE grupo_id = v_folha AND ativo) THEN
    RAISE EXCEPTION 'Subpasta promovida a principal sem link';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $teste$;
