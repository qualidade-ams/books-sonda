-- =====================================================================
-- Teste da migration 20261214000001_sinc_empresas_falha_vigencia.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem diz qual verificação falhou.
--
-- 1. O cadastro atual não aceita banco de horas antes da vigência do contrato (D-12)
-- 2. Cadastro antigo já incoerente continua editável; a falha da cópia gera aviso
--    por empresa, com o nome dela e a causa real
-- 3. Corrigir e salvar resolve a falha e apaga o aviso, sem script
-- =====================================================================
DO $teste$
DECLARE
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_c uuid := gen_random_uuid();
  v_msg text;
  v_n record;
BEGIN
  -- Empresa coerente: contrato desde 07/03/2026, banco desde 09/2026
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tipo_contrato, periodo_apuracao, inicio_vigencia, vigencia_inicial)
  VALUES (v_a, 'EMPRESA VIG A LTDA', 'VIG A', 'ativo', 'horas', 3, '2026-09-01', '2026-03-07');
  IF NOT EXISTS (SELECT 1 FROM bancos_horas WHERE empresa_id = v_a AND espelha_legado AND inicio_vigencia = '2026-09-01') THEN
    RAISE EXCEPTION 'Banco espelho da empresa coerente não foi criado';
  END IF;

  -- 1a. Incluir empresa com o banco antes da vigência: barrado, com as duas datas na mensagem
  v_msg := NULL;
  BEGIN
    INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tipo_contrato, periodo_apuracao, inicio_vigencia, vigencia_inicial)
    VALUES (v_b, 'EMPRESA VIG B LTDA', 'VIG B', 'ativo', 'horas', 3, '2026-09-01', '2027-03-07');
  EXCEPTION WHEN check_violation THEN
    v_msg := SQLERRM;
  END;
  IF v_msg IS NULL THEN RAISE EXCEPTION '1a: gravou empresa com banco antes da vigência'; END IF;
  IF v_msg <> 'O banco de horas começa em 09/2026, antes do início da vigência do contrato (07/03/2027). Ajuste uma das duas datas.' THEN
    RAISE EXCEPTION '1a: mensagem inesperada: %', v_msg;
  END IF;

  -- 1b. Mesmo mês é permitido (a vigência pode começar no meio do mês)
  UPDATE empresas_clientes SET vigencia_inicial = '2026-09-20' WHERE id = v_a;
  UPDATE empresas_clientes SET vigencia_inicial = '2026-03-07' WHERE id = v_a;

  -- 1c. Mudar a vigência para depois do início do banco: barrado
  v_msg := NULL;
  BEGIN
    UPDATE empresas_clientes SET vigencia_inicial = '2027-03-07' WHERE id = v_a;
  EXCEPTION WHEN check_violation THEN
    v_msg := SQLERRM;
  END;
  IF v_msg IS NULL OR v_msg NOT LIKE '%09/2026%07/03/2027%' THEN
    RAISE EXCEPTION '1c: mudança de vigência para depois do banco não foi barrada (%)', v_msg;
  END IF;

  -- 2. Cadastro antigo já incoerente (gravado antes desta regra): simula com o gatilho
  -- da regra desligado só neste INSERT (o Supabase não permite session_replication_role;
  -- o ALTER TABLE também é desfeito no fim do teste)
  ALTER TABLE empresas_clientes DISABLE TRIGGER trg_empresas_clientes_validar_vigencia_banco;
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tipo_contrato, periodo_apuracao, inicio_vigencia, vigencia_inicial)
  VALUES (v_c, 'EMPRESA VIG C LTDA', 'VIG C', 'ativo', 'horas', 3, '2026-09-01', '2027-03-07');
  ALTER TABLE empresas_clientes ENABLE TRIGGER trg_empresas_clientes_validar_vigencia_banco;
  DELETE FROM sincronizacao_legado_falhas WHERE registro_id = v_c::text;
  UPDATE notificacoes SET resolvida_em = now() WHERE chave = 'sincronizacao_legado:' || v_c AND resolvida_em IS NULL;

  -- 2a. Editar outro campo não é barrado; a cópia do banco falha e vira aviso da empresa
  UPDATE empresas_clientes SET nome_abreviado = 'VIG C2' WHERE id = v_c;
  IF NOT EXISTS (SELECT 1 FROM empresas_clientes WHERE id = v_c AND nome_abreviado = 'VIG C2') THEN
    RAISE EXCEPTION '2a: edição de empresa já incoerente foi barrada';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sincronizacao_legado_falhas
                  WHERE registro_id = v_c::text AND resolvida_em IS NULL AND tabela_origem = 'empresas_clientes (banco)'
                    AND erro LIKE '%09/2026%07/03/2027%') THEN
    RAISE EXCEPTION '2a: falha do banco não registrada com a mensagem clara';
  END IF;

  SELECT * INTO v_n FROM notificacoes WHERE chave = 'sincronizacao_legado:' || v_c AND resolvida_em IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION '2a: aviso da empresa não foi criado'; END IF;
  IF v_n.empresa_id IS DISTINCT FROM v_c OR v_n.screen_key <> 'empresas' THEN
    RAISE EXCEPTION '2a: aviso sem a empresa ou fora da tela Empresas';
  END IF;
  IF v_n.titulo NOT LIKE 'VIG C2%' THEN RAISE EXCEPTION '2a: título sem o nome da empresa: %', v_n.titulo; END IF;
  IF v_n.mensagem NOT LIKE '%banco de horas%09/2026%07/03/2027%' OR v_n.mensagem NOT LIKE '%some sozinho%' THEN
    RAISE EXCEPTION '2a: mensagem sem a causa ou sem a orientação: %', v_n.mensagem;
  END IF;

  -- 2b. Falha de outra empresa tem aviso próprio e não some quando esta é corrigida
  PERFORM registrar_falha_sincronizacao('empresas_clientes (banco)', v_a::text, 'UPDATE', '23514', 'Falha simulada.');
  IF NOT EXISTS (SELECT 1 FROM notificacoes WHERE chave = 'sincronizacao_legado:' || v_a AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION '2b: falha de outra empresa não gerou aviso próprio';
  END IF;

  -- 3a. Corrigir a vigência e salvar: falha resolvida, aviso apagado, banco copiado
  UPDATE empresas_clientes SET vigencia_inicial = '2026-03-07' WHERE id = v_c;
  IF EXISTS (SELECT 1 FROM sincronizacao_legado_falhas WHERE registro_id = v_c::text AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION '3a: falha continuou aberta depois da correção';
  END IF;
  IF EXISTS (SELECT 1 FROM notificacoes WHERE chave = 'sincronizacao_legado:' || v_c AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION '3a: aviso continuou aberto depois da correção';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM bancos_horas WHERE empresa_id = v_c AND espelha_legado AND inicio_vigencia = '2026-09-01') THEN
    RAISE EXCEPTION '3a: banco não foi copiado depois da correção';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM notificacoes WHERE chave = 'sincronizacao_legado:' || v_a AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION '3a: corrigir uma empresa apagou o aviso de outra';
  END IF;

  -- 3b. Qualquer gravação que sincroniza sem erro também resolve
  UPDATE empresas_clientes SET nome_abreviado = 'VIG A2' WHERE id = v_a;
  IF EXISTS (SELECT 1 FROM notificacoes WHERE chave = 'sincronizacao_legado:' || v_a AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION '3b: sincronização bem-sucedida não resolveu o aviso';
  END IF;

  -- 3c. Resolver à mão continua funcionando
  PERFORM registrar_falha_sincronizacao('empresas_clientes (banco)', v_a::text, 'UPDATE', '23514', 'Falha simulada.');
  UPDATE sincronizacao_legado_falhas SET resolvida_em = now() WHERE registro_id = v_a::text AND resolvida_em IS NULL;
  IF EXISTS (SELECT 1 FROM notificacoes WHERE chave = 'sincronizacao_legado:' || v_a AND resolvida_em IS NULL) THEN
    RAISE EXCEPTION '3c: resolver à mão não apagou o aviso';
  END IF;

  -- 4. Banco próprio do modelo novo (sem espelho) também barra a vigência começando depois dele
  UPDATE bancos_horas SET espelha_legado = false WHERE empresa_id = v_a;
  v_msg := NULL;
  BEGIN
    UPDATE empresas_clientes SET vigencia_inicial = '2026-11-10', inicio_vigencia = '2026-11-01' WHERE id = v_a;
  EXCEPTION WHEN check_violation THEN
    v_msg := SQLERRM;
  END;
  IF v_msg IS NULL OR v_msg NOT LIKE '%Banco de Horas%09/2026%10/11/2026%' THEN
    RAISE EXCEPTION '4: vigência depois de banco do modelo novo não foi barrada (%)', v_msg;
  END IF;

  -- 5. No cadastro novo, a mensagem também traz as datas legíveis
  v_msg := NULL;
  BEGIN
    UPDATE bancos_horas SET inicio_vigencia = '2026-01-01' WHERE empresa_id = v_a;
  EXCEPTION WHEN check_violation THEN
    v_msg := SQLERRM;
  END;
  IF v_msg IS NULL OR v_msg NOT LIKE '%01/2026%07/03/2026%' THEN
    RAISE EXCEPTION '5: mensagem do cadastro novo sem as datas legíveis (%)', v_msg;
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
