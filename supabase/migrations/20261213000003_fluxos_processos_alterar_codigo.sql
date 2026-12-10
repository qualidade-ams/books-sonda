-- =====================================================================
-- Fluxos de Processos: alterar o código do processo em qualquer status
--
-- O código identifica o processo (como a pasta e a ordem, organiza a
-- árvore) e não faz parte do conteúdo da versão: muda também no publicado,
-- sem nova versão. Para o link público e o "Descartar versão" mostrarem o
-- mesmo código, os retratos das versões do processo acompanham.
-- Vazio = sem código. O código continua único (processos_codigo_uq).
--
-- Teste: supabase/tests/fluxos_processos_alterar_codigo.test.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.processo_alterar_codigo(p_processo_id UUID, p_codigo TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_codigo TEXT := NULLIF(trim(COALESCE(p_codigo, '')), '');
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para alterar o código do processo.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM processos WHERE id = p_processo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Processo não encontrado.' USING ERRCODE = 'no_data_found';
  END IF;

  -- Publicado não muda pelo UPDATE comum (processos_proteger); o código não faz parte da versão
  PERFORM set_config('app.mudando_status', 'sim', true);
  UPDATE processos SET codigo = v_codigo
   WHERE id = p_processo_id AND codigo IS DISTINCT FROM v_codigo;
  UPDATE processos_versoes
     SET conteudo = jsonb_set(conteudo, '{codigo}', COALESCE(to_jsonb(v_codigo), 'null'::jsonb))
   WHERE processo_id = p_processo_id
     AND conteudo ? 'codigo'
     AND conteudo -> 'codigo' IS DISTINCT FROM COALESCE(to_jsonb(v_codigo), 'null'::jsonb);
  PERFORM set_config('app.mudando_status', '', true);
END;
$$;

REVOKE ALL ON FUNCTION public.processo_alterar_codigo(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.processo_alterar_codigo(UUID, TEXT) TO authenticated, service_role;
