-- =====================================================================
-- Teste da migration 20261221000002_reajustes_legado_banco_solucao
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido". O erro desfaz tudo o que o teste
-- gravou (empresas voltadas ao Legado, reajustes criados no legado).
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  -- MOSAIC FERTILIZANTES tem dois bancos por solução; o usuário escolheu o GALLERY (21/12/2026)
  v_mosaic CONSTANT uuid := 'bbb616f9-c479-4da7-9a2e-8a3c87f5f7ea';
  v_mosaic_gallery CONSTANT uuid := '6777ffa0-fbe2-4ad5-852c-e43f92d4facb';
  v_mosaic_padrao uuid;
  v_empresa uuid;
  v_padrao uuid;
  v_solucao uuid;
  v_legado uuid;
  v_r record;
  v_n int;
  v_ficam int;
BEGIN
  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM pg_proc
                  WHERE proname = 'banco_solucao_do_reajuste_legado'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'Falta banco_solucao_do_reajuste_legado com SECURITY DEFINER e search_path fixo';
  END IF;
  IF has_function_privilege('authenticated', 'public.banco_solucao_do_reajuste_legado(uuid, integer, integer)', 'execute')
     OR has_function_privilege('anon', 'public.banco_solucao_do_reajuste_legado(uuid, integer, integer)', 'execute') THEN
    RAISE EXCEPTION 'banco_solucao_do_reajuste_legado executável pela API';
  END IF;

  -- -------------------------------------------------------------------
  -- 2. Dados: os reajustes do legado saíram do Banco padrão
  -- -------------------------------------------------------------------
  SELECT count(*) INTO v_n
    FROM bancos_horas_reajustes r
    JOIN bancos_horas p ON p.id = r.banco_id AND p.padrao
   WHERE r.origem = 'carga_legado'
     AND banco_solucao_do_reajuste_legado(p.empresa_id, r.mes, r.ano) IS NOT NULL;
  IF v_n > 0 THEN
    RAISE EXCEPTION '% reajuste(s) do legado ainda no Banco padrão de empresa com banco por solução', v_n;
  END IF;

  SELECT id INTO v_mosaic_padrao FROM bancos_horas WHERE empresa_id = v_mosaic AND padrao AND ativo;
  IF EXISTS (SELECT 1 FROM bancos_horas_reajustes
              WHERE banco_id = v_mosaic_padrao AND origem = 'carga_legado') THEN
    RAISE EXCEPTION 'MOSAIC FERTILIZANTES: reajuste do legado ainda no Banco padrão (vai para o GALLERY)';
  END IF;

  -- Os reajustes lançados no modelo novo não mudam de banco
  IF EXISTS (SELECT 1 FROM auditoria_alteracoes a
              WHERE a.tabela = 'bancos_horas_reajustes' AND a.acao = 'update'
                AND a.campos_alterados @> ARRAY['banco_id']
                AND a.dados_depois ->> 'origem' <> 'carga_legado'
                AND a.motivo = 'Reajustes do legado: do Banco padrão para o banco por solução') THEN
    RAISE EXCEPTION 'A migration mudou o banco de reajuste lançado no modelo novo';
  END IF;

  SELECT count(*) INTO v_ficam
    FROM bancos_horas_reajustes r JOIN bancos_horas p ON p.id = r.banco_id AND p.padrao
   WHERE r.origem = 'carga_legado';

  -- -------------------------------------------------------------------
  -- 3. Regra: o único banco ativo por solução que já vale no mês
  -- -------------------------------------------------------------------
  SELECT b.empresa_id, b.id, p.id INTO v_empresa, v_solucao, v_padrao
    FROM bancos_horas b
    JOIN bancos_horas p ON p.empresa_id = b.empresa_id AND p.padrao AND p.ativo
   WHERE NOT b.padrao AND b.ativo AND b.empresa_id <> v_mosaic
     AND banco_solucao_do_reajuste_legado(b.empresa_id, 12, 2026) = b.id
   ORDER BY b.empresa_id LIMIT 1;
  IF v_empresa IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de uma empresa com Banco padrão e um único banco por solução';
  END IF;
  IF banco_solucao_do_reajuste_legado(v_empresa, 1, 2020) IS NOT NULL THEN
    RAISE EXCEPTION 'Mês antes do início do banco por solução não pode ir para ele';
  END IF;
  IF banco_solucao_do_reajuste_legado(v_mosaic, 12, 2026) IS NOT NULL THEN
    RAISE EXCEPTION 'Empresa com dois bancos por solução não tem banco por regra';
  END IF;

  -- -------------------------------------------------------------------
  -- 4. Espelho do legado (empresa voltada ao Legado só dentro do teste)
  -- -------------------------------------------------------------------
  UPDATE empresas SET modelo_calculo = 'legado' WHERE id IN (v_empresa, v_mosaic);

  -- Reajuste novo no legado vai para o banco por solução
  INSERT INTO banco_horas_reajustes (empresa_id, mes, ano, valor_reajuste_horas, valor_reajuste_tickets, tipo_reajuste, observacao, ativo)
  VALUES (v_empresa, 12, 2026, '02:30', 0, 'entrada', 'Teste do espelho', true)
  RETURNING id INTO v_legado;
  SELECT * INTO v_r FROM bancos_horas_reajustes WHERE reajuste_legado_id = v_legado;
  IF NOT FOUND OR v_r.banco_id <> v_solucao THEN
    RAISE EXCEPTION 'Reajuste novo do legado não foi para o banco por solução: %', to_jsonb(v_r);
  END IF;

  -- Alterado no legado: continua no banco por solução
  UPDATE banco_horas_reajustes SET valor_reajuste_horas = '03:00' WHERE id = v_legado;
  SELECT * INTO v_r FROM bancos_horas_reajustes WHERE reajuste_legado_id = v_legado;
  IF v_r.banco_id <> v_solucao OR v_r.minutos <> 180 THEN
    RAISE EXCEPTION 'Alteração no legado tirou o reajuste do banco por solução: %', to_jsonb(v_r);
  END IF;

  -- Espelho ainda no padrão: a próxima alteração o leva para o banco por solução
  UPDATE bancos_horas_reajustes SET banco_id = v_padrao WHERE reajuste_legado_id = v_legado;
  UPDATE banco_horas_reajustes SET valor_reajuste_horas = '03:30' WHERE id = v_legado;
  SELECT * INTO v_r FROM bancos_horas_reajustes WHERE reajuste_legado_id = v_legado;
  IF v_r.banco_id <> v_solucao OR v_r.minutos <> 210 THEN
    RAISE EXCEPTION 'Espelho no padrão não foi para o banco por solução: %', to_jsonb(v_r);
  END IF;

  -- Dois bancos por solução: sem regra, o novo fica no padrão
  INSERT INTO banco_horas_reajustes (empresa_id, mes, ano, valor_reajuste_horas, valor_reajuste_tickets, tipo_reajuste, observacao, ativo)
  VALUES (v_mosaic, 12, 2026, '01:00', 0, 'entrada', 'Teste do espelho', true)
  RETURNING id INTO v_legado;
  SELECT * INTO v_r FROM bancos_horas_reajustes WHERE reajuste_legado_id = v_legado;
  IF NOT FOUND OR v_r.banco_id <> v_mosaic_padrao THEN
    RAISE EXCEPTION 'Reajuste de empresa com dois bancos por solução não ficou no padrão: %', to_jsonb(v_r);
  END IF;

  -- ... e, movido à mão para um banco por solução, a alteração no legado não o devolve
  UPDATE bancos_horas_reajustes SET banco_id = v_mosaic_gallery WHERE reajuste_legado_id = v_legado;
  UPDATE banco_horas_reajustes SET valor_reajuste_horas = '02:00' WHERE id = v_legado;
  SELECT * INTO v_r FROM bancos_horas_reajustes WHERE reajuste_legado_id = v_legado;
  IF v_r.banco_id <> v_mosaic_gallery OR v_r.minutos <> 120 THEN
    RAISE EXCEPTION 'Alteração no legado devolveu ao padrão o reajuste movido: %', to_jsonb(v_r);
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido (% reajuste(s) do legado ficam no Banco padrão: empresas sem banco por solução)',
    v_ficam;
END
$teste$;
