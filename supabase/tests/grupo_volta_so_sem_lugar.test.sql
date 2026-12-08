-- =====================================================================
-- Teste da migration 20261207000001_grupo_volta_so_sem_lugar
-- (o grupo só volta ao "A classificar" quando fica sem lugar em nenhuma
-- solução; com lugar em outra solução, o desvínculo apenas tira o vínculo).
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido", que desfaz tudo o que o teste gravou.
-- Qualquer outra mensagem de erro diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_admin uuid := (SELECT uga.user_id FROM user_group_assignments uga JOIN user_groups ug ON ug.id = uga.group_id
                    WHERE ug.name = 'Administradores' LIMIT 1);
  v_s1 uuid; v_s2 uuid;
  v_ac1 uuid; v_ac2 uuid;   -- "A classificar" de S1 e de S2
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_g uuid;
BEGIN
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'Preparação: nenhum usuário no grupo Administradores';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Catálogo do teste: S1 › A classificar, P1, P2; S2 › A classificar, P3
  INSERT INTO solucoes (codigo, nome, ordem) VALUES ('TESTE_VSL_S1', 'Teste sem lugar S1', 931) RETURNING id INTO v_s1;
  INSERT INTO solucoes (codigo, nome, ordem) VALUES ('TESTE_VSL_S2', 'Teste sem lugar S2', 932) RETURNING id INTO v_s2;
  PERFORM set_config('app.origem', 'carga', true);
  INSERT INTO produtos (codigo, nome, ordem, solucao_id, a_classificar)
  VALUES ('TESTE_VSL_AC1', 'A classificar', 999, v_s1, true) RETURNING id INTO v_ac1;
  INSERT INTO produtos (codigo, nome, ordem, solucao_id, a_classificar)
  VALUES ('TESTE_VSL_AC2', 'A classificar', 999, v_s2, true) RETURNING id INTO v_ac2;
  PERFORM set_config('app.origem', '', true);
  INSERT INTO produtos (codigo, nome, ordem, solucao_id) VALUES ('TESTE_VSL_P1', 'Teste P1', 931, v_s1) RETURNING id INTO v_p1;
  INSERT INTO produtos (codigo, nome, ordem, solucao_id) VALUES ('TESTE_VSL_P2', 'Teste P2', 932, v_s1) RETURNING id INTO v_p2;
  INSERT INTO produtos (codigo, nome, ordem, solucao_id) VALUES ('TESTE_VSL_P3', 'Teste P3', 933, v_s2) RETURNING id INTO v_p3;
  INSERT INTO grupos_aranda (grupo_aranda, grupo_book) VALUES ('TESTE VOLTA SO SEM LUGAR', 'TESTE') RETURNING id INTO v_g;

  -- 1. O caso do print: com lugar em outra solução, sair da única da S2 não leva ao
  --    "A classificar" da S2; o grupo fica só onde já estava
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, v_p1, NULL);
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, v_p3, NULL);
  PERFORM grupos_aranda_desvincular(ARRAY[v_g], NULL, v_p3, NULL);
  IF EXISTS (SELECT 1 FROM grupos_aranda_vinculos WHERE grupo_id = v_g AND produto_id IN (v_ac1, v_ac2, v_p3))
     OR (SELECT count(*) FROM grupos_aranda_vinculos WHERE grupo_id = v_g AND produto_id = v_p1) <> 1 THEN
    RAISE EXCEPTION '1. Ainda em P1 (S1), o grupo não deveria ir para nenhum "A classificar"';
  END IF;

  -- 2. Sem lugar em nenhuma solução, volta ao "A classificar" da solução de onde saiu
  PERFORM grupos_aranda_desvincular(ARRAY[v_g], NULL, v_p1, NULL);
  IF (SELECT count(*) FROM grupos_aranda_vinculos WHERE grupo_id = v_g AND produto_id = v_ac1) <> 1
     OR (SELECT count(*) FROM grupos_aranda_vinculos WHERE grupo_id = v_g) <> 1 THEN
    RAISE EXCEPTION '2. Sem lugar nenhum, o grupo deveria voltar só ao "A classificar" de S1';
  END IF;

  -- 3. Com outro lugar na mesma solução, continua sem voltar
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, NULL, NULL, true);
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, v_p1, NULL);
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, v_p2, NULL);
  PERFORM grupos_aranda_desvincular(ARRAY[v_g], NULL, v_p1, NULL);
  IF EXISTS (SELECT 1 FROM grupos_aranda_vinculos WHERE grupo_id = v_g AND produto_id = v_ac1)
     OR NOT EXISTS (SELECT 1 FROM grupos_aranda_vinculos WHERE grupo_id = v_g AND produto_id = v_p2) THEN
    RAISE EXCEPTION '3. Ainda em P2, o grupo não deveria voltar ao "A classificar"';
  END IF;

  -- 4. Desvinculado do próprio "A classificar", sai de vez (não se aplica)
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, NULL, NULL, true);
  PERFORM grupos_aranda_vincular(ARRAY[v_g], NULL, v_ac1, NULL);
  PERFORM grupos_aranda_desvincular(ARRAY[v_g], NULL, v_ac1, NULL);
  IF EXISTS (SELECT 1 FROM grupos_aranda_vinculos WHERE grupo_id = v_g) THEN
    RAISE EXCEPTION '4. Tirado do "A classificar", o grupo deveria ficar sem vínculo';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
