-- =====================================================================
-- Teste das migrations 20261203000001 a 20261203000004 (carga do COMPLY)
--
-- Árvore própria "Comply - Escopo do Produto", separada da Sustentação:
-- 36 grupos (contando a raiz) e 220 processos publicados na 1.0, 213 com o
-- fluxo BPMN do ARPO. As raias não têm cargo, toda conexão liga nós que
-- existem no próprio fluxo e todo link aponta para um processo que existe.
--
-- Rodar depois das quatro partes. Um único bloco DO. Se todas as
-- verificações passarem, termina com o ERRO proposital "TESTE OK — tudo
-- revertido". Qualquer outra mensagem diz qual verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  c_raiz CONSTANT uuid := '7c0e5a1e-3b8f-4c2a-9d61-0c0a11e5c0de';
  v_n int;
  v_r record;
BEGIN
  -- Raiz própria, no primeiro nível, ao lado da Sustentação
  SELECT * INTO v_r FROM processos_grupos WHERE id = c_raiz;
  IF v_r IS NULL OR v_r.pai_id IS NOT NULL OR v_r.nome <> 'Comply - Escopo do Produto' THEN
    RAISE EXCEPTION 'Raiz Comply - Escopo do Produto ausente ou fora do primeiro nível';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM processos_grupos WHERE pai_id IS NULL AND nome = 'Sonda - Sustentação') THEN
    RAISE EXCEPTION 'A raiz Sonda - Sustentação sumiu';
  END IF;

  CREATE TEMP TABLE t_comply_grupos ON COMMIT DROP AS
    WITH RECURSIVE arvore AS (
      SELECT id FROM processos_grupos WHERE id = c_raiz
      UNION ALL
      SELECT g.id FROM processos_grupos g JOIN arvore a ON g.pai_id = a.id
    ) SELECT id FROM arvore;

  SELECT count(*) INTO v_n FROM t_comply_grupos;
  IF v_n <> 36 THEN RAISE EXCEPTION 'Árvore do COMPLY com % grupos (esperado 36)', v_n; END IF;

  CREATE TEMP TABLE t_comply ON COMMIT DROP AS
    SELECT p.* FROM processos p WHERE p.grupo_id IN (SELECT id FROM t_comply_grupos);

  SELECT count(*) INTO v_n FROM t_comply;
  IF v_n <> 220 THEN RAISE EXCEPTION 'COMPLY com % processos (esperado 220)', v_n; END IF;

  SELECT count(*) INTO v_n FROM t_comply WHERE status <> 'publicado' OR versao <> '1.0';
  IF v_n > 0 THEN RAISE EXCEPTION '% processos do COMPLY fora de publicado 1.0', v_n; END IF;

  SELECT count(*) INTO v_n FROM t_comply WHERE jsonb_array_length(fluxo -> 'nodes') > 0;
  IF v_n <> 213 THEN RAISE EXCEPTION 'COMPLY com % fluxos desenhados (esperado 213)', v_n; END IF;

  -- Retrato e observação da versão 1.0
  SELECT count(*) INTO v_n
    FROM t_comply p
   WHERE NOT EXISTS (SELECT 1 FROM processos_versoes v
                      WHERE v.processo_id = p.id AND v.versao = '1.0' AND v.status = 'publicado'
                        AND v.conteudo IS NOT NULL
                        AND v.observacao = 'Importado do site de processos ARPO (COMPLY)');
  IF v_n > 0 THEN RAISE EXCEPTION '% processos do COMPLY sem retrato da 1.0 ou sem a observação da carga', v_n; END IF;

  -- Um processo conhecido, com raias, gateways inclusivos e rótulos
  SELECT * INTO v_r FROM t_comply WHERE nome = 'LALUR - LACS';
  IF v_r IS NULL THEN RAISE EXCEPTION 'Processo LALUR - LACS ausente'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(v_r.fluxo -> 'edges')) < 100 THEN
    RAISE EXCEPTION 'LALUR - LACS com menos de 100 conexões';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r.fluxo -> 'nodes') n WHERE n ->> 'type' = 'inclusivo') THEN
    RAISE EXCEPTION 'LALUR - LACS sem decisão inclusiva';
  END IF;

  -- Raias do COMPLY são telas/módulos: sem cargo
  SELECT count(*) INTO v_n
    FROM t_comply p, jsonb_array_elements(p.fluxo -> 'nodes') n
   WHERE n ->> 'type' = 'raia' AND n -> 'data' ? 'cargoId';
  IF v_n > 0 THEN RAISE EXCEPTION '% raias do COMPLY com cargo', v_n; END IF;

  -- Toda conexão liga nós do próprio fluxo
  SELECT count(*) INTO v_n
    FROM t_comply p, jsonb_array_elements(p.fluxo -> 'edges') e
   WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.fluxo -> 'nodes') n WHERE n ->> 'id' = e ->> 'source')
      OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.fluxo -> 'nodes') n WHERE n ->> 'id' = e ->> 'target');
  IF v_n > 0 THEN RAISE EXCEPTION '% conexões do COMPLY apontam para nó inexistente', v_n; END IF;

  SELECT count(*) INTO v_n
    FROM t_comply p, jsonb_array_elements(p.fluxo -> 'edges') e
   WHERE e ->> 'sourceHandle' NOT IN ('top', 'right', 'bottom', 'left')
      OR e ->> 'targetHandle' NOT IN ('top', 'right', 'bottom', 'left');
  IF v_n > 0 THEN RAISE EXCEPTION '% conexões do COMPLY com alça inválida', v_n; END IF;

  -- Links para outro processo apontam para processo que existe
  SELECT count(*) INTO v_n
    FROM t_comply p, jsonb_array_elements(p.fluxo -> 'nodes') n
   WHERE n -> 'data' ? 'processoVinculadoId'
     AND NOT EXISTS (SELECT 1 FROM processos x WHERE x.id::text = n -> 'data' ->> 'processoVinculadoId');
  IF v_n > 0 THEN RAISE EXCEPTION '% links do COMPLY apontam para processo inexistente', v_n; END IF;

  -- Nenhum cargo novo veio com a carga
  IF EXISTS (SELECT 1 FROM processos_cargos WHERE nome ILIKE '%comply%') THEN
    RAISE EXCEPTION 'A carga do COMPLY criou cargo';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
