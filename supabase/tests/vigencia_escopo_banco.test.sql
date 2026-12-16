-- =====================================================================
-- Teste da migration 20261216000001_vigencia_escopo_banco
--
-- Cada produto/módulo do escopo do banco tem vigência em mês: início (nulo =
-- desde o início do banco) e último mês coberto (nulo = em aberto). Encerrar
-- um módulo de produto marcado inteiro divide o produto nos módulos que
-- sobram; encerrar o produto encerra todos os módulos dele. A RN-05 olha só
-- períodos sobrepostos, o que permite passar o produto para outro banco. Mês
-- fechado não muda: encerrar, abrir ou apagar item que mexe nele é recusado.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  -- Consulta Lançar Requerimentos (para ver os destinos)
  v_lancador uuid := (
    SELECT uga.user_id FROM user_group_assignments uga
     WHERE EXISTS (SELECT 1 FROM screen_permissions sp WHERE sp.group_id = uga.group_id
                      AND sp.screen_key = 'lancar_requerimentos' AND sp.permission_level IN ('view', 'edit'))
     ORDER BY uga.user_id LIMIT 1);
  v_sem_acesso uuid := gen_random_uuid();
  v_empresa uuid := gen_random_uuid();
  v_solucao uuid;
  v_ceplus uuid; v_gallery uuid; v_vendor uuid;
  v_cambio uuid; v_drawback uuid; v_export uuid;
  v_padrao uuid; v_a uuid; v_b uuid;
  v_item uuid;
  v_r record;
  v_opcoes jsonb;
  v_falhou boolean;
  v_msg text;
BEGIN
  IF v_lancador IS NULL THEN
    RAISE EXCEPTION 'Precondição: precisa de um usuário com acesso a Lançar Requerimentos';
  END IF;

  -- -------------------------------------------------------------------
  -- 1. Estrutura e segurança
  -- -------------------------------------------------------------------
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'bancos_horas_escopo'
         AND column_name IN ('inicio_vigencia', 'fim_vigencia', 'motivo_encerramento')) <> 3 THEN
    RAISE EXCEPTION 'bancos_horas_escopo sem inicio_vigencia, fim_vigencia ou motivo_encerramento';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'bancos_horas_escopo_encerrar'
                    AND pronamespace = 'public'::regnamespace
                    AND prosecdef AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'bancos_horas_escopo_encerrar ausente, sem SECURITY DEFINER ou sem search_path fixo';
  END IF;
  IF has_function_privilege('anon', 'public.bancos_horas_escopo_encerrar(uuid, uuid, uuid, date, text)', 'execute') THEN
    RAISE EXCEPTION 'bancos_horas_escopo_encerrar executável por anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.bancos_horas_escopo_encerrar(uuid, uuid, uuid, date, text)', 'execute') THEN
    RAISE EXCEPTION 'bancos_horas_escopo_encerrar não executável por authenticated';
  END IF;

  -- -------------------------------------------------------------------
  -- Cenário: CE PLUS (Câmbio, Drawback, Exportação), GALLERY e VENDOR sem
  -- módulos; bancos A e B desde Jan/2025, mais o padrão
  -- -------------------------------------------------------------------
  INSERT INTO solucoes (codigo, nome, ordem) VALUES ('T-SOLUCAO-VIG-ESC', 'TESTE SOLUÇÃO VIGÊNCIA ESCOPO', 99)
  RETURNING id INTO v_solucao;
  INSERT INTO produtos (codigo, nome, ordem, solucao_id) VALUES ('T-VE-CEPLUS', 'TESTE VE CE PLUS', 1, v_solucao) RETURNING id INTO v_ceplus;
  INSERT INTO produtos (codigo, nome, ordem, solucao_id) VALUES ('T-VE-GALLERY', 'TESTE VE GALLERY', 2, v_solucao) RETURNING id INTO v_gallery;
  INSERT INTO produtos (codigo, nome, ordem, solucao_id) VALUES ('T-VE-VENDOR', 'TESTE VE VENDOR', 3, v_solucao) RETURNING id INTO v_vendor;
  INSERT INTO produto_modulos (produto_id, nome, ordem) VALUES (v_ceplus, 'Câmbio', 1) RETURNING id INTO v_cambio;
  INSERT INTO produto_modulos (produto_id, nome, ordem) VALUES (v_ceplus, 'Drawback', 2) RETURNING id INTO v_drawback;
  INSERT INTO produto_modulos (produto_id, nome, ordem) VALUES (v_ceplus, 'Exportação', 3) RETURNING id INTO v_export;
  -- Módulo inativo não recebe a divisão
  INSERT INTO produto_modulos (produto_id, nome, ordem, ativo) VALUES (v_ceplus, 'Antigo', 4, false);

  INSERT INTO empresas_clientes (id, nome_completo, nome_abreviado, status, tem_ams, tipo_book, email_gestor, vigencia_inicial, anexo)
  VALUES (v_empresa, 'EMPRESA TESTE VIGENCIA ESCOPO LTDA', 'TESTE VIG ESCOPO', 'ativo', true, 'qualidade', 'gestor@sonda.com', '2025-01-01', false);
  UPDATE empresas SET modelo_calculo = 'multiplo' WHERE id = v_empresa;

  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem)
  VALUES (v_empresa, 'TESTE VE PADRÃO', true, 1, 'horas', 1, '2025-01-01', 'OUTROS', 'manual') RETURNING id INTO v_padrao;
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem)
  VALUES (v_empresa, 'TESTE VE A', false, 2, 'horas', 1, '2025-01-01', 'OUTROS', 'manual') RETURNING id INTO v_a;
  INSERT INTO bancos_horas (empresa_id, nome, padrao, ordem, tipo_contrato, periodo_apuracao, inicio_vigencia, taxa_produto, origem)
  VALUES (v_empresa, 'TESTE VE B', false, 3, 'horas', 1, '2025-01-01', 'OUTROS', 'manual') RETURNING id INTO v_b;

  -- -------------------------------------------------------------------
  -- 2. Sem início informado e sem mês fechado: vale desde o início do banco
  -- -------------------------------------------------------------------
  INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id) VALUES
    (v_a, v_ceplus, NULL),
    (v_a, v_gallery, NULL);
  IF EXISTS (SELECT 1 FROM bancos_horas_escopo WHERE banco_id = v_a
              AND (inicio_vigencia IS NOT NULL OR fim_vigencia IS NOT NULL)) THEN
    RAISE EXCEPTION 'Item novo num banco sem mês fechado deveria valer desde o início do banco, em aberto';
  END IF;

  -- Junho/2025 fechado no banco A
  INSERT INTO bancos_horas_fechamentos (banco_id, mes, ano, versao, vigente, motivo, nome_banco)
  VALUES (v_a, 6, 2025, 1, true, 'geracao_book', 'TESTE VE A');

  -- -------------------------------------------------------------------
  -- 3. Encerrar um módulo do produto inteiro: o produto se divide nos
  --    módulos ativos que sobram, a partir do mês seguinte
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_escopo_encerrar(v_a, v_ceplus, v_cambio, '2025-09-01', 'Câmbio saiu do contrato');
  SELECT * INTO v_r FROM bancos_horas_escopo WHERE banco_id = v_a AND produto_id = v_ceplus AND modulo_id IS NULL;
  IF v_r.fim_vigencia IS DISTINCT FROM '2025-09-01'::date OR v_r.motivo_encerramento IS DISTINCT FROM 'Câmbio saiu do contrato' THEN
    RAISE EXCEPTION 'O produto inteiro deveria ir até 09/2025 com o motivo; veio fim % motivo %', v_r.fim_vigencia, v_r.motivo_encerramento;
  END IF;
  IF (SELECT count(*) FROM bancos_horas_escopo
       WHERE banco_id = v_a AND produto_id = v_ceplus AND modulo_id IN (v_drawback, v_export)
         AND inicio_vigencia = '2025-10-01' AND fim_vigencia IS NULL) <> 2
     OR (SELECT count(*) FROM bancos_horas_escopo
          WHERE banco_id = v_a AND produto_id = v_ceplus AND modulo_id IS NOT NULL) <> 2 THEN
    RAISE EXCEPTION 'Drawback e Exportação deveriam abrir em 10/2025, sem Câmbio nem o módulo inativo';
  END IF;

  -- -------------------------------------------------------------------
  -- 4. RN-05 por período: Câmbio vai para o banco B a partir do mês
  --    seguinte ao fim no banco A; o que A ainda cobre continua bloqueado
  -- -------------------------------------------------------------------
  INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id) VALUES (v_b, v_ceplus, v_cambio)
  RETURNING id INTO v_item;
  IF (SELECT inicio_vigencia FROM bancos_horas_escopo WHERE id = v_item) IS DISTINCT FROM '2025-10-01'::date THEN
    RAISE EXCEPTION 'Câmbio no banco B deveria começar em 10/2025, depois do fim no banco A';
  END IF;

  v_falhou := false;
  BEGIN
    INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id) VALUES (v_b, v_ceplus, v_drawback);
  EXCEPTION WHEN check_violation THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%conflito de escopo%TESTE VE A%' THEN
    RAISE EXCEPTION 'Drawback em aberto no banco A não podia entrar no banco B (veio: %)', v_msg;
  END IF;

  v_falhou := false;
  BEGIN
    INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id, inicio_vigencia)
    VALUES (v_b, v_ceplus, v_cambio, '2025-08-01');
  EXCEPTION WHEN check_violation THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%conflito de escopo%' THEN
    RAISE EXCEPTION 'Câmbio em 08/2025 se sobrepõe ao banco A e ao próprio B (veio: %)', v_msg;
  END IF;

  -- -------------------------------------------------------------------
  -- 5. Mês fechado: encerrar antes dele, ou apagar item que o cobre, é recusado
  -- -------------------------------------------------------------------
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_escopo_encerrar(v_a, v_gallery, NULL, '2025-05-01', 'Antes do fechado');
  EXCEPTION WHEN check_violation THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%fechado%' THEN
    RAISE EXCEPTION 'Encerrar em 05/2025 mexe em 06/2025, que está fechado (veio: %)', v_msg;
  END IF;

  v_falhou := false;
  BEGIN
    DELETE FROM bancos_horas_escopo WHERE banco_id = v_a AND produto_id = v_gallery;
  EXCEPTION WHEN check_violation THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%encerr%' THEN
    RAISE EXCEPTION 'Item com mês fechado não pode ser apagado, só encerrado (veio: %)', v_msg;
  END IF;

  -- No próprio mês fechado pode (ele continua coberto)
  PERFORM bancos_horas_escopo_encerrar(v_a, v_gallery, NULL, '2025-06-01', 'Fim do GALLERY');
  IF (SELECT fim_vigencia FROM bancos_horas_escopo WHERE banco_id = v_a AND produto_id = v_gallery)
     IS DISTINCT FROM '2025-06-01'::date THEN
    RAISE EXCEPTION 'GALLERY deveria ir até 06/2025';
  END IF;

  -- Item sem mês fechado sai
  DELETE FROM bancos_horas_escopo WHERE id = v_item;
  IF EXISTS (SELECT 1 FROM bancos_horas_escopo WHERE id = v_item) THEN
    RAISE EXCEPTION 'Item sem uso deveria ser apagado';
  END IF;

  -- Início explícito em mês fechado é recusado; sem início, começa depois dele
  INSERT INTO bancos_horas_fechamentos (banco_id, mes, ano, versao, vigente, motivo, nome_banco)
  VALUES (v_b, 12, 2025, 1, true, 'geracao_book', 'TESTE VE B');
  v_falhou := false;
  BEGIN
    INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id, inicio_vigencia)
    VALUES (v_b, v_vendor, NULL, '2025-11-01');
  EXCEPTION WHEN check_violation THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%fechado%' THEN
    RAISE EXCEPTION 'VENDOR desde 11/2025 mexe em 12/2025, fechado no banco B (veio: %)', v_msg;
  END IF;
  INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id) VALUES (v_b, v_vendor, NULL)
  RETURNING id INTO v_item;
  IF (SELECT inicio_vigencia FROM bancos_horas_escopo WHERE id = v_item) IS DISTINCT FROM '2026-01-01'::date THEN
    RAISE EXCEPTION 'VENDOR sem início deveria começar em 01/2026, depois do mês fechado do banco B';
  END IF;

  -- -------------------------------------------------------------------
  -- 6. Encerrar o produto encerra todos os módulos dele
  -- -------------------------------------------------------------------
  PERFORM bancos_horas_escopo_encerrar(v_a, v_ceplus, NULL, '2025-12-01', 'Fim do CE PLUS');
  IF EXISTS (SELECT 1 FROM bancos_horas_escopo WHERE banco_id = v_a AND produto_id = v_ceplus AND fim_vigencia IS NULL)
     OR (SELECT count(*) FROM bancos_horas_escopo WHERE banco_id = v_a AND produto_id = v_ceplus
          AND modulo_id IS NOT NULL AND fim_vigencia = '2025-12-01' AND motivo_encerramento = 'Fim do CE PLUS') <> 2 THEN
    RAISE EXCEPTION 'Encerrar o CE PLUS deveria encerrar Drawback e Exportação em 12/2025';
  END IF;

  -- -------------------------------------------------------------------
  -- 7. Nova vigência: período novo depois do encerrado; sobreposição no
  --    mesmo banco (produto inteiro × módulo) é recusada
  -- -------------------------------------------------------------------
  INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id, inicio_vigencia)
  VALUES (v_a, v_ceplus, NULL, '2026-03-01');
  v_falhou := false;
  BEGIN
    INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id, inicio_vigencia)
    VALUES (v_a, v_ceplus, v_cambio, '2026-01-01');
  EXCEPTION WHEN check_violation THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%conflito de escopo%' THEN
    RAISE EXCEPTION 'Câmbio em aberto desde 01/2026 se sobrepõe ao CE PLUS inteiro desde 03/2026 (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id, inicio_vigencia)
    VALUES (v_a, v_gallery, NULL, '2026-03-15');
  EXCEPTION WHEN check_violation THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN
    RAISE EXCEPTION 'Início fora do dia 1 deveria ser recusado';
  END IF;

  -- -------------------------------------------------------------------
  -- 8. Recusas do encerrar
  -- -------------------------------------------------------------------
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_escopo_encerrar(v_a, v_ceplus, NULL, '2026-06-01', '   ');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%motivo%' THEN
    RAISE EXCEPTION 'Encerrar sem motivo deveria ser recusado (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_escopo_encerrar(v_a, v_ceplus, NULL, '2026-06-15', 'Dia errado');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%mês%' THEN
    RAISE EXCEPTION 'Último mês fora do dia 1 deveria ser recusado (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_escopo_encerrar(v_a, v_ceplus, NULL, '2026-02-01', 'Antes do início');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%antes%' THEN
    RAISE EXCEPTION 'Último mês antes do início do item deveria ser recusado (veio: %)', v_msg;
  END IF;
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_escopo_encerrar(v_b, v_gallery, NULL, '2026-06-01', 'Fora do escopo');
  EXCEPTION WHEN OTHERS THEN v_falhou := true; v_msg := SQLERRM;
  END;
  IF NOT v_falhou OR v_msg NOT ILIKE '%não está%escopo%' THEN
    RAISE EXCEPTION 'Encerrar o que o banco não tem em aberto deveria ser recusado (veio: %)', v_msg;
  END IF;

  -- -------------------------------------------------------------------
  -- 9. Requerimento: o banco do produto/módulo respeita a vigência do item
  -- -------------------------------------------------------------------
  IF requerimento_banco_do_destino(v_empresa, v_ceplus, v_drawback, '2025-11-01') IS DISTINCT FROM v_a THEN
    RAISE EXCEPTION 'Drawback em 11/2025 deveria ir para o banco A';
  END IF;
  IF requerimento_banco_do_destino(v_empresa, v_ceplus, v_drawback, '2026-01-01') IS NOT NULL THEN
    RAISE EXCEPTION 'Drawback em 01/2026 está fora de todos os bancos';
  END IF;
  IF requerimento_banco_do_destino(v_empresa, v_ceplus, v_drawback, '2026-04-01') IS DISTINCT FROM v_a THEN
    RAISE EXCEPTION 'Drawback em 04/2026 volta ao banco A pelo CE PLUS inteiro';
  END IF;
  IF requerimento_banco_do_destino(v_empresa, v_gallery, NULL, '2025-07-01') IS NOT NULL THEN
    RAISE EXCEPTION 'GALLERY acabou em 06/2025 no banco A';
  END IF;

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_lancador, 'role', 'authenticated')::text, true);
  v_opcoes := requerimento_destinos(v_empresa, NULL)->'opcoes';
  SELECT o INTO v_r FROM jsonb_array_elements(v_opcoes) o
   WHERE (o->>'moduloId')::uuid = v_drawback AND o->>'inicioVigencia' = '2025-10-01';
  IF NOT FOUND OR v_r.o->>'fimVigencia' <> '2025-12-01' OR (v_r.o->>'bancoId')::uuid <> v_a THEN
    RAISE EXCEPTION 'Drawback no banco A deveria vir de 10/2025 a 12/2025: %', v_r.o;
  END IF;
  SELECT o INTO v_r FROM jsonb_array_elements(v_opcoes) o
   WHERE (o->>'produtoId')::uuid = v_gallery;
  IF NOT FOUND OR v_r.o->>'inicioVigencia' <> '2025-01-01' OR v_r.o->>'fimVigencia' <> '2025-06-01' THEN
    RAISE EXCEPTION 'GALLERY deveria vir com a vigência do banco até o fim do item (01/2025 a 06/2025): %', v_r.o;
  END IF;

  -- -------------------------------------------------------------------
  -- 10. Sem permissão de Edição em Parâmetros dos bancos
  -- -------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_acesso, 'role', 'authenticated')::text, true);
  v_falhou := false;
  BEGIN
    PERFORM bancos_horas_escopo_encerrar(v_a, v_ceplus, NULL, '2026-06-01', 'Sem permissão');
  EXCEPTION WHEN insufficient_privilege THEN v_falhou := true;
  END;
  IF NOT v_falhou THEN
    RAISE EXCEPTION 'Sem Edição em Parâmetros dos bancos, não pode encerrar item do escopo';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
