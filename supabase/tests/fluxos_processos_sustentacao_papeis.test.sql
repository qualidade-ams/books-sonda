-- =====================================================================
-- Teste da migration 20261211000001_fluxos_processos_sustentacao_papeis
--
-- As pastas Coordenador, Diretor e Gerente da árvore "Sonda - Sustentação" (sob "01.1 Processos - Sustentação")
-- ficaram vazias na carga do ARPO: no site elas são árvores de atribuições
-- do papel. Cada uma ganha um processo com o próprio nome, publicado na
-- 1.0, com o diagrama do site: a caixa do papel ligada aos grupos de
-- atividades e cada grupo às suas atividades.
--
-- Um único bloco DO. Se todas as verificações passarem, termina com o ERRO
-- proposital "TESTE OK — tudo revertido". Qualquer outra mensagem diz qual
-- verificação falhou.
-- =====================================================================
DO $teste$
DECLARE
  v_esperado record;
  v_p record;
  v_n int;
BEGIN
  FOR v_esperado IN
    SELECT * FROM (VALUES ('Coordenador', 67, 66), ('Diretor', 34, 33), ('Gerente', 49, 48)) AS t(nome, nos, arestas)
  LOOP
    SELECT count(*) INTO v_n
      FROM processos p JOIN processos_grupos g ON g.id = p.grupo_id
      JOIN processos_grupos r ON r.id = g.pai_id
     WHERE g.nome = v_esperado.nome AND r.nome = '01.1 Processos - Sustentação';
    IF v_n <> 1 THEN RAISE EXCEPTION 'Pasta % com % processos (esperado 1)', v_esperado.nome, v_n; END IF;

    SELECT p.* INTO v_p
      FROM processos p JOIN processos_grupos g ON g.id = p.grupo_id
      JOIN processos_grupos r ON r.id = g.pai_id
     WHERE g.nome = v_esperado.nome AND r.nome = '01.1 Processos - Sustentação';

    IF v_p.nome <> v_esperado.nome THEN RAISE EXCEPTION 'Processo da pasta % se chama %', v_esperado.nome, v_p.nome; END IF;
    IF v_p.status <> 'publicado' OR v_p.versao <> '1.0' THEN
      RAISE EXCEPTION '% em % %, esperado publicado 1.0', v_esperado.nome, v_p.status, v_p.versao;
    END IF;

    IF jsonb_array_length(v_p.fluxo -> 'nodes') <> v_esperado.nos THEN
      RAISE EXCEPTION '% com % caixas (esperado %)', v_esperado.nome, jsonb_array_length(v_p.fluxo -> 'nodes'), v_esperado.nos;
    END IF;
    IF jsonb_array_length(v_p.fluxo -> 'edges') <> v_esperado.arestas THEN
      RAISE EXCEPTION '% com % ligações (esperado %)', v_esperado.nome, jsonb_array_length(v_p.fluxo -> 'edges'), v_esperado.arestas;
    END IF;

    -- Árvore: só a caixa do papel fica sem entrada; as outras têm exatamente uma
    SELECT count(*) INTO v_n
      FROM jsonb_array_elements(v_p.fluxo -> 'nodes') n
     WHERE (SELECT count(*) FROM jsonb_array_elements(v_p.fluxo -> 'edges') e WHERE e ->> 'target' = n ->> 'id')
           <> CASE WHEN n -> 'data' ->> 'rotulo' = v_esperado.nome THEN 0 ELSE 1 END;
    IF v_n > 0 THEN RAISE EXCEPTION '% com % caixas fora da árvore', v_esperado.nome, v_n; END IF;

    SELECT count(*) INTO v_n
      FROM jsonb_array_elements(v_p.fluxo -> 'edges') e
     WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_p.fluxo -> 'nodes') n WHERE n ->> 'id' = e ->> 'source')
        OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_p.fluxo -> 'nodes') n WHERE n ->> 'id' = e ->> 'target');
    IF v_n > 0 THEN RAISE EXCEPTION '% com % ligações para caixa inexistente', v_esperado.nome, v_n; END IF;

    -- Nome de pessoa não entra (o site cita uma pessoa numa descrição do Gerente)
    IF v_p.fluxo::text ILIKE '%Jamille%' THEN RAISE EXCEPTION '% cita nome de pessoa', v_esperado.nome; END IF;

    SELECT count(*) INTO v_n
      FROM processos_versoes v
     WHERE v.processo_id = v_p.id AND v.versao = '1.0' AND v.status = 'publicado'
       AND v.conteudo -> 'fluxo' = v_p.fluxo;
    IF v_n <> 1 THEN RAISE EXCEPTION '% sem retrato da versão 1.0 com o fluxo', v_esperado.nome; END IF;
  END LOOP;

  -- Coordenador: o grupo "Atividades do fluxo Tecnico/Funcional" tem as 14 atividades
  SELECT count(*) INTO v_n
    FROM processos p, jsonb_array_elements(p.fluxo -> 'edges') e
    JOIN jsonb_array_elements(p.fluxo -> 'nodes') a ON a ->> 'id' = e ->> 'source'
   WHERE p.nome = 'Coordenador' AND a -> 'data' ->> 'rotulo' = 'Atividades do fluxo Tecnico/Funcional';
  IF v_n <> 14 THEN RAISE EXCEPTION 'Atividades do fluxo Tecnico/Funcional com % atividades (esperado 14)', v_n; END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END
$teste$;
