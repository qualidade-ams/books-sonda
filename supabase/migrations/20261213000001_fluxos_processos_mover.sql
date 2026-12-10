-- =====================================================================
-- Fluxos de Processos: mover processo entre pastas
--
-- A pasta organiza a árvore e não faz parte da versão: o processo muda de
-- pasta em qualquer status, inclusive publicado, sem mudar versão nem o
-- retrato publicado (o link público já mostra a pasta atual). Entra no fim
-- da pasta de destino. Por isso "Descartar versão" deixa de devolver a
-- pasta antiga.
--
-- Teste: supabase/tests/fluxos_processos_mover.test.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.processo_mover(p_processo_id UUID, p_grupo_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_atual UUID;
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para mover o processo.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT grupo_id INTO v_atual FROM processos WHERE id = p_processo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Processo não encontrado.' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM processos_grupos WHERE id = p_grupo_id) THEN
    RAISE EXCEPTION 'Pasta não encontrada.' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_atual = p_grupo_id THEN
    RETURN;
  END IF;

  -- Publicado não muda pelo UPDATE comum (processos_proteger); a pasta não faz parte da versão
  PERFORM set_config('app.mudando_status', 'sim', true);
  UPDATE processos
     SET grupo_id = p_grupo_id,
         ordem = (SELECT COALESCE(max(ordem) + 1, 0) FROM processos WHERE grupo_id = p_grupo_id)
   WHERE id = p_processo_id;
  PERFORM set_config('app.mudando_status', '', true);
END;
$$;

REVOKE ALL ON FUNCTION public.processo_mover(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.processo_mover(UUID, UUID) TO authenticated, service_role;

-- p_acao: enviar_revisao (rascunho → em_revisao), devolver (em_revisao → rascunho),
--   publicar (rascunho ou em_revisao → publicado, guarda o retrato) e nova_versao
--   (publicado → rascunho na versão seguinte: 1.0 → 1.1). descartar_versao (rascunho ou
--   em_revisao → publicado): apaga a versão em elaboração e volta o processo para a última
--   versão publicada, com os dados, o fluxo e o mapa do retrato dela. A pasta fica onde
--   está: ela organiza a árvore e não faz parte da versão (processo_mover).
-- p_observacao: nula = texto padrão da ação.
CREATE OR REPLACE FUNCTION public.processo_mudar_status(p_processo_id UUID, p_acao TEXT, p_observacao TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_p processos%ROWTYPE;
  v_de TEXT[];
  v_para TEXT;
  v_padrao TEXT;
  v_versao TEXT;
  v_obs TEXT;
  v_anterior processos_versoes%ROWTYPE;
  v_c JSONB;
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para alterar o status do processo.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  CASE p_acao
    WHEN 'enviar_revisao' THEN v_de := ARRAY['rascunho'];               v_para := 'em_revisao'; v_padrao := 'Enviado para revisão';
    WHEN 'devolver'       THEN v_de := ARRAY['em_revisao'];             v_para := 'rascunho';   v_padrao := 'Devolvido para ajustes';
    WHEN 'publicar'       THEN v_de := ARRAY['rascunho', 'em_revisao']; v_para := 'publicado';  v_padrao := 'Publicado';
    WHEN 'nova_versao'    THEN v_de := ARRAY['publicado'];              v_para := 'rascunho';   v_padrao := 'Nova versão em elaboração';
    WHEN 'descartar_versao' THEN v_de := ARRAY['rascunho', 'em_revisao']; v_para := 'publicado';  v_padrao := '';
    ELSE RAISE EXCEPTION 'Ação desconhecida: %', p_acao USING ERRCODE = 'invalid_parameter_value';
  END CASE;

  SELECT * INTO v_p FROM processos WHERE id = p_processo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Processo não encontrado.' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT (v_p.status = ANY (v_de)) THEN
    RAISE EXCEPTION 'O processo está em "%" e esta ação vale só para "%".', v_p.status, array_to_string(v_de, '" ou "')
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_acao = 'descartar_versao' THEN
    SELECT * INTO v_anterior FROM processos_versoes
     WHERE processo_id = p_processo_id AND status = 'publicado' AND conteudo IS NOT NULL
       AND versao <> v_p.versao
     ORDER BY split_part(versao, '.', 1)::int DESC, split_part(versao, '.', 2)::int DESC
     LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Não há versão publicada para voltar. Para desistir de um processo novo, exclua-o.'
        USING ERRCODE = 'check_violation';
    END IF;
    v_c := v_anterior.conteudo;

    PERFORM set_config('app.mudando_status', 'sim', true);
    UPDATE processos
       SET status = 'publicado',
           versao = v_anterior.versao,
           codigo = v_c ->> 'codigo',
           nome = v_c ->> 'nome',
           dono_cargo_id = (SELECT c.id FROM processos_cargos c WHERE c.id = (v_c ->> 'dono_cargo_id')::uuid),
           objetivo = COALESCE(v_c ->> 'objetivo', ''),
           escopo = COALESCE(v_c ->> 'escopo', ''),
           gatilho = COALESCE(v_c ->> 'gatilho', ''),
           indicadores = COALESCE(ARRAY(SELECT jsonb_array_elements_text(v_c -> 'indicadores')), '{}'),
           regras = COALESCE(ARRAY(SELECT jsonb_array_elements_text(v_c -> 'regras')), '{}'),
           fluxo = COALESCE(v_c -> 'fluxo', '{"nodes": [], "edges": []}'::jsonb),
           mapa_mental = NULLIF(v_c -> 'mapa_mental', 'null'::jsonb)
     WHERE id = p_processo_id;
    PERFORM set_config('app.mudando_status', '', true);

    DELETE FROM processos_versoes WHERE processo_id = p_processo_id AND versao = v_p.versao;
    RETURN;
  END IF;

  v_obs := COALESCE(NULLIF(trim(p_observacao), ''), v_padrao);
  v_versao := CASE WHEN p_acao = 'nova_versao'
                   THEN split_part(v_p.versao, '.', 1) || '.' || (split_part(v_p.versao, '.', 2)::int + 1)
                   ELSE v_p.versao END;

  PERFORM set_config('app.mudando_status', 'sim', true);
  UPDATE processos SET status = v_para, versao = v_versao WHERE id = p_processo_id;
  PERFORM set_config('app.mudando_status', '', true);

  IF p_acao = 'nova_versao' THEN
    INSERT INTO processos_versoes (processo_id, versao, status, observacao, autor_id)
    VALUES (p_processo_id, v_versao, v_para, v_obs, (SELECT auth.uid()));
  ELSE
    UPDATE processos_versoes
       SET status = v_para,
           observacao = v_obs,
           autor_id = (SELECT auth.uid()),
           data = NOW(),
           conteudo = CASE WHEN p_acao = 'publicar' THEN jsonb_build_object(
             'codigo', v_p.codigo, 'nome', v_p.nome, 'grupo_id', v_p.grupo_id,
             'dono_cargo_id', v_p.dono_cargo_id, 'objetivo', v_p.objetivo, 'escopo', v_p.escopo,
             'gatilho', v_p.gatilho, 'indicadores', to_jsonb(v_p.indicadores),
             'regras', to_jsonb(v_p.regras), 'fluxo', v_p.fluxo, 'mapa_mental', v_p.mapa_mental)
           ELSE conteudo END
     WHERE processo_id = p_processo_id AND versao = v_versao;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.processo_mudar_status(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.processo_mudar_status(UUID, TEXT, TEXT) TO authenticated, service_role;
