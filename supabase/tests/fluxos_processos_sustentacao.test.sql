-- =====================================================================
-- Teste da migration 20261210000001_fluxos_processos_sustentacao_fluxos
--
-- Árvore "Sonda - Sustentação" (carga 20261201000002): os 72 processos que
-- têm diagrama no site ARPO ficam com o fluxo desenhado (só o PPTO, que não
-- tem diagrama, continua vazio) e, nos que seguem publicados na 1.0, o
-- retrato da versão acompanha o fluxo (os já revisados na tela, como o 1.2
-- e o 1.3 em rascunho 1.1, não são tocados). O 2.7 ganha a etapa "Entender a
-- demanda", que no ARPO estava escondida atrás de "Avaliar as evidencias".
--
-- Desde a migration 20261211000001, as pastas Coordenador, Diretor e Gerente
-- têm um processo cada (árvore de atribuições): 76 processos, 75 desenhados.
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
  CREATE TEMP TABLE t_sust_grupos ON COMMIT DROP AS
    WITH RECURSIVE arvore AS (
      SELECT id FROM processos_grupos WHERE pai_id IS NULL AND nome = 'Sonda - Sustentação'
      UNION ALL
      SELECT g.id FROM processos_grupos g JOIN arvore a ON g.pai_id = a.id
    ) SELECT id FROM arvore;

  CREATE TEMP TABLE t_sust ON COMMIT DROP AS
    SELECT p.* FROM processos p WHERE p.grupo_id IN (SELECT id FROM t_sust_grupos);

  SELECT count(*) INTO v_n FROM t_sust;
  IF v_n <> 76 THEN RAISE EXCEPTION 'Sustentação com % processos (esperado 76: 73 da carga + Coordenador, Diretor e Gerente)', v_n; END IF;

  SELECT count(*) INTO v_n FROM t_sust WHERE jsonb_array_length(fluxo -> 'nodes') > 0;
  IF v_n <> 75 THEN RAISE EXCEPTION 'Sustentação com % fluxos desenhados (esperado 75)', v_n; END IF;

  IF EXISTS (SELECT 1 FROM t_sust WHERE nome = 'PPTO' AND jsonb_array_length(fluxo -> 'nodes') > 0) THEN
    RAISE EXCEPTION 'PPTO não tem diagrama no ARPO e deveria continuar vazio';
  END IF;

  -- Processos que já passaram por revisão na tela (fora de publicado 1.0)
  -- não são tocados pela migration; o retrato só é conferido nos demais
  SELECT count(*) INTO v_n
    FROM t_sust p JOIN processos_versoes v ON v.processo_id = p.id AND v.versao = '1.0'
   WHERE p.versao = '1.0' AND p.status = 'publicado'
     AND (v.conteudo -> 'fluxo' IS DISTINCT FROM p.fluxo
      OR v.conteudo ->> 'escopo' IS DISTINCT FROM p.escopo);
  IF v_n > 0 THEN RAISE EXCEPTION '% processos com retrato da 1.0 diferente do processo', v_n; END IF;

  -- 2.7: "Entender a demanda" logo antes de "Avaliar as evidencias"
  SELECT * INTO v_r FROM t_sust WHERE codigo = '2.7';
  IF NOT EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_r.fluxo -> 'edges') e
      JOIN jsonb_array_elements(v_r.fluxo -> 'nodes') a ON a ->> 'id' = e ->> 'source'
      JOIN jsonb_array_elements(v_r.fluxo -> 'nodes') b ON b ->> 'id' = e ->> 'target'
     WHERE a -> 'data' ->> 'rotulo' = 'Entender a demanda'
       AND b -> 'data' ->> 'rotulo' ILIKE 'Avaliar as evid%'
  ) THEN
    RAISE EXCEPTION '2.7 sem a ligação "Entender a demanda" -> "Avaliar as evidencias"';
  END IF;

  -- Raias com cargo que existe; conexões ligam nós do próprio fluxo
  SELECT count(*) INTO v_n
    FROM t_sust p, jsonb_array_elements(p.fluxo -> 'nodes') n
   WHERE n ->> 'type' = 'raia'
     AND NOT EXISTS (SELECT 1 FROM processos_cargos c WHERE c.id::text = n -> 'data' ->> 'cargoId');
  IF v_n > 0 THEN RAISE EXCEPTION '% raias da Sustentação sem cargo válido', v_n; END IF;

  SELECT count(*) INTO v_n
    FROM t_sust p, jsonb_array_elements(p.fluxo -> 'edges') e
   WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.fluxo -> 'nodes') n WHERE n ->> 'id' = e ->> 'source')
      OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.fluxo -> 'nodes') n WHERE n ->> 'id' = e ->> 'target');
  IF v_n > 0 THEN RAISE EXCEPTION '% conexões da Sustentação apontam para nó inexistente', v_n; END IF;

  SELECT count(*) INTO v_n
    FROM t_sust p, jsonb_array_elements(p.fluxo -> 'nodes') n
   WHERE n -> 'data' ? 'processoVinculadoId'
     AND NOT EXISTS (SELECT 1 FROM processos x WHERE x.id::text = n -> 'data' ->> 'processoVinculadoId');
  IF v_n > 0 THEN RAISE EXCEPTION '% links da Sustentação apontam para processo inexistente', v_n; END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
