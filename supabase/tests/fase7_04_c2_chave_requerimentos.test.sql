-- Teste da migration 20261217000004_fase7_c2_chave_requerimentos.sql (Fase 7, C2)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase7.md, seção 5): requerimentos.cliente_id tem, ao lado da chave antiga
-- para empresas_clientes (que fica até a Fase 8), uma chave nova para empresas com o mesmo
-- ON DELETE, validada.
DO $$
DECLARE
  v_antiga "char";
  v_nova "char";
  v_validada BOOLEAN;
BEGIN
  SELECT c.confdeltype INTO v_antiga
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.contype = 'f' AND c.conrelid = 'public.requerimentos'::regclass
     AND c.confrelid = 'public.empresas_clientes'::regclass AND a.attname = 'cliente_id';
  IF v_antiga IS NULL THEN
    RAISE EXCEPTION 'requerimentos.cliente_id: a chave antiga para empresas_clientes deveria continuar (sai na Fase 8)';
  END IF;

  SELECT c.confdeltype, c.convalidated INTO v_nova, v_validada
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.contype = 'f' AND c.conrelid = 'public.requerimentos'::regclass
     AND c.confrelid = 'public.empresas'::regclass AND a.attname = 'cliente_id'
     AND array_length(c.conkey, 1) = 1;
  IF v_nova IS NULL THEN
    RAISE EXCEPTION 'requerimentos.cliente_id deveria ter chave para empresas';
  END IF;
  IF v_nova <> v_antiga THEN
    RAISE EXCEPTION 'requerimentos.cliente_id: ON DELETE da chave nova (%) diferente da antiga (%)',
      v_nova, v_antiga;
  END IF;
  IF NOT v_validada THEN
    RAISE EXCEPTION 'requerimentos.cliente_id: a chave para empresas deveria estar validada';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
