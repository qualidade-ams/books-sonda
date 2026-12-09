-- =====================================================================
-- Fluxos de Processos: publicar direto do rascunho
--
-- Não há mais aprovador: quem edita revisa e publica. "publicar" passa a
-- valer a partir do rascunho (e continua valendo para o que já está em
-- revisão). O resto do ciclo não muda. Texto padrão: "Publicado".
--
-- Teste: supabase/tests/fluxos_processos_publicar_direto.test.sql
-- =====================================================================

-- p_acao: enviar_revisao (rascunho → em_revisao), devolver (em_revisao → rascunho),
--   publicar (rascunho ou em_revisao → publicado, guarda o retrato) e nova_versao
--   (publicado → rascunho na versão seguinte: 1.0 → 1.1).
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
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para alterar o status do processo.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  CASE p_acao
    WHEN 'enviar_revisao' THEN v_de := ARRAY['rascunho'];               v_para := 'em_revisao'; v_padrao := 'Enviado para revisão';
    WHEN 'devolver'       THEN v_de := ARRAY['em_revisao'];             v_para := 'rascunho';   v_padrao := 'Devolvido para ajustes';
    WHEN 'publicar'       THEN v_de := ARRAY['rascunho', 'em_revisao']; v_para := 'publicado';  v_padrao := 'Publicado';
    WHEN 'nova_versao'    THEN v_de := ARRAY['publicado'];              v_para := 'rascunho';   v_padrao := 'Nova versão em elaboração';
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
