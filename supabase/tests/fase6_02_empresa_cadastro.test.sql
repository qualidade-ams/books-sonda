-- Teste da migration 20261216000003_fase6_empresa_cadastro.sql (Fase 6, B2)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste
-- termina com o erro proposital "TESTE OK — tudo revertido".
--
-- Confere:
--   1. empresas.tipo_cobranca e empresas.taxa_gallery carregadas do cadastro atual
--   2. nome completo e nome abreviado únicos sem diferenciar maiúsculas
--   3. empresas.id gerado sozinho
--   4. alterar_status_empresa: permissão, justificativa, contatos e taxas
--   5. salvar_empresa: permissão, normalização, chave ausente não muda,
--      nome repetido, soluções (contratar, cancelar, reabrir), grupos, nova empresa
--   6. políticas de empresa_anexos pela tela Empresas
DO $$
DECLARE
  v_admin UUID;
  v_sem_permissao UUID := gen_random_uuid();
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_a UUID := gen_random_uuid();
  v_b UUID := gen_random_uuid();
  v_nova UUID;
  v_g1 UUID;
  v_g2 UUID;
  v_comex UUID;
  v_n INTEGER;
  v_estado TEXT;
  v_msg TEXT;
  r RECORD;
BEGIN
  -- 1. Carga das colunas novas -------------------------------------------------
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'tipo_cobranca'
       AND is_nullable = 'NO' AND column_default LIKE '%banco_horas%'
  ) THEN
    RAISE EXCEPTION 'empresas.tipo_cobranca não existe, aceita nulo ou não tem o padrão banco_horas';
  END IF;

  SELECT count(*) INTO v_n
    FROM empresas e JOIN empresas_clientes c ON c.id = e.id
   WHERE e.tipo_cobranca IS DISTINCT FROM COALESCE(c.tipo_cobranca::text, 'banco_horas');
  IF v_n > 0 THEN
    RAISE EXCEPTION '% empresa(s) com tipo_cobranca diferente do cadastro atual', v_n;
  END IF;

  SELECT count(*) INTO v_n
    FROM empresas e
   WHERE e.taxa_gallery IS DISTINCT FROM EXISTS (
     SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) = 'GALLERY');
  IF v_n > 0 THEN
    RAISE EXCEPTION '% empresa(s) com taxa_gallery diferente do GALLERY do cadastro atual', v_n;
  END IF;

  v_estado := NULL;
  BEGIN
    UPDATE empresas SET tipo_cobranca = 'xpto' WHERE id = (SELECT id FROM empresas LIMIT 1);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '23514' THEN
    RAISE EXCEPTION 'tipo_cobranca inválido deveria ser barrado pelo CHECK (veio %)', v_estado;
  END IF;

  -- Empresas de teste, criadas pelo cadastro atual (a sincronização cria a nova)
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, email_gestor, tem_ams, vigencia_inicial, observacao)
  VALUES (v_a, 'TESTE FASE6 ALFA', 'T6 ALFA', 'cs.alfa@exemplo.com', true, '2026-01-01', 'obs antiga'),
         (v_b, 'TESTE FASE6 BETA', 'T6 BETA', 'cs.beta@exemplo.com', true, '2026-01-01', NULL);
  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_a, 'COMEX');
  INSERT INTO clientes (empresa_id, nome_completo, email, status)
  VALUES (v_a, 'Contato Teste Ativo', 'ativo@exemplo.com', 'ativo');
  INSERT INTO clientes (empresa_id, nome_completo, email, status, descricao_status)
  VALUES (v_a, 'Contato Teste Inativo', 'inativo@exemplo.com', 'inativo', 'saiu antes');
  INSERT INTO taxas_clientes (cliente_id, vigencia_inicio, vigencia_fim, tipo_produto)
  VALUES (v_a, '2025-01-01', '2025-12-31', 'OUTROS'),
         (v_a, '2026-01-01', NULL, 'OUTROS');

  IF (SELECT count(*) FROM empresas WHERE id IN (v_a, v_b)) <> 2 THEN
    RAISE EXCEPTION 'pré-condição: a sincronização não criou as empresas de teste';
  END IF;
  SELECT es.id INTO v_comex
    FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
   WHERE es.empresa_id = v_a AND s.codigo = 'COMEX' AND es.data_cancelamento IS NULL;
  IF v_comex IS NULL THEN
    RAISE EXCEPTION 'pré-condição: COMEX da empresa de teste não sincronizou';
  END IF;

  -- 2. Nomes únicos ---------------------------------------------------------------
  v_estado := NULL;
  BEGIN
    UPDATE empresas SET nome_completo = ' teste fase6 alfa ' WHERE id = v_b;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '23505' THEN
    RAISE EXCEPTION 'nome completo repetido (minúsculas e espaços) deveria ser barrado (veio %)', v_estado;
  END IF;

  v_estado := NULL;
  BEGIN
    UPDATE empresas SET nome_abreviado = 't6 alfa' WHERE id = v_b;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '23505' THEN
    RAISE EXCEPTION 'nome abreviado repetido deveria ser barrado (veio %)', v_estado;
  END IF;

  -- 3. id gerado sozinho -----------------------------------------------------------
  INSERT INTO empresas (nome_completo, nome_abreviado, modelo_calculo)
  VALUES ('TESTE FASE6 SEM ID', 'T6 SEM ID', 'multiplo')
  RETURNING id INTO v_nova;
  IF v_nova IS NULL THEN
    RAISE EXCEPTION 'empresas.id deveria ter padrão gen_random_uuid()';
  END IF;

  -- Usuário com edição em Empresas
  SELECT uga.user_id INTO v_admin
    FROM user_group_assignments uga
    JOIN screen_permissions sp ON sp.group_id = uga.group_id
   WHERE sp.screen_key = 'empresas' AND sp.permission_level = 'edit'
   LIMIT 1;
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'pré-condição: nenhum usuário com edição em empresas';
  END IF;

  -- 4. alterar_status_empresa ------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_sem_permissao::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_permissao)::text, true);
  v_estado := NULL;
  BEGIN
    PERFORM alterar_status_empresa(v_a, 'inativo', 'Contrato encerrado');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  END;
  IF v_estado IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'alterar_status_empresa sem permissão deveria dar 42501 (veio %: %)', v_estado, v_msg;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);

  v_estado := NULL;
  BEGIN
    PERFORM alterar_status_empresa(v_a, 'suspenso', 'x');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'status suspenso deveria ser recusado com 22023 (veio %)', v_estado;
  END IF;

  v_estado := NULL;
  BEGIN
    PERFORM alterar_status_empresa(v_a, 'inativo', '   ');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'inativar sem justificativa deveria ser recusado com 22023 (veio %)', v_estado;
  END IF;

  PERFORM alterar_status_empresa(v_a, 'inativo', '  Contrato encerrado ');
  SELECT status, descricao_status, data_status INTO r FROM empresas WHERE id = v_a;
  IF r.status <> 'inativo' OR r.descricao_status <> 'Contrato encerrado' OR r.data_status IS NULL THEN
    RAISE EXCEPTION 'inativar não gravou status/justificativa/data: %', r;
  END IF;
  IF EXISTS (SELECT 1 FROM clientes WHERE empresa_id = v_a AND status = 'ativo') THEN
    RAISE EXCEPTION 'inativar a empresa deveria inativar os contatos ativos';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM clientes WHERE empresa_id = v_a AND email = 'ativo@exemplo.com'
                    AND descricao_status = 'Contrato encerrado') THEN
    RAISE EXCEPTION 'o contato inativado deveria levar a justificativa';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM clientes WHERE empresa_id = v_a AND email = 'inativo@exemplo.com'
                    AND descricao_status = 'saiu antes') THEN
    RAISE EXCEPTION 'o contato que já estava inativo não deveria mudar';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM taxas_clientes WHERE cliente_id = v_a AND vigencia_inicio = '2026-01-01'
                    AND vigencia_fim = v_hoje) THEN
    RAISE EXCEPTION 'a taxa vigente deveria terminar hoje';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM taxas_clientes WHERE cliente_id = v_a AND vigencia_inicio = '2025-01-01'
                    AND vigencia_fim = '2025-12-31') THEN
    RAISE EXCEPTION 'a taxa já encerrada não deveria mudar';
  END IF;

  PERFORM alterar_status_empresa(v_a, 'ativo', NULL);
  IF (SELECT status FROM empresas WHERE id = v_a) <> 'ativo' THEN
    RAISE EXCEPTION 'reativar não gravou o status';
  END IF;
  IF EXISTS (SELECT 1 FROM clientes WHERE empresa_id = v_a AND status = 'ativo') THEN
    RAISE EXCEPTION 'reativar a empresa não reativa contatos';
  END IF;

  -- 5. salvar_empresa --------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_sem_permissao::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_permissao)::text, true);
  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, jsonb_build_object('observacao', 'x'));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'salvar_empresa sem permissão deveria dar 42501 (veio %)', v_estado;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);

  -- Normaliza e não mexe no que não veio
  PERFORM salvar_empresa(v_a, jsonb_build_object(
    'nome_abreviado', ' t6 alfa nova ', 'email_gestor', ' CS.Alfa@Exemplo.COM ',
    'grupo_empresarial', ' grupo teste ', 'tipo_cobranca', 'ticket', 'taxa_gallery', true));
  SELECT * INTO r FROM empresas WHERE id = v_a;
  IF r.nome_abreviado <> 'T6 ALFA NOVA' OR r.email_gestor <> 'cs.alfa@exemplo.com'
     OR r.grupo_empresarial <> 'GRUPO TESTE' OR r.tipo_cobranca <> 'ticket' OR NOT r.taxa_gallery THEN
    RAISE EXCEPTION 'salvar_empresa não normalizou/gravou: % % % % %',
      r.nome_abreviado, r.email_gestor, r.grupo_empresarial, r.tipo_cobranca, r.taxa_gallery;
  END IF;
  IF r.observacao IS DISTINCT FROM 'obs antiga' OR r.nome_completo <> 'TESTE FASE6 ALFA' THEN
    RAISE EXCEPTION 'chave ausente não deveria mudar o valor (observação %, nome %)', r.observacao, r.nome_completo;
  END IF;

  -- Chave presente e vazia limpa campo opcional
  PERFORM salvar_empresa(v_a, jsonb_build_object('observacao', '  ', 'grupo_empresarial', ''));
  SELECT * INTO r FROM empresas WHERE id = v_a;
  IF r.observacao IS NOT NULL OR r.grupo_empresarial IS NOT NULL THEN
    RAISE EXCEPTION 'campo opcional vazio deveria ficar nulo (observação %, grupo %)', r.observacao, r.grupo_empresarial;
  END IF;

  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, jsonb_build_object('nome_completo', 'teste fase6 beta'));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  END;
  IF v_estado IS DISTINCT FROM '23505' OR v_msg NOT LIKE 'Já existe uma empresa com o nome completo%' THEN
    RAISE EXCEPTION 'nome completo repetido deveria dar 23505 com mensagem clara (veio %: %)', v_estado, v_msg;
  END IF;

  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, jsonb_build_object('nome_abreviado', 'T6 BETA'));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  END;
  IF v_estado IS DISTINCT FROM '23505' OR v_msg NOT LIKE 'Já existe uma empresa com o nome abreviado%' THEN
    RAISE EXCEPTION 'nome abreviado repetido deveria dar 23505 com mensagem clara (veio %: %)', v_estado, v_msg;
  END IF;

  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, jsonb_build_object('email_gestor', ' '));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'e-mail do CS vazio deveria ser recusado com 22023 (veio %)', v_estado;
  END IF;

  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, jsonb_build_object('nome_completo', ''));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'nome completo vazio deveria ser recusado com 22023 (veio %)', v_estado;
  END IF;

  -- D-12: a vigência do contrato não pode passar a começar depois de um banco ativo
  SELECT b.empresa_id, b.nome, b.inicio_vigencia INTO r
    FROM bancos_horas b WHERE b.ativo AND NOT b.espelha_legado
   ORDER BY b.inicio_vigencia LIMIT 1;
  IF r.empresa_id IS NULL THEN
    RAISE EXCEPTION 'pré-condição: nenhum banco ativo do modelo novo';
  END IF;
  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(r.empresa_id, jsonb_build_object(
      'vigencia_inicio', (date_trunc('month', r.inicio_vigencia) + INTERVAL '1 month')::date));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  END;
  IF v_estado IS DISTINCT FROM '23514' OR v_msg NOT LIKE 'O banco "%' THEN
    RAISE EXCEPTION 'vigência depois do início do banco deveria ser barrada (veio %: %)', v_estado, v_msg;
  END IF;

  -- Soluções
  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, '{}'::jsonb, '[{"codigo": "COMEX", "contratada": false}]'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'cancelar solução sem motivo deveria ser recusado com 22023 (veio %)', v_estado;
  END IF;

  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, '{}'::jsonb, '[{"codigo": "XPTO", "contratada": true}]'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'solução desconhecida deveria ser recusada com 22023 (veio %)', v_estado;
  END IF;

  PERFORM salvar_empresa(v_a, '{}'::jsonb,
    '[{"codigo": "COMEX", "contratada": false, "motivo_cancelamento": " Fim do contrato "}]'::jsonb);
  SELECT * INTO r FROM empresas_solucoes WHERE id = v_comex;
  IF r.data_cancelamento IS DISTINCT FROM GREATEST(v_hoje, r.data_inicio) OR r.motivo_cancelamento <> 'Fim do contrato' THEN
    RAISE EXCEPTION 'cancelar COMEX não encerrou hoje com o motivo: % %', r.data_cancelamento, r.motivo_cancelamento;
  END IF;

  -- Recontratar no mesmo dia reabre o mesmo período
  PERFORM salvar_empresa(v_a, '{}'::jsonb, '[{"codigo": "COMEX", "contratada": true}]'::jsonb);
  SELECT * INTO r FROM empresas_solucoes WHERE id = v_comex;
  IF r.data_cancelamento IS NOT NULL OR r.motivo_cancelamento IS NOT NULL THEN
    RAISE EXCEPTION 'recontratar no mesmo dia deveria reabrir o período';
  END IF;
  IF (SELECT count(*) FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
       WHERE es.empresa_id = v_a AND s.codigo = 'COMEX') <> 1 THEN
    RAISE EXCEPTION 'recontratar no mesmo dia não deveria criar outro período';
  END IF;

  -- Contratar solução nova: período aberto hoje, com AMS
  PERFORM salvar_empresa(v_a, '{}'::jsonb, '[{"codigo": "FINANCEIRAS", "contratada": true}]'::jsonb);
  SELECT es.* INTO r FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
   WHERE es.empresa_id = v_a AND s.codigo = 'FINANCEIRAS';
  IF r.id IS NULL OR r.data_inicio <> v_hoje OR NOT r.tem_ams OR r.data_cancelamento IS NOT NULL THEN
    RAISE EXCEPTION 'contratar FINANCEIRAS deveria abrir período hoje com AMS: %', r;
  END IF;

  -- AMS e projeto da solução aberta
  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(v_a, '{}'::jsonb,
      '[{"codigo": "COMEX", "contratada": true, "em_projeto": true, "justificativa_projeto": "  "}]'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'projeto sem justificativa deveria ser recusado com 22023 (veio %)', v_estado;
  END IF;

  PERFORM salvar_empresa(v_a, '{}'::jsonb,
    '[{"codigo": "COMEX", "contratada": true, "tem_ams": false, "em_projeto": true, "justificativa_projeto": " Implantação "}]'::jsonb);
  SELECT * INTO r FROM empresas_solucoes WHERE id = v_comex;
  IF r.tem_ams OR NOT r.em_projeto OR r.justificativa_projeto <> 'Implantação' THEN
    RAISE EXCEPTION 'AMS/projeto da COMEX não foram gravados: % % %', r.tem_ams, r.em_projeto, r.justificativa_projeto;
  END IF;

  -- Grupos de responsáveis: substitui o conjunto
  SELECT id INTO v_g1 FROM grupos_responsaveis ORDER BY id LIMIT 1;
  SELECT id INTO v_g2 FROM grupos_responsaveis ORDER BY id OFFSET 1 LIMIT 1;
  IF v_g2 IS NULL THEN
    RAISE EXCEPTION 'pré-condição: são precisos dois grupos de responsáveis';
  END IF;
  INSERT INTO empresa_grupos (empresa_id, grupo_id) VALUES (v_a, v_g1);
  PERFORM salvar_empresa(v_a, '{}'::jsonb, NULL, ARRAY[v_g2]);
  IF (SELECT array_agg(grupo_id) FROM empresa_grupos WHERE empresa_id = v_a) IS DISTINCT FROM ARRAY[v_g2] THEN
    RAISE EXCEPTION 'os grupos deveriam ser trocados por [%]', v_g2;
  END IF;
  PERFORM salvar_empresa(v_a, '{}'::jsonb, NULL, NULL);
  IF NOT EXISTS (SELECT 1 FROM empresa_grupos WHERE empresa_id = v_a AND grupo_id = v_g2) THEN
    RAISE EXCEPTION 'grupos nulos não deveriam mexer nos grupos';
  END IF;

  -- Nova empresa
  v_estado := NULL;
  BEGIN
    PERFORM salvar_empresa(NULL, jsonb_build_object('nome_completo', 'TESTE FASE6 SEM CS', 'nome_abreviado', 'T6 SEM CS'));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
  END;
  IF v_estado IS DISTINCT FROM '22023' THEN
    RAISE EXCEPTION 'nova empresa sem e-mail do CS deveria ser recusada com 22023 (veio %)', v_estado;
  END IF;

  v_nova := salvar_empresa(NULL,
    jsonb_build_object('nome_completo', 'teste fase6 nova', 'nome_abreviado', 't6 nova',
                       'email_gestor', 'CS.Nova@exemplo.com', 'vigencia_inicio', '2026-02-01'),
    '[{"codigo": "COMEX", "contratada": true}]'::jsonb);
  SELECT * INTO r FROM empresas WHERE id = v_nova;
  IF r.id IS NULL OR r.nome_completo <> 'TESTE FASE6 NOVA' OR r.status <> 'ativo' OR r.data_status IS NULL
     OR r.modelo_calculo <> 'multiplo' OR r.tipo_cobranca <> 'banco_horas' OR r.taxa_gallery THEN
    RAISE EXCEPTION 'nova empresa gravada errado: %', r;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM empresas_informacoes_contrato WHERE empresa_id = v_nova) THEN
    RAISE EXCEPTION 'nova empresa deveria ter a linha de informações do contrato';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM empresas_organizacoes_aranda WHERE empresa_id = v_nova
                    AND nome_organizacao = 'TESTE FASE6 NOVA' AND ativo) THEN
    RAISE EXCEPTION 'nova empresa deveria ter a organização do Aranda com o nome completo';
  END IF;
  SELECT es.* INTO r FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
   WHERE es.empresa_id = v_nova AND s.codigo = 'COMEX';
  IF r.id IS NULL OR r.data_inicio <> '2026-02-01' OR NOT r.tem_ams THEN
    RAISE EXCEPTION 'COMEX da nova empresa deveria começar na vigência, com AMS: %', r;
  END IF;

  -- 6. Políticas de empresa_anexos ---------------------------------------------------
  SELECT count(*) INTO v_n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'empresa_anexos';
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'empresa_anexos deveria ter 4 políticas (tem %)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'empresa_anexos'
     AND COALESCE(qual, with_check) LIKE '%''empresas''::%';
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'as 4 políticas de empresa_anexos deveriam aceitar a tela Empresas (aceitam %)', v_n;
  END IF;

  -- Funções seguras
  SELECT count(*) INTO v_n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
   WHERE p.proname IN ('alterar_status_empresa', 'salvar_empresa')
     AND p.prosecdef AND array_to_string(p.proconfig, ',') LIKE '%search_path=public%';
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'alterar_status_empresa e salvar_empresa devem ser SECURITY DEFINER com search_path = public';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END $$;
