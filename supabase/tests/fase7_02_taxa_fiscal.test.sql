-- Teste da migration 20261217000002_fase7_taxa_fiscal.sql (Fase 7)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Na solução FISCAIS, "Taxa FISCAL" (e-docs) vira o produto FISCAL e "Taxa GALLERY" o produto
-- GALLERY; as duas podem valer juntas, e a FISCAIS precisa de ao menos uma (decisão de 17/12/2026).
-- Confere:
--   1. a coluna empresas.taxa_fiscal existe (boolean, não nula, padrão falso)
--   2. a carga: taxa FISCAL = produto FISCAL no cadastro atual; nenhuma FISCAIS sem taxa
--   3. empresas_produtos_derivados igual a empresa_produtos para todas as empresas
--   4. a conferência compara a taxa FISCAL
--   5. salvar_empresa: grava a taxa FISCAL, recusa FISCAIS sem taxa (na edição e na criação)
--      e leva FISCAL/GALLERY para o cadastro atual nas quatro combinações
DO $$
DECLARE
  v_txt TEXT;
  v_qtd INT;
  v_admin UUID;
  v_empresa UUID;
  v_nova UUID;
  v_recusou BOOLEAN;
  v_caso RECORD;
  v_legado TEXT;
  v_view TEXT;
BEGIN
  -- 1. Coluna ------------------------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'taxa_fiscal'
                    AND data_type = 'boolean' AND is_nullable = 'NO' AND column_default = 'false') THEN
    RAISE EXCEPTION 'empresas.taxa_fiscal deveria existir (boolean, não nula, padrão falso)';
  END IF;

  -- 2. Carga -------------------------------------------------------------------------------------
  SELECT string_agg(e.nome_abreviado, ', ') INTO v_txt
    FROM empresas e
   WHERE e.taxa_fiscal IS DISTINCT FROM
         EXISTS (SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) = 'FISCAL');
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'taxa FISCAL diferente do produto FISCAL do cadastro atual: %', v_txt;
  END IF;

  SELECT string_agg(e.nome_abreviado, ', ') INTO v_txt
    FROM empresas e
   WHERE NOT e.taxa_fiscal AND NOT e.taxa_gallery
     AND EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
                  WHERE es.empresa_id = e.id AND s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL);
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'FISCAIS sem nenhuma taxa: %', v_txt;
  END IF;

  -- 3. View igual ao cadastro atual ----------------------------------------------------------------
  WITH legado AS (
    SELECT DISTINCT empresa_id, upper(produto) AS produto FROM empresa_produtos
  ), diferencas AS (
    (SELECT empresa_id, produto FROM legado EXCEPT SELECT empresa_id, produto FROM empresas_produtos_derivados)
    UNION
    (SELECT empresa_id, produto FROM empresas_produtos_derivados EXCEPT SELECT empresa_id, produto FROM legado)
  )
  SELECT string_agg(DISTINCT e.nome_abreviado || ' (' || d.produto || ')', ', ') INTO v_txt
    FROM diferencas d JOIN empresas e ON e.id = d.empresa_id;
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'produtos derivados diferentes do cadastro atual: %', v_txt;
  END IF;

  -- 4. Conferência ---------------------------------------------------------------------------------
  IF pg_get_functiondef('public.conferir_sincronizacao_empresas()'::regprocedure) NOT ILIKE '%taxa_fiscal%' THEN
    RAISE EXCEPTION 'conferir_sincronizacao_empresas deveria comparar a taxa FISCAL';
  END IF;

  -- 5. salvar_empresa --------------------------------------------------------------------------------
  SELECT uga.user_id INTO v_admin
    FROM user_group_assignments uga
    JOIN screen_permissions sp ON sp.group_id = uga.group_id
   WHERE sp.screen_key = 'empresas' AND sp.permission_level = 'edit'
   LIMIT 1;
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'nenhum usuário com edição na tela Empresas para o teste';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);

  SELECT e.id INTO v_empresa
    FROM empresas e
   WHERE e.status = 'ativo'
     AND EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
                  WHERE es.empresa_id = e.id AND s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL)
     AND EXISTS (SELECT 1 FROM empresas_clientes c WHERE c.id = e.id)
   ORDER BY e.nome_abreviado
   LIMIT 1;
  IF v_empresa IS NULL THEN
    RAISE EXCEPTION 'nenhuma empresa ativa com FISCAIS para o teste';
  END IF;

  -- Edição sem nenhuma taxa: recusada
  v_recusou := FALSE;
  BEGIN
    PERFORM salvar_empresa(v_empresa, '{"taxa_fiscal": false, "taxa_gallery": false}'::jsonb);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_recusou := TRUE;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'salvar_empresa deveria recusar FISCAIS sem taxa FISCAL nem GALLERY';
  END IF;

  -- As quatro combinações válidas chegam ao cadastro atual e à view
  FOR v_caso IN
    SELECT * FROM (VALUES (true, false, 'FISCAL'), (false, true, 'GALLERY'),
                          (true, true, 'FISCAL,GALLERY'), (true, false, 'FISCAL')) AS c(fiscal, gallery, esperado)
  LOOP
    PERFORM salvar_empresa(v_empresa, jsonb_build_object('taxa_fiscal', v_caso.fiscal, 'taxa_gallery', v_caso.gallery));

    IF (SELECT taxa_fiscal FROM empresas WHERE id = v_empresa) IS DISTINCT FROM v_caso.fiscal THEN
      RAISE EXCEPTION 'salvar_empresa não gravou taxa_fiscal = %', v_caso.fiscal;
    END IF;

    SELECT string_agg(DISTINCT upper(produto), ',' ORDER BY upper(produto)) INTO v_legado
      FROM empresa_produtos WHERE empresa_id = v_empresa AND upper(produto) IN ('FISCAL', 'GALLERY');
    SELECT string_agg(produto, ',' ORDER BY produto) INTO v_view
      FROM empresas_produtos_derivados WHERE empresa_id = v_empresa AND produto IN ('FISCAL', 'GALLERY');
    IF v_legado IS DISTINCT FROM v_caso.esperado OR v_view IS DISTINCT FROM v_caso.esperado THEN
      RAISE EXCEPTION 'taxas (fiscal %, gallery %): esperado %, cadastro atual %, view %',
        v_caso.fiscal, v_caso.gallery, v_caso.esperado, v_legado, v_view;
    END IF;
  END LOOP;

  -- Criação com FISCAIS sem taxa: recusada; com a taxa FISCAL: produto FISCAL
  v_recusou := FALSE;
  BEGIN
    PERFORM salvar_empresa(NULL,
      '{"nome_completo": "TESTE TAXA FISCAL SEM TAXA", "nome_abreviado": "TESTE TAXA SEM", "email_gestor": "cs.teste@exemplo.com"}'::jsonb,
      '[{"codigo": "FISCAIS"}]'::jsonb);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_recusou := TRUE;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'salvar_empresa deveria recusar empresa nova com FISCAIS sem taxa';
  END IF;

  v_nova := salvar_empresa(NULL,
    '{"nome_completo": "TESTE TAXA FISCAL COM TAXA", "nome_abreviado": "TESTE TAXA COM", "email_gestor": "cs.teste@exemplo.com", "taxa_fiscal": true}'::jsonb,
    '[{"codigo": "FISCAIS"}]'::jsonb);
  SELECT count(*) INTO v_qtd FROM empresa_produtos WHERE empresa_id = v_nova AND upper(produto) = 'FISCAL';
  IF v_qtd <> 1 THEN
    RAISE EXCEPTION 'empresa nova com taxa FISCAL deveria ter o produto FISCAL no cadastro atual';
  END IF;

  -- Cancelar a FISCAIS dispensa as taxas
  PERFORM salvar_empresa(v_nova, '{"taxa_fiscal": false, "taxa_gallery": false}'::jsonb,
    '[{"codigo": "FISCAIS", "contratada": false, "motivo_cancelamento": "teste"}]'::jsonb);
  SELECT count(*) INTO v_qtd FROM empresa_produtos WHERE empresa_id = v_nova AND upper(produto) IN ('FISCAL', 'GALLERY');
  IF v_qtd <> 0 THEN
    RAISE EXCEPTION 'empresa sem FISCAIS não deveria ter FISCAL nem GALLERY no cadastro atual';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
