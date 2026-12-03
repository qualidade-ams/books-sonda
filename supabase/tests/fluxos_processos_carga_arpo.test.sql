-- =====================================================================
-- Teste da migration 20261201000002_fluxos_processos_carga_arpo
--
-- Carga do ARPO: 21 grupos, 84 cargos e 73 processos publicados na 1.0, com
-- os 13 fluxos dos grupos 01 e 02. Toda referência dentro do fluxo (cargo da
-- raia, processo do link e cargos do RACI) aponta para um registro que existe.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido". Qualquer outra mensagem diz qual
-- verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_n int;
  v_r record;
BEGIN
  SELECT count(*) INTO v_n FROM processos_grupos;
  IF v_n < 21 THEN RAISE EXCEPTION 'Carga com % grupos (esperado 21)', v_n; END IF;
  SELECT count(*) INTO v_n FROM processos_cargos;
  IF v_n < 84 THEN RAISE EXCEPTION 'Carga com % cargos (esperado 84)', v_n; END IF;
  SELECT count(*) INTO v_n FROM processos;
  IF v_n < 73 THEN RAISE EXCEPTION 'Carga com % processos (esperado 73)', v_n; END IF;

  SELECT count(*) INTO v_n FROM processos WHERE jsonb_array_length(fluxo -> 'nodes') > 0;
  IF v_n < 13 THEN RAISE EXCEPTION 'Carga com % fluxos desenhados (esperado 13)', v_n; END IF;

  SELECT * INTO v_r FROM processos WHERE codigo = '2.2';
  IF v_r IS NULL OR v_r.status <> 'publicado' OR v_r.versao <> '1.0' THEN
    RAISE EXCEPTION 'Processo 2.2 ausente ou fora de publicado 1.0';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM processos_versoes WHERE processo_id = v_r.id AND versao = '1.0'
                    AND status = 'publicado' AND conteudo IS NOT NULL
                    AND observacao = 'Importado do site de processos ARPO') THEN
    RAISE EXCEPTION 'Versão 1.0 do 2.2 sem retrato ou sem a observação da carga';
  END IF;

  -- Raiz da Sustentação (a carga do COMPLY tem a sua própria raiz, separada)
  SELECT count(*) INTO v_n FROM processos_grupos WHERE pai_id IS NULL AND nome = 'Sonda - Sustentação';
  IF v_n <> 1 THEN RAISE EXCEPTION 'Carga com % raízes Sonda - Sustentação (esperado 1)', v_n; END IF;

  -- Referências dentro do fluxo
  SELECT count(*) INTO v_n
    FROM processos p, jsonb_array_elements(p.fluxo -> 'nodes') n
   WHERE n -> 'data' ? 'cargoId'
     AND NOT EXISTS (SELECT 1 FROM processos_cargos c WHERE c.id::text = n -> 'data' ->> 'cargoId');
  IF v_n > 0 THEN RAISE EXCEPTION '% raias apontam para cargo inexistente', v_n; END IF;

  SELECT count(*) INTO v_n
    FROM processos p, jsonb_array_elements(p.fluxo -> 'nodes') n
   WHERE n -> 'data' ? 'processoVinculadoId'
     AND NOT EXISTS (SELECT 1 FROM processos x WHERE x.id::text = n -> 'data' ->> 'processoVinculadoId');
  IF v_n > 0 THEN RAISE EXCEPTION '% links apontam para processo inexistente', v_n; END IF;

  SELECT count(*) INTO v_n
    FROM processos p, jsonb_array_elements(p.fluxo -> 'nodes') n,
         jsonb_object_keys(COALESCE(n -> 'data' -> 'doc' -> 'raci', '{}'::jsonb)) k
   WHERE NOT EXISTS (SELECT 1 FROM processos_cargos c WHERE c.id::text = k);
  IF v_n > 0 THEN RAISE EXCEPTION '% papéis RACI apontam para cargo inexistente', v_n; END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
