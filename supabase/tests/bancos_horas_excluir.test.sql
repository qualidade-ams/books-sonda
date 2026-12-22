-- =====================================================================
-- Teste da migration 20261222000001_bancos_horas_excluir
--
-- Excluir um banco cadastrado por engano, com motivo: só um banco inativo
-- e sem histórico (fechamento, reajuste, observação, requerimento,
-- retroativo ou Book). Escopo, baseline e repasse saem junto.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_sem_acesso uuid := gen_random_uuid();
  v_empresa uuid := gen_random_uuid();
  v_produto uuid;
  v_errado uuid;    -- inativo, só com a configuração do cadastro
  v_ativo uuid;     -- ativo, sem histórico
  v_historico uuid; -- inativo, com fechamento
  v_falhou boolean;
  v_msg text;
BEGIN
  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'bancos_horas_excluir'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'bancos_horas_excluir ausente, sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.bancos_horas_excluir(uuid, text)', 'execute') THEN
    RAISE EXCEPTION 'bancos_horas_excluir executável por anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.bancos_horas_excluir(uuid, text)', 'execute') THEN
    RAISE EXCEPTION 'bancos_horas_excluir não executável por authenticated';
  END IF;

  -- -------------------------------------------------------------------
  -- Cenário: três bancos na mesma empresa
  -- -------------------------------------------------------------------
  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tem_ams, tipo_book, email_gestor, vigencia_inicial, anexo)
  VALUES (v_empresa, 'EMPRESA TESTE EXCLUIR BANCO LTDA', 'TESTE EXCLUIR BANCO', 'ativo', true, 'qualidade', 'gestor@sonda.com', '2025-01-01', false);
  SELECT id INTO v_produto FROM produtos WHERE NOT a_classificar ORDER BY ordem LIMIT 1;

  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem, ativo)
  VALUES (v_empresa, 'TESTE BANCO ERRADO', false, 1, 'horas', 1, '2025-01-01', 'OUTROS', 'manual', false)
  RETURNING id INTO v_errado;
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem, ativo)
  VALUES (v_empresa, 'TESTE BANCO ATIVO', false, 2, 'horas', 1, '2025-01-01', 'OUTROS', 'manual', true)
  RETURNING id INTO v_ativo;
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem, ativo)
  VALUES (v_empresa, 'TESTE BANCO COM HISTORICO', false, 3, 'horas', 1, '2025-01-01', 'OUTROS', 'manual', false)
  RETURNING id INTO v_historico;

  INSERT INTO bancos_horas_escopo (banco_id, produto_id) VALUES (v_errado, v_produto);
  INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, credito, data_inicio, motivo)
  VALUES (v_errado, 600, 'mensal', '2025-01-01', 'Cadastro do banco');
  INSERT INTO bancos_horas_repasse (banco_id, percentual_mensal, data_inicio, motivo)
  VALUES (v_errado, 100, '2025-01-01', 'Cadastro do banco');

  INSERT INTO bancos_horas_fechamentos (banco_id, mes, ano, versao, vigente, motivo, nome_banco)
  VALUES (v_historico, 1, 2025, 1, true, 'geracao_book', 'TESTE BANCO COM HISTORICO');

  -- -------------------------------------------------------------------
  -- 2. Recusas (nada é apagado)
  -- -------------------------------------------------------------------
  -- Motivo vazio
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir(v_errado, '   ');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%motivo%' THEN
    RAISE EXCEPTION 'Excluir sem motivo deveria ser recusado (veio: %)', v_msg;
  END IF;

  -- Banco ativo: inativar antes
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir(v_ativo, 'Cadastrado errado');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%inative%' THEN
    RAISE EXCEPTION 'Banco ativo não pode ser excluído (veio: %)', v_msg;
  END IF;

  -- Banco com histórico: fica inativo
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir(v_historico, 'Cadastrado errado');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%histórico%' THEN
    RAISE EXCEPTION 'Banco com fechamento não pode ser excluído (veio: %)', v_msg;
  END IF;

  -- Só com reajuste (sem fechamento) também barra. Requerimento, retroativo e
  -- Book dependem de requerimento, fechamento e Book completos: a função
  -- confere essas tabelas do mesmo jeito, e as FKs RESTRICT seguram de qualquer forma.
  DELETE FROM bancos_horas_fechamentos WHERE banco_id = v_historico;
  INSERT INTO bancos_horas_reajustes (banco_id, mes, ano, tipo, minutos, justificativa)
  VALUES (v_historico, 1, 2025, 'entrada', 60, 'Reajuste de teste');
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir(v_historico, 'Cadastrado errado');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%histórico%' THEN
    RAISE EXCEPTION 'Banco com reajuste não pode ser excluído (veio: %)', v_msg;
  END IF;

  -- Banco que não existe
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir(gen_random_uuid(), 'Cadastrado errado');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%não encontrado%' THEN
    RAISE EXCEPTION 'Banco inexistente deveria ser recusado (veio: %)', v_msg;
  END IF;

  IF (SELECT count(*) FROM bancos_horas WHERE empresa_id = v_empresa) <> 3
     OR NOT EXISTS (SELECT 1 FROM bancos_horas_escopo WHERE banco_id = v_errado) THEN
    RAISE EXCEPTION 'Uma exclusão recusada apagou dados';
  END IF;

  -- -------------------------------------------------------------------
  -- 3. Sem permissão de Edição em Parâmetros dos bancos
  -- -------------------------------------------------------------------
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_acesso, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_excluir(v_errado, 'Sem permissão');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN
    RAISE EXCEPTION 'Sem Edição em Parâmetros dos bancos, não pode excluir banco';
  END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('role', 'postgres', true);

  -- -------------------------------------------------------------------
  -- 4. O banco inativo sem histórico sai com escopo, baseline e repasse
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_excluir(v_errado, 'Cadastrado por engano');
  IF EXISTS (SELECT 1 FROM bancos_horas WHERE id = v_errado)
     OR EXISTS (SELECT 1 FROM bancos_horas_escopo WHERE banco_id = v_errado)
     OR EXISTS (SELECT 1 FROM bancos_horas_baseline WHERE banco_id = v_errado)
     OR EXISTS (SELECT 1 FROM bancos_horas_repasse WHERE banco_id = v_errado) THEN
    RAISE EXCEPTION 'O banco e a configuração dele deveriam ter saído';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM bancos_horas WHERE id = v_ativo)
     OR NOT EXISTS (SELECT 1 FROM bancos_horas WHERE id = v_historico) THEN
    RAISE EXCEPTION 'Os outros bancos da empresa não podiam sair';
  END IF;
  -- O motivo fica na trilha de auditoria
  IF NOT EXISTS (SELECT 1 FROM auditoria_alteracoes
                  WHERE tabela = 'bancos_horas' AND registro_id = v_errado::text AND acao = 'delete') THEN
    RAISE EXCEPTION 'A exclusão do banco deveria ficar na auditoria';
  END IF;

  -- O nome fica livre para um cadastro novo
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem)
  VALUES (v_empresa, 'TESTE BANCO ERRADO', false, 4, 'horas', 1, '2025-01-01', 'OUTROS', 'manual');

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
