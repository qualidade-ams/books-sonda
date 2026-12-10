-- =====================================================================
-- Fluxos de Processos: ordem dos processos dentro da pasta
--
-- Grava a ordem dos processos de uma pasta na ordem da lista recebida: a
-- tela usa para a ordem alfabética e para arrastar um processo para antes
-- de outro. Como a pasta, a ordem organiza a árvore e não faz parte da
-- versão: vale também para o publicado, sem mudar versão nem retrato. A
-- lista precisa ter exatamente os processos da pasta (protege contra tela
-- desatualizada).
--
-- Teste: supabase/tests/fluxos_processos_reordenar.test.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.processos_reordenar(p_grupo_id UUID, p_ids UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para ordenar os processos.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1 FROM processos WHERE grupo_id = p_grupo_id FOR UPDATE;
  IF COALESCE(array_length(p_ids, 1), 0) <> (SELECT count(DISTINCT x) FROM unnest(p_ids) x)
     OR (SELECT array_agg(id ORDER BY id) FROM processos WHERE grupo_id = p_grupo_id)
        IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(p_ids) x) THEN
    RAISE EXCEPTION 'A pasta mudou enquanto você ordenava. Recarregue e tente de novo.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Publicado não muda pelo UPDATE comum (processos_proteger); a ordem não faz parte da versão
  PERFORM set_config('app.mudando_status', 'sim', true);
  UPDATE processos p
     SET ordem = o.posicao - 1
    FROM unnest(p_ids) WITH ORDINALITY AS o(id, posicao)
   WHERE p.id = o.id AND p.ordem IS DISTINCT FROM o.posicao - 1;
  PERFORM set_config('app.mudando_status', '', true);
END;
$$;

REVOKE ALL ON FUNCTION public.processos_reordenar(UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.processos_reordenar(UUID, UUID[]) TO authenticated, service_role;
