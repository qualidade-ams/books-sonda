-- =====================================================================
-- Teste da migration 20261215000002_vigencias_antes_do_inicio_do_banco
--
-- Mudar o primeiro mês da primeira vigência muda o início do banco, e a
-- primeira vigência do outro tipo acompanha. A vigência nova pode começar
-- antes da mais antiga: vai até o mês anterior a ela. O limite é o início do
-- contrato da empresa (D-12). Mudar o início do banco pelo formulário também
-- leva junto a primeira vigência de cada tipo; a sincronização fica de fora.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_empresa uuid := gen_random_uuid();
  v_banco uuid;
  v_a uuid;   -- baseline 40:00, Jan a Jun/2025
  v_b uuid;   -- baseline 24:00, Jul/2025 em diante
  v_r uuid;   -- repasse 100%, Jan/2025 em diante
  v_nova uuid;
  v_linha record;
  v_falhou boolean;
  v_msg text;
  inicio_banco date;
  inicio_baseline date;
  inicio_repasse date;
BEGIN
  -- -------------------------------------------------------------------
  -- 1. Estrutura
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_bancos_horas_alinhar_primeira_vigencia'
                    AND tgrelid = 'public.bancos_horas'::regclass) THEN
    RAISE EXCEPTION 'Gatilho trg_bancos_horas_alinhar_primeira_vigencia ausente';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'alinhar_primeira_vigencia_ao_banco'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'alinhar_primeira_vigencia_ao_banco sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.bancos_horas_nova_vigencia(uuid, text, date, jsonb, text)', 'execute')
     OR has_function_privilege('anon', 'public.bancos_horas_editar_vigencia(uuid, text, date, date, jsonb, text)', 'execute') THEN
    RAISE EXCEPTION 'Funções de vigência executáveis por anon';
  END IF;

  -- -------------------------------------------------------------------
  -- Cenário: contrato desde Jan/2024; banco desde Jan/2025
  -- -------------------------------------------------------------------
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tem_ams, tipo_book, email_gestor, vigencia_inicial, anexo)
  VALUES (v_empresa, 'EMPRESA TESTE VIGENCIAS ANTERIORES LTDA', 'TESTE VIG ANTERIORES', 'ativo', true, 'qualidade', 'gestor@sonda.com', '2024-01-01', false);
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem)
  VALUES (v_empresa, 'TESTE VIG ANTERIORES', false, 1, 'horas', 3, '2025-01-01', 'OUTROS', 'manual')
  RETURNING id INTO v_banco;
  INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, credito, data_inicio, data_fim, motivo)
  VALUES (v_banco, 2400, 'mensal', '2025-01-01', '2025-06-30', 'Cadastro do banco') RETURNING id INTO v_a;
  INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, credito, data_inicio, data_fim, motivo)
  VALUES (v_banco, 1440, 'mensal', '2025-07-01', NULL, 'Redução') RETURNING id INTO v_b;
  INSERT INTO bancos_horas_repasse (banco_id, percentual_mensal, data_inicio, data_fim, motivo)
  VALUES (v_banco, 100, '2025-01-01', NULL, 'Cadastro do banco') RETURNING id INTO v_r;

  -- -------------------------------------------------------------------
  -- 2. Editar a primeira para antes: o banco e o repasse acompanham
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_editar_vigencia(v_a, 'baseline', '2024-07-01', '2025-06-01',
    '{"baseline_minutos": 2400, "credito": "mensal"}'::jsonb, 'Contrato começou em julho de 2024');
  SELECT inicio_vigencia INTO inicio_banco FROM bancos_horas WHERE id = v_banco;
  SELECT data_inicio INTO inicio_baseline FROM bancos_horas_baseline WHERE id = v_a;
  SELECT data_inicio INTO inicio_repasse FROM bancos_horas_repasse WHERE id = v_r;
  IF inicio_banco <> '2024-07-01' OR inicio_baseline <> '2024-07-01' OR inicio_repasse <> '2024-07-01' THEN
    RAISE EXCEPTION 'Editar a primeira para 07/2024 deveria levar banco e repasse junto (banco %, baseline %, repasse %)',
      inicio_banco, inicio_baseline, inicio_repasse;
  END IF;
  IF (SELECT data_fim FROM bancos_horas_baseline WHERE id = v_a) <> '2025-06-30'
     OR (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_b) <> '2025-07-01' THEN
    RAISE EXCEPTION 'Mudar só o primeiro mês da primeira não deveria mexer na seguinte';
  END IF;

  -- -------------------------------------------------------------------
  -- 3. Vigência nova antes da mais antiga: vai até o mês anterior a ela
  -- -------------------------------------------------------------------
  v_nova := bancos_horas_nova_vigencia(v_banco, 'baseline', '2024-01-01',
    '{"baseline_minutos": 2000, "credito": "mensal"}'::jsonb, 'Contrato anterior');
  SELECT * INTO v_linha FROM bancos_horas_baseline WHERE id = v_nova;
  IF v_linha.data_inicio <> '2024-01-01' OR v_linha.data_fim <> '2024-06-30'
     OR v_linha.baseline_minutos <> 2000 OR v_linha.motivo <> 'Contrato anterior' THEN
    RAISE EXCEPTION 'Vigência anterior gravada errada: %', row_to_json(v_linha);
  END IF;
  SELECT inicio_vigencia INTO inicio_banco FROM bancos_horas WHERE id = v_banco;
  SELECT data_inicio INTO inicio_repasse FROM bancos_horas_repasse WHERE id = v_r;
  IF inicio_banco <> '2024-01-01' OR inicio_repasse <> '2024-01-01' THEN
    RAISE EXCEPTION 'A vigência anterior deveria levar banco e repasse para 01/2024 (banco %, repasse %)',
      inicio_banco, inicio_repasse;
  END IF;
  IF (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_a) <> '2024-07-01' THEN
    RAISE EXCEPTION 'A vigência anterior não deveria mexer na que já existia';
  END IF;

  -- -------------------------------------------------------------------
  -- 4. Recusas: antes do contrato (D-12); nada muda
  -- -------------------------------------------------------------------
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_nova_vigencia(v_banco, 'repasse', '2023-06-01',
      '{"percentual_mensal": 50}'::jsonb, 'Antes do contrato');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%contrato%' THEN
    RAISE EXCEPTION 'Vigência nova antes do contrato deveria ser recusada (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_editar_vigencia(v_nova, 'baseline', '2023-12-01', '2024-06-01',
      '{"baseline_minutos": 2000}'::jsonb, 'Antes do contrato');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%contrato%' THEN
    RAISE EXCEPTION 'Editar a primeira para antes do contrato deveria ser recusado (veio: %)', v_msg;
  END IF;
  IF (SELECT inicio_vigencia FROM bancos_horas WHERE id = v_banco) <> '2024-01-01'
     OR (SELECT count(*) FROM bancos_horas_repasse WHERE banco_id = v_banco) <> 1
     OR (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_nova) <> '2024-01-01' THEN
    RAISE EXCEPTION 'Uma recusa deixou alteração para trás';
  END IF;
  -- Motivo continua obrigatório
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_nova_vigencia(v_banco, 'baseline', '2023-12-01',
      '{"baseline_minutos": 2000}'::jsonb, '  ');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%motivo%' THEN
    RAISE EXCEPTION 'Vigência anterior sem motivo deveria ser recusada (veio: %)', v_msg;
  END IF;

  -- -------------------------------------------------------------------
  -- 5. Editar a primeira para depois: o banco e o repasse acompanham
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_editar_vigencia(v_nova, 'baseline', '2024-03-01', '2024-06-01',
    '{"baseline_minutos": 2000, "credito": "mensal"}'::jsonb, 'Começou em março');
  IF (SELECT inicio_vigencia FROM bancos_horas WHERE id = v_banco) <> '2024-03-01'
     OR (SELECT data_inicio FROM bancos_horas_repasse WHERE id = v_r) <> '2024-03-01' THEN
    RAISE EXCEPTION 'Editar a primeira para 03/2024 deveria levar banco e repasse junto';
  END IF;

  -- -------------------------------------------------------------------
  -- 6. Formulário do banco: o início leva a primeira de cada tipo junto
  -- -------------------------------------------------------------------
  UPDATE bancos_horas SET inicio_vigencia = '2024-02-01' WHERE id = v_banco;
  IF (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_nova) <> '2024-02-01'
     OR (SELECT data_inicio FROM bancos_horas_repasse WHERE id = v_r) <> '2024-02-01' THEN
    RAISE EXCEPTION 'Mudar o início do banco deveria levar a primeira vigência de cada tipo';
  END IF;
  -- Depois do fim da primeira vigência: recusa, sem deixar vigência vazia
  v_falhou := false;
  BEGIN
    UPDATE bancos_horas SET inicio_vigencia = '2024-09-01' WHERE id = v_banco;
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%primeira vigência de baseline termina%' THEN
    RAISE EXCEPTION 'Início do banco depois do fim da primeira vigência deveria ser recusado (veio: %)', v_msg;
  END IF;
  -- A sincronização do espelho não mexe nas vigências
  PERFORM set_config('app.origem', 'sincronizacao', true);
  UPDATE bancos_horas SET inicio_vigencia = '2024-04-01' WHERE id = v_banco;
  PERFORM set_config('app.origem', '', true);
  IF (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_nova) <> '2024-02-01'
     OR (SELECT data_inicio FROM bancos_horas_repasse WHERE id = v_r) <> '2024-02-01' THEN
    RAISE EXCEPTION 'A sincronização não deveria mexer nas vigências';
  END IF;

  -- -------------------------------------------------------------------
  -- 7. Vigência nova depois da aberta continua como antes
  -- -------------------------------------------------------------------
  v_nova := bancos_horas_nova_vigencia(v_banco, 'baseline', '2026-01-01',
    '{"baseline_minutos": 1200, "credito": "mensal"}'::jsonb, 'Nova redução');
  IF (SELECT data_fim FROM bancos_horas_baseline WHERE id = v_b) <> '2025-12-31'
     OR (SELECT data_fim FROM bancos_horas_baseline WHERE id = v_nova) IS NOT NULL THEN
    RAISE EXCEPTION 'Vigência nova depois da aberta deveria fechar a aberta em 12/2025';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
