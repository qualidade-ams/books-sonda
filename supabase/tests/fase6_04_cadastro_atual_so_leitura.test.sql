-- Teste da migration 20261216000005_fase6_cadastro_atual_so_leitura.sql (Fase 6, B6)
-- Depende da 20261216000003 e da 20261216000004 (salvar_empresa e a sincronização invertida).
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase6.md, seção 6):
--   1. empresas_clientes e empresa_produtos sem política de escrita; a leitura continua
--   2. o navegador (anon e authenticated) não tem INSERT, UPDATE nem DELETE nelas
--   3. gravar direto como usuário logado falha com erro (não fica divergente em silêncio)
--   4. a sincronização invertida (SECURITY DEFINER) continua gravando o cadastro atual
DO $$
DECLARE
  v_admin UUID;
  v_id UUID;
  v_txt TEXT;
  v_tabela TEXT;
  v_papel TEXT;
  v_acao TEXT;
  v_recusou BOOLEAN;
BEGIN
  -- 1. Políticas ----------------------------------------------------------------------
  SELECT string_agg(tablename || '.' || policyname, ', ') INTO v_txt
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('empresas_clientes', 'empresa_produtos')
     AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL');
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'políticas de escrita deveriam ter saído: %', v_txt;
  END IF;
  FOREACH v_tabela IN ARRAY ARRAY['empresas_clientes', 'empresa_produtos'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                    WHERE schemaname = 'public' AND tablename = v_tabela AND cmd = 'SELECT') THEN
      RAISE EXCEPTION 'a leitura de % deveria continuar', v_tabela;
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || v_tabela)::regclass) THEN
      RAISE EXCEPTION 'RLS de % deveria continuar habilitado', v_tabela;
    END IF;
  END LOOP;

  -- 2. Privilégios do navegador ---------------------------------------------------------
  FOREACH v_tabela IN ARRAY ARRAY['empresas_clientes', 'empresa_produtos'] LOOP
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      FOREACH v_acao IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE'] LOOP
        IF has_table_privilege(v_papel, 'public.' || v_tabela, v_acao) THEN
          RAISE EXCEPTION '% ainda tem % em %', v_papel, v_acao, v_tabela;
        END IF;
      END LOOP;
    END LOOP;
    IF NOT has_table_privilege('authenticated', 'public.' || v_tabela, 'SELECT') THEN
      RAISE EXCEPTION 'authenticated deveria continuar lendo %', v_tabela;
    END IF;
  END LOOP;

  -- 3 e 4. Como um usuário que edita empresas ------------------------------------------
  SELECT uga.user_id INTO v_admin
    FROM user_group_assignments uga
    JOIN screen_permissions sp ON sp.group_id = uga.group_id
   WHERE sp.screen_key = 'empresas' AND sp.permission_level = 'edit'
   LIMIT 1;
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'pré-condição: nenhum usuário com edição em empresas';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 4. A tela nova cria a empresa e o cadastro atual acompanha
  v_id := salvar_empresa(NULL,
    jsonb_build_object('nome_completo', 'TESTE FASE6 SO LEITURA', 'nome_abreviado', 'T6 SO LEITURA',
                       'email_gestor', 'cs.leitura@exemplo.com'),
    '[{"codigo": "COMEX", "contratada": true}]'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM empresas_clientes WHERE id = v_id AND nome_abreviado = 'T6 SO LEITURA') THEN
    RAISE EXCEPTION 'a sincronização invertida deveria criar a empresa no cadastro atual';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = v_id AND upper(produto) = 'COMEX') THEN
    RAISE EXCEPTION 'a sincronização invertida deveria gravar o produto COMEX';
  END IF;
  PERFORM salvar_empresa(v_id, jsonb_build_object('observacao', 'mudou pela tela nova'));
  IF NOT EXISTS (SELECT 1 FROM empresas_clientes WHERE id = v_id AND observacao = 'mudou pela tela nova') THEN
    RAISE EXCEPTION 'a edição pela tela nova deveria chegar ao cadastro atual';
  END IF;

  -- 3. Gravar direto falha com erro
  v_recusou := FALSE;
  BEGIN
    UPDATE empresas_clientes SET observacao = 'direto' WHERE id = v_id;
  EXCEPTION WHEN insufficient_privilege THEN v_recusou := TRUE;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'UPDATE direto em empresas_clientes deveria ser recusado';
  END IF;

  v_recusou := FALSE;
  BEGIN
    INSERT INTO empresas_clientes (nome_completo, nome_abreviado) VALUES ('DIRETO', 'DIRETO');
  EXCEPTION WHEN insufficient_privilege THEN v_recusou := TRUE;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'INSERT direto em empresas_clientes deveria ser recusado';
  END IF;

  v_recusou := FALSE;
  BEGIN
    DELETE FROM empresa_produtos WHERE empresa_id = v_id;
  EXCEPTION WHEN insufficient_privilege THEN v_recusou := TRUE;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'DELETE direto em empresa_produtos deveria ser recusado';
  END IF;

  RESET ROLE;
  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
