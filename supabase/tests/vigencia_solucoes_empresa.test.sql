-- =====================================================================
-- Teste da migration 20261215000001_vigencia_solucoes_empresa.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem diz qual verificação falhou.
--
-- 1. Estrutura: período em empresas_solucoes, um só aberto por solução, RLS ligada
-- 2. Empresa nova: o primeiro período começa na vigência do contrato
-- 3. Desmarcar na tela atual encerra o período (não apaga); GALLERY sozinho não encerra FISCAIS
-- 4. Desmarcar e marcar no mesmo dia reabre o mesmo período, com o AMS/projeto ajustados
-- 5. Recontratar depois abre um período novo; o antigo fica como estava
-- 6. Períodos não se sobrepõem; cancelamento não é futuro nem antes do início
-- 7. Tem AMS / Em projeto da empresa só mexem nos períodos abertos
-- =====================================================================
DO $teste$
DECLARE
  v_empresa uuid := gen_random_uuid();
  v_comex uuid := (SELECT id FROM solucoes WHERE codigo = 'COMEX');
  v_fiscais uuid := (SELECT id FROM solucoes WHERE codigo = 'FISCAIS');
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_primeiro uuid;
  v_segundo uuid;
  v_n int;
  v_msg text;
  v_linha record;
BEGIN
  -- -------------------------------------------------------------------
  -- 1. Estrutura
  -- -------------------------------------------------------------------
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_name = 'empresas_solucoes'
         AND column_name IN ('data_inicio', 'data_cancelamento', 'motivo_cancelamento')) <> 3 THEN
    RAISE EXCEPTION '1: faltam as colunas do período em empresas_solucoes';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_name = 'empresas_solucoes' AND column_name = 'data_inicio' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION '1: data_inicio deveria ser obrigatória';
  END IF;
  IF EXISTS (SELECT 1 FROM empresas_solucoes WHERE data_inicio IS NULL) THEN
    RAISE EXCEPTION '1: linha existente ficou sem data de início';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'empresas_solucoes_uq') THEN
    RAISE EXCEPTION '1: a regra única antiga (uma linha por solução) ainda existe';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.empresas_solucoes'::regclass) THEN
    RAISE EXCEPTION '1: RLS desligada em empresas_solucoes';
  END IF;

  -- -------------------------------------------------------------------
  -- 2. Empresa nova na tela atual com COMEX, FISCAL e GALLERY
  -- -------------------------------------------------------------------
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tem_ams, tipo_book, email_gestor, vigencia_inicial, anexo)
  VALUES (v_empresa, 'EMPRESA TESTE VIGÊNCIA LTDA', 'TESTE VIG', 'ativo', true, 'qualidade', 'gestor@sonda.com', '2025-01-01', false);
  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_empresa, 'COMEX');
  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_empresa, 'FISCAL');
  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_empresa, 'GALLERY');

  SELECT count(*) INTO v_n FROM empresas_solucoes
   WHERE empresa_id = v_empresa AND data_cancelamento IS NULL AND data_inicio = '2025-01-01';
  IF v_n <> 2 THEN
    RAISE EXCEPTION '2: esperava COMEX e FISCAIS abertas desde a vigência (01/01/2025), achou %', v_n;
  END IF;

  -- -------------------------------------------------------------------
  -- 3. Desmarcar encerra o período
  -- -------------------------------------------------------------------
  DELETE FROM empresa_produtos WHERE empresa_id = v_empresa AND produto = 'GALLERY';
  IF NOT EXISTS (SELECT 1 FROM empresas_solucoes
                  WHERE empresa_id = v_empresa AND solucao_id = v_fiscais AND data_cancelamento IS NULL) THEN
    RAISE EXCEPTION '3: tirar GALLERY encerrou FISCAIS, com FISCAL ainda contratado';
  END IF;

  DELETE FROM empresa_produtos WHERE empresa_id = v_empresa AND produto = 'COMEX';
  SELECT * INTO v_linha FROM empresas_solucoes WHERE empresa_id = v_empresa AND solucao_id = v_comex;
  IF NOT FOUND THEN
    RAISE EXCEPTION '3: desmarcar COMEX apagou a linha em vez de encerrar o período';
  END IF;
  IF v_linha.data_cancelamento IS DISTINCT FROM v_hoje THEN
    RAISE EXCEPTION '3: COMEX deveria estar cancelada hoje (%), está %', v_hoje, v_linha.data_cancelamento;
  END IF;
  v_primeiro := v_linha.id;

  -- -------------------------------------------------------------------
  -- 4. Marcar de novo no mesmo dia: o mesmo período volta, com o ajuste da tela nova
  --    (é o que acontece quando a tela atual regrava os produtos)
  -- -------------------------------------------------------------------
  UPDATE empresas_solucoes SET tem_ams = false, em_projeto = true, justificativa_projeto = 'Implantação',
         motivo_cancelamento = 'teste'
   WHERE id = v_primeiro;
  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_empresa, 'COMEX');
  SELECT count(*) INTO v_n FROM empresas_solucoes WHERE empresa_id = v_empresa AND solucao_id = v_comex;
  IF v_n <> 1 THEN
    RAISE EXCEPTION '4: desmarcar e marcar no mesmo dia criou % períodos de COMEX (esperado 1)', v_n;
  END IF;
  SELECT * INTO v_linha FROM empresas_solucoes WHERE id = v_primeiro;
  IF v_linha.data_cancelamento IS NOT NULL OR v_linha.motivo_cancelamento IS NOT NULL THEN
    RAISE EXCEPTION '4: o período reaberto continua com cancelamento (% / %)', v_linha.data_cancelamento, v_linha.motivo_cancelamento;
  END IF;
  IF v_linha.tem_ams OR NOT v_linha.em_projeto OR v_linha.data_inicio <> '2025-01-01' THEN
    RAISE EXCEPTION '4: reabrir perdeu o ajuste do período (ams %, projeto %, início %)',
      v_linha.tem_ams, v_linha.em_projeto, v_linha.data_inicio;
  END IF;

  -- -------------------------------------------------------------------
  -- 5. Recontratar depois de um cancelamento antigo: período novo
  -- -------------------------------------------------------------------
  DELETE FROM empresa_produtos WHERE empresa_id = v_empresa AND produto = 'COMEX';
  -- Cancelamento corrigido na tela nova para uma data passada, com motivo
  UPDATE empresas_solucoes SET data_cancelamento = '2026-06-30', motivo_cancelamento = 'Contrato encerrado'
   WHERE id = v_primeiro;
  INSERT INTO empresa_produtos (empresa_id, produto) VALUES (v_empresa, 'COMEX');

  SELECT count(*) INTO v_n FROM empresas_solucoes WHERE empresa_id = v_empresa AND solucao_id = v_comex;
  IF v_n <> 2 THEN
    RAISE EXCEPTION '5: recontratar deveria abrir um segundo período de COMEX (achou %)', v_n;
  END IF;
  SELECT * INTO v_linha FROM empresas_solucoes WHERE id = v_primeiro;
  IF v_linha.data_cancelamento <> '2026-06-30' OR v_linha.motivo_cancelamento <> 'Contrato encerrado' THEN
    RAISE EXCEPTION '5: o período antigo mudou ao recontratar';
  END IF;
  SELECT * INTO v_linha FROM empresas_solucoes
   WHERE empresa_id = v_empresa AND solucao_id = v_comex AND data_cancelamento IS NULL;
  IF v_linha.data_inicio <> v_hoje OR v_linha.em_projeto THEN
    RAISE EXCEPTION '5: período novo deveria começar hoje, fora de projeto (início %, projeto %)',
      v_linha.data_inicio, v_linha.em_projeto;
  END IF;
  v_segundo := v_linha.id;

  -- -------------------------------------------------------------------
  -- 6. Regras do período
  -- -------------------------------------------------------------------
  -- 6a. Dois períodos abertos da mesma solução (o gatilho de sobreposição barra
  -- antes do índice único, que fica de reserva)
  v_msg := NULL;
  BEGIN
    INSERT INTO empresas_solucoes (empresa_id, solucao_id, tem_ams, data_inicio)
    VALUES (v_empresa, v_comex, true, v_hoje);
  EXCEPTION WHEN unique_violation OR check_violation THEN v_msg := SQLERRM;
  END;
  IF v_msg IS NULL THEN RAISE EXCEPTION '6a: aceitou dois períodos abertos de COMEX'; END IF;

  -- 6b. Cancelamento no futuro
  v_msg := NULL;
  BEGIN
    UPDATE empresas_solucoes SET data_cancelamento = v_hoje + 1 WHERE id = v_primeiro;
  EXCEPTION WHEN check_violation THEN v_msg := SQLERRM;
  END;
  IF v_msg IS NULL THEN RAISE EXCEPTION '6b: aceitou cancelamento no futuro'; END IF;

  -- 6c. Período novo começando antes do fim do antigo
  v_msg := NULL;
  BEGIN
    UPDATE empresas_solucoes SET data_inicio = '2026-06-01' WHERE id = v_segundo;
  EXCEPTION WHEN check_violation THEN v_msg := SQLERRM;
  END;
  IF v_msg IS NULL OR v_msg NOT LIKE '%COMEX%' THEN
    RAISE EXCEPTION '6c: aceitou períodos sobrepostos de COMEX (%)', v_msg;
  END IF;

  -- 6d. Cancelamento antes do início
  v_msg := NULL;
  BEGIN
    UPDATE empresas_solucoes SET data_cancelamento = '2024-12-31' WHERE id = v_primeiro;
  EXCEPTION WHEN check_violation THEN v_msg := SQLERRM;
  END;
  IF v_msg IS NULL THEN RAISE EXCEPTION '6d: aceitou cancelamento antes do início'; END IF;

  -- 6e. Motivo sem cancelamento
  v_msg := NULL;
  BEGIN
    UPDATE empresas_solucoes SET motivo_cancelamento = 'x' WHERE id = v_segundo;
  EXCEPTION WHEN check_violation THEN v_msg := SQLERRM;
  END;
  IF v_msg IS NULL THEN RAISE EXCEPTION '6e: aceitou motivo de cancelamento num período aberto'; END IF;

  -- -------------------------------------------------------------------
  -- 7. Tem AMS / Em projeto da empresa só valem para os períodos abertos
  -- -------------------------------------------------------------------
  UPDATE empresas_solucoes SET tem_ams = true WHERE id = v_primeiro;
  UPDATE empresas_clientes SET tem_ams = false WHERE id = v_empresa;
  IF NOT (SELECT tem_ams FROM empresas_solucoes WHERE id = v_primeiro) THEN
    RAISE EXCEPTION '7: Tem AMS da empresa mexeu no período encerrado';
  END IF;
  IF EXISTS (SELECT 1 FROM empresas_solucoes WHERE empresa_id = v_empresa AND data_cancelamento IS NULL AND tem_ams) THEN
    RAISE EXCEPTION '7: Tem AMS = Não não tirou o AMS dos períodos abertos';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
