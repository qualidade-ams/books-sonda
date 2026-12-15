-- =====================================================================
-- Teste da migration 20261215000003_bancos_horas_excluir_vigencia
--
-- Excluir uma vigência de baseline ou de repasse, com motivo: os meses dela
-- passam para a anterior; se ela for a primeira, para a seguinte. A última
-- que sobrou não sai.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_sem_acesso uuid := gen_random_uuid();
  v_empresa uuid := gen_random_uuid();
  v_banco uuid;
  v_a uuid;  -- baseline 40:00, Jan a Jun/2025
  v_b uuid;  -- baseline 30:00, Jul a Dez/2025
  v_c uuid;  -- baseline 24:00, Jan/2026 em diante
  v_r uuid;  -- repasse 100%, Jan/2025 em diante (única)
  v_d uuid;
  v_falhou boolean;
  v_msg text;
BEGIN
  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'bancos_horas_excluir_vigencia'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'bancos_horas_excluir_vigencia ausente, sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.bancos_horas_excluir_vigencia(uuid, text, text)', 'execute') THEN
    RAISE EXCEPTION 'bancos_horas_excluir_vigencia executável por anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.bancos_horas_excluir_vigencia(uuid, text, text)', 'execute') THEN
    RAISE EXCEPTION 'bancos_horas_excluir_vigencia não executável por authenticated';
  END IF;

  -- -------------------------------------------------------------------
  -- Cenário: banco desde Jan/2025, três vigências de baseline e uma de repasse
  -- -------------------------------------------------------------------
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tem_ams, tipo_book, email_gestor, vigencia_inicial, anexo)
  VALUES (v_empresa, 'EMPRESA TESTE EXCLUIR VIGENCIA LTDA', 'TESTE EXCLUIR VIG', 'ativo', true, 'qualidade', 'gestor@sonda.com', '2025-01-01', false);
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem)
  VALUES (v_empresa, 'TESTE EXCLUIR VIG', false, 1, 'horas', 3, '2025-01-01', 'OUTROS', 'manual')
  RETURNING id INTO v_banco;
  INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, credito, data_inicio, data_fim, motivo)
  VALUES (v_banco, 2400, 'mensal', '2025-01-01', '2025-06-30', 'Cadastro do banco') RETURNING id INTO v_a;
  INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, credito, data_inicio, data_fim, motivo)
  VALUES (v_banco, 1800, 'mensal', '2025-07-01', '2025-12-31', 'Redução') RETURNING id INTO v_b;
  INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, credito, data_inicio, data_fim, motivo)
  VALUES (v_banco, 1440, 'mensal', '2026-01-01', NULL, 'Nova redução') RETURNING id INTO v_c;
  INSERT INTO bancos_horas_repasse (banco_id, percentual_mensal, data_inicio, data_fim, motivo)
  VALUES (v_banco, 100, '2025-01-01', NULL, 'Cadastro do banco') RETURNING id INTO v_r;

  -- -------------------------------------------------------------------
  -- 2. A do meio sai: a anterior fica com os meses dela
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_excluir_vigencia(v_b, 'baseline', 'Lançada em duplicidade');
  IF EXISTS (SELECT 1 FROM bancos_horas_baseline WHERE id = v_b) THEN
    RAISE EXCEPTION 'A vigência do meio deveria ter sido excluída';
  END IF;
  IF (SELECT data_fim FROM bancos_horas_baseline WHERE id = v_a) <> '2025-12-31'
     OR (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_c) <> '2026-01-01' THEN
    RAISE EXCEPTION 'A anterior deveria ir até 12/2025 e a seguinte continuar em 01/2026';
  END IF;

  -- -------------------------------------------------------------------
  -- 3. A última (em aberto) sai: a anterior volta a ficar em aberto
  -- -------------------------------------------------------------------
  v_d := bancos_horas_nova_vigencia(v_banco, 'baseline', '2026-06-01',
    '{"baseline_minutos": 1200, "credito": "mensal"}'::jsonb, 'Lançada errado');
  PERFORM bancos_horas_excluir_vigencia(v_d, 'baseline', 'Lançada errado');
  IF (SELECT data_fim FROM bancos_horas_baseline WHERE id = v_c) IS NOT NULL THEN
    RAISE EXCEPTION 'Excluir a última deveria deixar a anterior em aberto';
  END IF;

  -- -------------------------------------------------------------------
  -- 4. A primeira sai: a seguinte passa a começar no início dela
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_excluir_vigencia(v_a, 'baseline', 'Valor de 2025 era o mesmo');
  IF (SELECT data_inicio FROM bancos_horas_baseline WHERE id = v_c) <> '2025-01-01'
     OR (SELECT count(*) FROM bancos_horas_baseline WHERE banco_id = v_banco) <> 1 THEN
    RAISE EXCEPTION 'Excluir a primeira deveria levar a seguinte para 01/2025';
  END IF;

  -- -------------------------------------------------------------------
  -- 5. Recusas
  -- -------------------------------------------------------------------
  -- A última que sobrou, de baseline e de repasse
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir_vigencia(v_c, 'baseline', 'x');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%ao menos uma vigência%' THEN
    RAISE EXCEPTION 'A única vigência de baseline não pode sair (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir_vigencia(v_r, 'repasse', 'x');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%ao menos uma vigência%' THEN
    RAISE EXCEPTION 'A única vigência de repasse não pode sair (veio: %)', v_msg;
  END IF;
  -- Motivo vazio, tipo trocado
  v_d := bancos_horas_nova_vigencia(v_banco, 'baseline', '2026-06-01',
    '{"baseline_minutos": 1200, "credito": "mensal"}'::jsonb, 'Para testar recusas');
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir_vigencia(v_d, 'baseline', '   ');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%motivo%' THEN
    RAISE EXCEPTION 'Excluir sem motivo deveria ser recusado (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir_vigencia(v_d, 'repasse', 'x');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%não encontrada%' THEN
    RAISE EXCEPTION 'Vigência de baseline excluída como repasse deveria ser recusada (veio: %)', v_msg;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM bancos_horas_baseline WHERE id = v_d) THEN
    RAISE EXCEPTION 'Uma exclusão recusada apagou a vigência';
  END IF;

  -- -------------------------------------------------------------------
  -- 6. Sem permissão de Edição em Parâmetros dos bancos
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_acesso, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir_vigencia(v_d, 'baseline', 'Sem permissão');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN
    RAISE EXCEPTION 'Sem Edição em Parâmetros dos bancos, não pode excluir vigência';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
