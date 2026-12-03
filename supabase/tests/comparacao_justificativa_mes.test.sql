-- =====================================================================
-- Teste da migration 20261202000001_comparacao_justificativa_mes
-- (justificativa da área para o mês Divergente da Comparação Legado x Novo).
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_admin uuid := (SELECT uga.user_id FROM user_group_assignments uga JOIN user_groups ug ON ug.id = uga.group_id
                    WHERE ug.name = 'Administradores' LIMIT 1);
  v_sem_acesso uuid := gen_random_uuid();
  v_empresa uuid := (SELECT id FROM empresas ORDER BY nome_abreviado LIMIT 1);
  v_r record;
  v_n int;
  v_falhou boolean;
  v_legado jsonb := '{"horas": {"consumo": 180, "saldo": 2220}}'::jsonb;
  v_novo jsonb := '{"horas": {"consumo": 360, "saldo": 2040}, "porBanco": [], "unidades": ["horas"]}'::jsonb;
  v_mes jsonb;
BEGIN
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um usuário no grupo Administradores';
  END IF;
  IF v_empresa IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de uma empresa em empresas';
  END IF;

  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND rowsecurity
                  AND tablename = 'bancos_horas_comparacao_justificativas') THEN
    RAISE EXCEPTION 'bancos_horas_comparacao_justificativas precisa existir com RLS habilitado';
  END IF;

  -- Só leitura direta: uma política (SELECT) pela chave da tela, sem duplicata
  SELECT count(*) INTO v_n FROM pg_policies WHERE tablename = 'bancos_horas_comparacao_justificativas';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'Esperada 1 política (SELECT) nas justificativas, há %', v_n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'bancos_horas_comparacao_justificativas'
                AND (cmd <> 'SELECT' OR qual NOT LIKE '%bancos_horas_comparacao%')) THEN
    RAISE EXCEPTION 'A política das justificativas deve ser só SELECT pela chave bancos_horas_comparacao';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc
                  WHERE proname = 'justificar_mes_comparacao' AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'justificar_mes_comparacao precisa de SECURITY DEFINER e search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.justificar_mes_comparacao(uuid, integer, integer, text)', 'execute')
     OR NOT has_function_privilege('authenticated', 'public.justificar_mes_comparacao(uuid, integer, integer, text)', 'execute') THEN
    RAISE EXCEPTION 'justificar_mes_comparacao: executável por authenticated e não por anon';
  END IF;

  -- -------------------------------------------------------------------
  -- 2. Comparação gravada pela rotina: Out divergente, Set igual
  -- -------------------------------------------------------------------
  v_mes := jsonb_build_object(
    'ano', 2026, 'mes', 10, 'situacao', 'divergente', 'legado', v_legado, 'novo', v_novo,
    'origem_saldo', NULL, 'itens', '[]'::jsonb, 'itens_total', 0,
    'fechamento_legado_em', '2026-11-01T06:02:47Z');
  PERFORM bancos_horas_gravar_comparacao(jsonb_build_object(
    'empresa_id', v_empresa, 'situacao', 'divergente', 'meses_comparados', 2,
    'consumo_legado_minutos', 360, 'consumo_novo_minutos', 540,
    'consumo_legado_tickets', 0, 'consumo_novo_tickets', 0,
    'meses', jsonb_build_array(
      v_mes,
      v_mes || jsonb_build_object('mes', 9, 'situacao', 'igual', 'novo', v_legado))));

  -- -------------------------------------------------------------------
  -- 3. Justificar
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Texto obrigatório
  v_falhou := false;
  BEGIN PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, '   ');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Justificou sem texto'; END IF;

  -- Só mês divergente (ou já justificado) e que existe na comparação
  v_falhou := false;
  BEGIN PERFORM justificar_mes_comparacao(v_empresa, 2026, 9, 'Mês igual não precisa');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Justificou mês sem diferença'; END IF;
  v_falhou := false;
  BEGIN PERFORM justificar_mes_comparacao(v_empresa, 2026, 3, 'Mês que não foi comparado');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Justificou mês fora da comparação'; END IF;

  PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, '  Banco Comex criado depois do fechamento  ');
  SELECT * INTO v_r FROM bancos_horas_comparacao_justificativas
   WHERE empresa_id = v_empresa AND ano = 2026 AND mes = 10;
  IF NOT FOUND THEN RAISE EXCEPTION 'A justificativa não foi gravada'; END IF;
  IF v_r.texto <> 'Banco Comex criado depois do fechamento' THEN
    RAISE EXCEPTION 'Texto sem os espaços das pontas esperado, veio "%"', v_r.texto;
  END IF;
  -- Os números vêm do mês gravado pela rotina, não da tela
  IF v_r.legado <> v_legado OR v_r.novo <> v_novo THEN
    RAISE EXCEPTION 'A justificativa deve guardar os números do mês: %', to_jsonb(v_r);
  END IF;
  IF v_r.justificada_por IS DISTINCT FROM v_admin OR v_r.justificada_em IS NULL THEN
    RAISE EXCEPTION 'Justificativa sem autor ou data';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auditoria_alteracoes
                  WHERE tabela = 'bancos_horas_comparacao_justificativas' AND registro_id = v_r.id::text
                    AND acao = 'insert' AND usuario_id = v_admin) THEN
    RAISE EXCEPTION 'A justificativa não foi para a auditoria';
  END IF;

  -- Trocar o texto: continua uma justificativa por mês
  PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, 'Comex com vigência retroativa');
  SELECT count(*) INTO v_n FROM bancos_horas_comparacao_justificativas WHERE empresa_id = v_empresa;
  IF v_n <> 1 THEN RAISE EXCEPTION 'Trocar o texto duplicou a justificativa (%)', v_n; END IF;
  IF (SELECT texto FROM bancos_horas_comparacao_justificativas WHERE empresa_id = v_empresa)
     <> 'Comex com vigência retroativa' THEN
    RAISE EXCEPTION 'O texto não foi trocado';
  END IF;

  -- Mês já explicado pela justificativa (a rotina recalculou): ainda pode trocar o texto
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM bancos_horas_gravar_comparacao(jsonb_build_object(
    'empresa_id', v_empresa, 'situacao', 'explicada', 'meses_comparados', 1,
    'meses', jsonb_build_array(v_mes || '{"situacao": "explicada"}'::jsonb)));
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, 'Texto revisto');

  -- -------------------------------------------------------------------
  -- 4. Sem permissão e escrita direta
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_acesso, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, 'Sem acesso');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true; END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Usuário sem Edição justificou'; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_falhou := false;
  BEGIN
    INSERT INTO bancos_horas_comparacao_justificativas (empresa_id, ano, mes, texto, legado, novo, justificada_por)
    VALUES (v_empresa, 2026, 9, 'direto', '{}', '{}', v_admin);
  EXCEPTION WHEN OTHERS THEN v_falhou := true; END;
  PERFORM set_config('role', 'postgres', true);
  IF NOT v_falhou THEN RAISE EXCEPTION 'Gravou a justificativa direto na tabela'; END IF;

  -- -------------------------------------------------------------------
  -- 5. Remover (texto nulo)
  -- -------------------------------------------------------------------
  PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, NULL);
  IF EXISTS (SELECT 1 FROM bancos_horas_comparacao_justificativas WHERE empresa_id = v_empresa) THEN
    RAISE EXCEPTION 'A justificativa não foi removida';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auditoria_alteracoes
                  WHERE tabela = 'bancos_horas_comparacao_justificativas' AND acao = 'delete'
                    AND usuario_id = v_admin) THEN
    RAISE EXCEPTION 'A remoção não foi para a auditoria';
  END IF;
  v_falhou := false;
  BEGIN PERFORM justificar_mes_comparacao(v_empresa, 2026, 10, NULL);
  EXCEPTION WHEN OTHERS THEN v_falhou := true; END;
  IF NOT v_falhou THEN RAISE EXCEPTION 'Removeu justificativa que não existe'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
