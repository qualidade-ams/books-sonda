-- Teste da migration 20261217000003_fase7_c1_chaves_empresas.sql (Fase 7, C1)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase7.md, seção 4): cada tabela da C1 tem, ao lado da chave antiga para
-- empresas_clientes (que fica até a Fase 8), uma chave nova para empresas na mesma coluna e
-- com o mesmo ON DELETE, validada.
DO $$
DECLARE
  v_item RECORD;
  v_antiga "char";
  v_nova "char";
  v_validada BOOLEAN;
BEGIN
  FOR v_item IN
    SELECT * FROM (VALUES
      ('clientes', 'empresa_id'),
      ('empresa_grupos', 'empresa_id'),
      ('elogios', 'empresa_id'),
      ('pesquisas_satisfacao', 'empresa_id'),
      ('taxas_clientes', 'cliente_id'),
      ('empresa_anexos', 'empresa_id'),
      ('anexos_temporarios', 'empresa_id'),
      ('notificacoes', 'empresa_id')
    ) AS t(tabela, coluna)
  LOOP
    SELECT c.confdeltype INTO v_antiga
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.conrelid = format('public.%I', v_item.tabela)::regclass
       AND c.confrelid = 'public.empresas_clientes'::regclass AND a.attname = v_item.coluna;
    IF v_antiga IS NULL THEN
      RAISE EXCEPTION '%.%: a chave antiga para empresas_clientes deveria continuar (sai na Fase 8)',
        v_item.tabela, v_item.coluna;
    END IF;

    v_nova := NULL;
    SELECT c.confdeltype, c.convalidated INTO v_nova, v_validada
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.conrelid = format('public.%I', v_item.tabela)::regclass
       AND c.confrelid = 'public.empresas'::regclass AND a.attname = v_item.coluna
       AND array_length(c.conkey, 1) = 1;
    IF v_nova IS NULL THEN
      RAISE EXCEPTION '%.% deveria ter chave para empresas', v_item.tabela, v_item.coluna;
    END IF;
    IF v_nova <> v_antiga THEN
      RAISE EXCEPTION '%.%: ON DELETE da chave nova (%) diferente da antiga (%)',
        v_item.tabela, v_item.coluna, v_nova, v_antiga;
    END IF;
    IF NOT v_validada THEN
      RAISE EXCEPTION '%.%: a chave para empresas deveria estar validada', v_item.tabela, v_item.coluna;
    END IF;
  END LOOP;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
