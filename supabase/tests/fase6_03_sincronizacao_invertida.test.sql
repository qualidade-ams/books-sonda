-- Teste da migration 20261216000004_fase6_sincronizacao_invertida.sql (Fase 6, B3)
-- Depende da 20261216000003 (salvar_empresa, alterar_status_empresa).
-- Rodar no SQL Editor depois das migrations. Tudo é revertido no fim: o teste
-- termina com o erro proposital "TESTE OK — tudo revertido".
--
-- Confere:
--   1. empresa criada na tela nova existe no cadastro atual na mesma transação
--      (campos, tipo de cobrança, produtos, grupos)
--   2. Taxa GALLERY ↔ produtos GALLERY/FISCAL
--   3. edição da identidade e do Book vai para o cadastro atual
--   4. Tem AMS e Em projeto derivados das soluções; o gatilho antigo não espalha o AMS
--   5. cancelar solução tira o produto
--   6. status vai para o cadastro atual
--   7. o cadastro atual continua sincronizando para o novo (convivência), sem laço
--   8. a D-12 do cadastro atual não barra a sincronização invertida
--   9. inativar_empresas_vencidas grava no cadastro novo e o atual acompanha
--  10. conferir_sincronizacao_empresas: permissão e divergência
DO $$
DECLARE
  v_admin UUID;
  v_sem_permissao UUID := gen_random_uuid();
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_id UUID;
  v_g UUID;
  v_n INTEGER;
  v_estado TEXT;
  v_txt TEXT;
  r RECORD;
BEGIN
  SELECT uga.user_id INTO v_admin
    FROM user_group_assignments uga
    JOIN screen_permissions sp ON sp.group_id = uga.group_id
   WHERE sp.screen_key = 'empresas' AND sp.permission_level = 'edit'
   LIMIT 1;
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'pré-condição: nenhum usuário com edição em empresas';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);

  SELECT id INTO v_g FROM grupos_responsaveis ORDER BY id LIMIT 1;
  IF v_g IS NULL THEN
    RAISE EXCEPTION 'pré-condição: nenhum grupo de responsáveis';
  END IF;

  -- 1. Nova empresa ----------------------------------------------------------------
  v_id := salvar_empresa(NULL,
    jsonb_build_object(
      'nome_completo', 'TESTE FASE6 SINC', 'nome_abreviado', 'T6 SINC',
      'email_gestor', 'cs.sinc@exemplo.com', 'email_comercial', 'com.sinc@exemplo.com',
      'vigencia_inicio', '2026-01-01', 'tipo_cobranca', 'ticket', 'taxa_gallery', true,
      'tipo_book', 'qualidade', 'template_padrao', 'portugues', 'observacao', 'obs nova',
      'meta_sla_percentual', 95, 'quantidade_minima_chamados_sla', 10),
    '[{"codigo": "COMEX", "contratada": true}, {"codigo": "FISCAIS", "contratada": true}]'::jsonb,
    ARRAY[v_g]);

  SELECT * INTO r FROM empresas_clientes WHERE id = v_id;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'a empresa criada na tela nova deveria existir no cadastro atual';
  END IF;
  IF r.nome_completo <> 'TESTE FASE6 SINC' OR r.nome_abreviado <> 'T6 SINC' OR r.status <> 'ativo'
     OR r.email_gestor <> 'cs.sinc@exemplo.com' OR r.email_comercial <> 'com.sinc@exemplo.com'
     OR r.vigencia_inicial <> '2026-01-01' OR r.tipo_cobranca::text <> 'ticket' OR r.tipo_book::text <> 'qualidade'
     OR r.template_padrao <> 'portugues' OR r.observacao <> 'obs nova' OR r.meta_sla_percentual <> 95
     OR r.quantidade_minima_chamados_sla <> 10 OR NOT r.tem_ams OR r.em_projeto THEN
    RAISE EXCEPTION 'cadastro atual criado com campos errados: %', row_to_json(r);
  END IF;

  SELECT string_agg(upper(produto), ',' ORDER BY upper(produto)) INTO v_txt FROM empresa_produtos WHERE empresa_id = v_id;
  IF v_txt IS DISTINCT FROM 'COMEX,GALLERY' THEN
    RAISE EXCEPTION 'produtos deveriam ser COMEX,GALLERY (são %)', v_txt;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM empresa_grupos WHERE empresa_id = v_id AND grupo_id = v_g) THEN
    RAISE EXCEPTION 'o grupo de responsáveis da empresa nova deveria ser gravado';
  END IF;
  IF EXISTS (SELECT 1 FROM sincronizacao_legado_falhas WHERE registro_id = v_id::text AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION 'a sincronização invertida registrou falha: %',
      (SELECT erro FROM sincronizacao_legado_falhas WHERE registro_id = v_id::text ORDER BY id DESC LIMIT 1);
  END IF;
  IF COALESCE(current_setting('app.origem', true), '') <> '' THEN
    RAISE EXCEPTION 'app.origem deveria voltar vazio (está %)', current_setting('app.origem', true);
  END IF;
  IF EXISTS (SELECT 1 FROM conferir_sincronizacao_empresas() WHERE empresa_id = v_id) THEN
    RAISE EXCEPTION 'conferência deveria estar limpa para a empresa nova';
  END IF;

  -- 2. Taxa GALLERY desligada: FISCAL no lugar ---------------------------------------
  PERFORM salvar_empresa(v_id, jsonb_build_object('taxa_gallery', false));
  SELECT string_agg(upper(produto), ',' ORDER BY upper(produto)) INTO v_txt FROM empresa_produtos WHERE empresa_id = v_id;
  IF v_txt IS DISTINCT FROM 'COMEX,FISCAL' THEN
    RAISE EXCEPTION 'sem taxa GALLERY os produtos deveriam ser COMEX,FISCAL (são %)', v_txt;
  END IF;

  -- 3. Identidade e Book ----------------------------------------------------------------
  PERFORM salvar_empresa(v_id, jsonb_build_object(
    'nome_completo', 'Teste Fase6 Sinc Dois', 'email_tm', 'tm.sinc@exemplo.com', 'book_anexo', true,
    'link_sharepoint', 'https://exemplo.com/pasta', 'observacao', ''));
  SELECT * INTO r FROM empresas_clientes WHERE id = v_id;
  IF r.nome_completo <> 'TESTE FASE6 SINC DOIS' OR r.email_tm <> 'tm.sinc@exemplo.com' OR NOT r.anexo
     OR r.link_sharepoint <> 'https://exemplo.com/pasta' OR r.observacao IS NOT NULL THEN
    RAISE EXCEPTION 'edição não chegou ao cadastro atual: %', row_to_json(r);
  END IF;

  -- 4. AMS e projeto por solução ----------------------------------------------------------
  PERFORM salvar_empresa(v_id, '{}'::jsonb,
    '[{"codigo": "COMEX", "tem_ams": false},
      {"codigo": "FISCAIS", "em_projeto": true, "justificativa_projeto": "Implantação"}]'::jsonb);
  IF (SELECT es.tem_ams FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
       WHERE es.empresa_id = v_id AND s.codigo = 'COMEX' AND es.data_cancelamento IS NULL) THEN
    RAISE EXCEPTION 'o AMS da empresa não deveria ser espalhado de volta para a COMEX';
  END IF;
  SELECT tem_ams, em_projeto INTO r FROM empresas WHERE id = v_id;
  IF NOT r.tem_ams OR NOT r.em_projeto THEN
    RAISE EXCEPTION 'empresa deveria ter AMS e Em projeto derivados das soluções: %', row_to_json(r);
  END IF;
  SELECT tem_ams, em_projeto INTO r FROM empresas_clientes WHERE id = v_id;
  IF NOT r.tem_ams OR NOT r.em_projeto THEN
    RAISE EXCEPTION 'cadastro atual deveria ter AMS e Em projeto: %', row_to_json(r);
  END IF;

  PERFORM salvar_empresa(v_id, '{}'::jsonb, '[{"codigo": "FISCAIS", "tem_ams": false, "em_projeto": false}]'::jsonb);
  SELECT tem_ams, em_projeto INTO r FROM empresas_clientes WHERE id = v_id;
  IF r.tem_ams OR r.em_projeto THEN
    RAISE EXCEPTION 'sem AMS e sem projeto nas soluções, o cadastro atual deveria ficar sem: %', row_to_json(r);
  END IF;

  -- AMS da empresa volta a verdadeiro por uma solução só: a outra continua sem
  PERFORM salvar_empresa(v_id, '{}'::jsonb, '[{"codigo": "FISCAIS", "tem_ams": true}]'::jsonb);
  IF NOT (SELECT tem_ams FROM empresas_clientes WHERE id = v_id) THEN
    RAISE EXCEPTION 'AMS na FISCAIS deveria ligar o AMS do cadastro atual';
  END IF;
  IF (SELECT es.tem_ams FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
       WHERE es.empresa_id = v_id AND s.codigo = 'COMEX' AND es.data_cancelamento IS NULL) THEN
    RAISE EXCEPTION 'ligar o AMS da empresa não deveria ligar o da COMEX';
  END IF;

  -- 5. Cancelar solução tira o produto ------------------------------------------------------
  PERFORM salvar_empresa(v_id, '{}'::jsonb,
    '[{"codigo": "COMEX", "contratada": false, "motivo_cancelamento": "Fim do contrato"}]'::jsonb);
  SELECT string_agg(upper(produto), ',' ORDER BY upper(produto)) INTO v_txt FROM empresa_produtos WHERE empresa_id = v_id;
  IF v_txt IS DISTINCT FROM 'FISCAL' THEN
    RAISE EXCEPTION 'cancelar COMEX deveria deixar só FISCAL (ficou %)', v_txt;
  END IF;
  PERFORM salvar_empresa(v_id, '{}'::jsonb,
    '[{"codigo": "FISCAIS", "contratada": false, "motivo_cancelamento": "Fim do contrato"}]'::jsonb);
  IF EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = v_id) THEN
    RAISE EXCEPTION 'cancelar FISCAIS deveria tirar FISCAL e GALLERY';
  END IF;

  -- 6. Status -------------------------------------------------------------------------------
  PERFORM alterar_status_empresa(v_id, 'inativo', 'Contrato encerrado');
  SELECT status, descricao_status INTO r FROM empresas_clientes WHERE id = v_id;
  IF r.status <> 'inativo' OR r.descricao_status <> 'Contrato encerrado' THEN
    RAISE EXCEPTION 'inativação não chegou ao cadastro atual: %', row_to_json(r);
  END IF;
  PERFORM alterar_status_empresa(v_id, 'ativo', NULL);
  IF (SELECT status FROM empresas_clientes WHERE id = v_id) <> 'ativo' THEN
    RAISE EXCEPTION 'reativação não chegou ao cadastro atual';
  END IF;

  -- 7. Cadastro atual → novo (convivência), sem laço -------------------------------------------
  UPDATE empresas_clientes SET observacao = 'obs do legado', tipo_cobranca = 'outros' WHERE id = v_id;
  SELECT observacao, tipo_cobranca INTO r FROM empresas WHERE id = v_id;
  IF r.observacao IS DISTINCT FROM 'obs do legado' OR r.tipo_cobranca <> 'outros' THEN
    RAISE EXCEPTION 'edição no cadastro atual deveria chegar ao novo: %', row_to_json(r);
  END IF;

  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_id, 'GALLERY');
  IF NOT (SELECT taxa_gallery FROM empresas WHERE id = v_id) THEN
    RAISE EXCEPTION 'GALLERY no cadastro atual deveria ligar a taxa GALLERY no novo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
                  WHERE es.empresa_id = v_id AND s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL) THEN
    RAISE EXCEPTION 'GALLERY no cadastro atual deveria reabrir a FISCAIS';
  END IF;
  SELECT string_agg(upper(produto), ',' ORDER BY upper(produto)) INTO v_txt FROM empresa_produtos WHERE empresa_id = v_id;
  IF v_txt IS DISTINCT FROM 'GALLERY' THEN
    RAISE EXCEPTION 'a sincronização não deveria devolver produtos ao cadastro atual (ficou %)', v_txt;
  END IF;
  IF COALESCE(current_setting('app.origem', true), '') <> '' THEN
    RAISE EXCEPTION 'app.origem deveria voltar vazio depois da gravação no cadastro atual';
  END IF;

  -- 8. D-12 do cadastro atual não barra a sincronização invertida --------------------------------
  v_estado := NULL;
  BEGIN
    UPDATE empresas_clientes SET inicio_vigencia = '2025-06-01' WHERE id = v_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '23514' THEN
    RAISE EXCEPTION 'a D-12 deveria continuar barrando a gravação direta no cadastro atual (veio %)', v_estado;
  END IF;
  PERFORM set_config('app.origem', 'sincronizacao', true);
  UPDATE empresas_clientes SET inicio_vigencia = '2025-06-01' WHERE id = v_id;
  PERFORM set_config('app.origem', '', true);

  PERFORM salvar_empresa(v_id, jsonb_build_object('vigencia_inicio', '2026-03-01'));
  IF (SELECT vigencia_inicial FROM empresas_clientes WHERE id = v_id) <> '2026-03-01' THEN
    RAISE EXCEPTION 'a vigência deveria chegar ao cadastro atual mesmo com o banco legado antes dela';
  END IF;

  -- 9. Inativação por vigência vencida -----------------------------------------------------------
  PERFORM salvar_empresa(v_id, jsonb_build_object('vigencia_fim', (v_hoje - 1)::text));
  v_n := inativar_empresas_vencidas();
  IF v_n < 1 THEN
    RAISE EXCEPTION 'inativar_empresas_vencidas deveria inativar a empresa de teste (devolveu %)', v_n;
  END IF;
  SELECT status, descricao_status INTO r FROM empresas WHERE id = v_id;
  IF r.status <> 'inativo' OR r.descricao_status NOT LIKE 'Inativado automaticamente por vigência vencida em%' THEN
    RAISE EXCEPTION 'inativação automática deveria gravar no cadastro novo: %', row_to_json(r);
  END IF;
  IF (SELECT status FROM empresas_clientes WHERE id = v_id) <> 'inativo' THEN
    RAISE EXCEPTION 'inativação automática deveria chegar ao cadastro atual';
  END IF;

  -- Nada de falha registrada para a empresa de teste
  IF EXISTS (SELECT 1 FROM sincronizacao_legado_falhas WHERE registro_id = v_id::text AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION 'falha de sincronização registrada: %',
      (SELECT erro FROM sincronizacao_legado_falhas WHERE registro_id = v_id::text ORDER BY id DESC LIMIT 1);
  END IF;
  IF EXISTS (SELECT 1 FROM conferir_sincronizacao_empresas() WHERE empresa_id = v_id) THEN
    RAISE EXCEPTION 'conferência deveria estar limpa depois das edições: %',
      (SELECT string_agg(campo, ', ') FROM conferir_sincronizacao_empresas() WHERE empresa_id = v_id);
  END IF;

  -- 10. Conferência ---------------------------------------------------------------------------------
  PERFORM set_config('app.origem', 'sincronizacao', true);
  UPDATE empresas_clientes SET email_gestor = 'outro@exemplo.com' WHERE id = v_id;
  PERFORM set_config('app.origem', '', true);
  SELECT count(*) INTO v_n FROM conferir_sincronizacao_empresas()
   WHERE empresa_id = v_id AND campo = 'email_gestor' AND valor_atual = 'outro@exemplo.com';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'conferência deveria apontar o e-mail divergente';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_sem_permissao::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_permissao)::text, true);
  v_estado := NULL;
  BEGIN
    PERFORM count(*) FROM conferir_sincronizacao_empresas();
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'conferência sem permissão deveria dar 42501 (veio %)', v_estado;
  END IF;

  -- Funções seguras
  SELECT count(*) INTO v_n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
   WHERE p.proname IN ('sinc_empresa_para_legado', 'trg_sinc_empresa_para_legado', 'trg_empresas_solucoes_derivar',
                       'conferir_sincronizacao_empresas')
     AND p.prosecdef AND array_to_string(p.proconfig, ',') LIKE '%search_path=public%';
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'as funções novas devem ser SECURITY DEFINER com search_path = public (% de 4)', v_n;
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $$;
