-- Teste da migration 20261218000002_fase7_c6_chaves_banco_legado.sql (Fase 7, C6)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase7.md, seção 8: "toda tabela filha tem FK para empresas"): cada chave
-- para empresas_clientes tem, ao lado, uma chave para empresas na mesma coluna, com o mesmo
-- ON DELETE e validada. Ficam de fora só empresa_produtos e a consolidadora da própria
-- empresas_clientes, que saem com a tabela antiga na Fase 8.
DO $$
DECLARE
  v_item RECORD;
  v_nova "char";
  v_validada BOOLEAN;
  v_conferidas INT := 0;
BEGIN
  FOR v_item IN
    SELECT c.conrelid::regclass::text AS tabela, a.attname AS coluna, c.confdeltype AS antiga
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f'
       AND c.confrelid = 'public.empresas_clientes'::regclass
       AND c.conrelid NOT IN ('public.empresa_produtos'::regclass, 'public.empresas_clientes'::regclass)
  LOOP
    v_nova := NULL;
    SELECT c.confdeltype, c.convalidated INTO v_nova, v_validada
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.conrelid = v_item.tabela::regclass
       AND c.confrelid = 'public.empresas'::regclass AND a.attname = v_item.coluna
       AND array_length(c.conkey, 1) = 1;
    IF v_nova IS NULL THEN
      RAISE EXCEPTION '%.% deveria ter chave para empresas', v_item.tabela, v_item.coluna;
    END IF;
    IF v_nova <> v_item.antiga THEN
      RAISE EXCEPTION '%.%: ON DELETE da chave nova (%) diferente da antiga (%)',
        v_item.tabela, v_item.coluna, v_nova, v_item.antiga;
    END IF;
    IF NOT v_validada THEN
      RAISE EXCEPTION '%.%: a chave para empresas deveria estar validada', v_item.tabela, v_item.coluna;
    END IF;
    v_conferidas := v_conferidas + 1;
  END LOOP;

  -- As 12 do banco de horas antigo (C6) estão entre as conferidas
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('banco_horas_ajustes_retroativos'), ('banco_horas_alocacoes'), ('banco_horas_audit_log'),
      ('banco_horas_calculos'), ('banco_horas_envio_agendamento_empresas'),
      ('banco_horas_envio_execucoes'), ('banco_horas_fechamentos'), ('banco_horas_observacoes'),
      ('banco_horas_reajustes'), ('banco_horas_versoes'), ('baseline_historico'),
      ('percentual_repasse_historico')
    ) AS t(tabela)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_constraint c
       WHERE c.contype = 'f' AND c.conrelid = format('public.%I', t.tabela)::regclass
         AND c.confrelid = 'public.empresas_clientes'::regclass
    )
  ) THEN
    RAISE EXCEPTION 'a chave antiga para empresas_clientes deveria continuar nas 12 tabelas (sai na Fase 8)';
  END IF;

  IF v_conferidas = 0 THEN
    RAISE EXCEPTION 'nenhuma chave para empresas_clientes encontrada';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
