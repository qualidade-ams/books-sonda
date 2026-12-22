-- =====================================================================
-- Excluir banco de horas cadastrado por engano (tela Empresas → Bancos)
--
-- Caso de origem (22/12/2026): na MOSAIC, o banco "COMEX EXPO" foi
-- cadastrado errado e inativado; não havia como tirá-lo da tela.
--
-- Regra: só sai o banco inativo e sem histórico (fechamento, reajuste,
-- observação, requerimento, retroativo ou Book). Com histórico, ele fica
-- inativo: as FKs dessas tabelas são RESTRICT de propósito. Escopo,
-- baseline e repasse são a configuração do próprio banco e saem junto.
--
-- O motivo vai para a auditoria por app.motivo.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.bancos_horas_excluir(p_banco_id UUID, p_motivo TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_motivo TEXT;
  v_banco RECORD;
BEGIN
  IF NOT pode_editar_bancos_horas() THEN
    RAISE EXCEPTION 'Sem permissão para alterar os bancos de horas.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_motivo := exigir_motivo(p_motivo);

  SELECT id, nome, ativo INTO v_banco FROM bancos_horas WHERE id = p_banco_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Banco não encontrado.';
  END IF;
  IF v_banco.ativo THEN
    RAISE EXCEPTION 'Inative o banco "%" antes de excluir.', v_banco.nome
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (SELECT 1 FROM bancos_horas_fechamentos WHERE banco_id = p_banco_id)
     OR EXISTS (SELECT 1 FROM bancos_horas_reajustes WHERE banco_id = p_banco_id)
     OR EXISTS (SELECT 1 FROM bancos_horas_observacoes WHERE banco_id = p_banco_id)
     OR EXISTS (SELECT 1 FROM requerimentos_bancos WHERE banco_id = p_banco_id)
     OR EXISTS (SELECT 1 FROM bancos_horas_retroativos WHERE banco_id = p_banco_id)
     OR EXISTS (SELECT 1 FROM books_consumo_bancos WHERE banco_id = p_banco_id) THEN
    RAISE EXCEPTION 'O banco "%" já tem histórico (fechamentos, reajustes, requerimentos ou Books) e não pode ser excluído: mantenha-o inativo.', v_banco.nome
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM set_config('app.motivo', v_motivo, true);
  DELETE FROM bancos_horas_escopo WHERE banco_id = p_banco_id;
  DELETE FROM bancos_horas_baseline WHERE banco_id = p_banco_id;
  DELETE FROM bancos_horas_repasse WHERE banco_id = p_banco_id;
  DELETE FROM bancos_horas WHERE id = p_banco_id;
  PERFORM set_config('app.motivo', '', true);
END;
$$;

COMMENT ON FUNCTION public.bancos_horas_excluir(UUID, TEXT) IS
  'Exclui um banco inativo e sem histórico (cadastrado por engano), com motivo; escopo, baseline e repasse saem junto.';

REVOKE ALL ON FUNCTION public.bancos_horas_excluir(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bancos_horas_excluir(UUID, TEXT) TO authenticated, service_role;
