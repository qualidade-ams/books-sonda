-- =====================================================================
-- Excluir vigência de baseline ou de repasse (tela Empresas → banco → Gerenciar)
--
-- Caso de origem (15/12/2026): na REPSOL, o banco Fiscal ficou com duas
-- vigências de baseline de 48:00 (12/2024 a 11/2025 e 12/2025 em diante),
-- a segunda lançada por engano, e não havia como apagá-la.
--
-- Decisão do usuário (15/12/2026): lixeira em cada vigência, com motivo.
-- Os meses da vigência excluída passam para a anterior; se ela for a
-- primeira, para a seguinte (que passa a começar no início do banco). A
-- última que sobrou não sai: o banco precisa de uma vigência de cada tipo.
--
-- Mês fechado continua com o resultado congelado até a retificação (D-11).
-- O motivo vai para a auditoria por app.motivo.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.bancos_horas_excluir_vigencia(
  p_vigencia_id UUID, p_tipo TEXT, p_motivo TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_motivo TEXT;
  v_atual RECORD;
  v_anterior RECORD;
  v_seguinte RECORD;
  v_tem_anterior BOOLEAN;
  v_tem_seguinte BOOLEAN;
BEGIN
  IF NOT pode_editar_bancos_horas() THEN
    RAISE EXCEPTION 'Sem permissão para alterar os bancos de horas.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_tipo NOT IN ('baseline', 'repasse') THEN
    RAISE EXCEPTION 'Tipo de vigência desconhecido: %.', p_tipo;
  END IF;
  v_motivo := exigir_motivo(p_motivo);

  -- Vigência, banco e vizinhas, travados até o fim da transação
  IF p_tipo = 'baseline' THEN
    SELECT id, banco_id, data_inicio, data_fim INTO v_atual
      FROM bancos_horas_baseline WHERE id = p_vigencia_id FOR UPDATE;
  ELSE
    SELECT id, banco_id, data_inicio, data_fim INTO v_atual
      FROM bancos_horas_repasse WHERE id = p_vigencia_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vigência não encontrada.';
  END IF;
  PERFORM 1 FROM bancos_horas WHERE id = v_atual.banco_id FOR UPDATE;

  IF p_tipo = 'baseline' THEN
    SELECT id INTO v_anterior FROM bancos_horas_baseline
     WHERE banco_id = v_atual.banco_id AND data_inicio < v_atual.data_inicio
     ORDER BY data_inicio DESC LIMIT 1 FOR UPDATE;
    v_tem_anterior := FOUND;
    SELECT id INTO v_seguinte FROM bancos_horas_baseline
     WHERE banco_id = v_atual.banco_id AND data_inicio > v_atual.data_inicio
     ORDER BY data_inicio LIMIT 1 FOR UPDATE;
    v_tem_seguinte := FOUND;
  ELSE
    SELECT id INTO v_anterior FROM bancos_horas_repasse
     WHERE banco_id = v_atual.banco_id AND data_inicio < v_atual.data_inicio
     ORDER BY data_inicio DESC LIMIT 1 FOR UPDATE;
    v_tem_anterior := FOUND;
    SELECT id INTO v_seguinte FROM bancos_horas_repasse
     WHERE banco_id = v_atual.banco_id AND data_inicio > v_atual.data_inicio
     ORDER BY data_inicio LIMIT 1 FOR UPDATE;
    v_tem_seguinte := FOUND;
  END IF;

  IF NOT v_tem_anterior AND NOT v_tem_seguinte THEN
    RAISE EXCEPTION 'O banco precisa de ao menos uma vigência de %: corrija esta em vez de excluir.', p_tipo;
  END IF;

  PERFORM set_config('app.motivo', v_motivo, true);

  -- Primeiro sai a vigência, depois a vizinha ocupa os meses dela (sem sobreposição)
  IF p_tipo = 'baseline' THEN
    DELETE FROM bancos_horas_baseline WHERE id = v_atual.id;
    IF v_tem_anterior THEN
      UPDATE bancos_horas_baseline SET data_fim = v_atual.data_fim WHERE id = v_anterior.id;
    ELSE
      UPDATE bancos_horas_baseline SET data_inicio = v_atual.data_inicio WHERE id = v_seguinte.id;
    END IF;
  ELSE
    DELETE FROM bancos_horas_repasse WHERE id = v_atual.id;
    IF v_tem_anterior THEN
      UPDATE bancos_horas_repasse SET data_fim = v_atual.data_fim WHERE id = v_anterior.id;
    ELSE
      UPDATE bancos_horas_repasse SET data_inicio = v_atual.data_inicio WHERE id = v_seguinte.id;
    END IF;
  END IF;

  PERFORM set_config('app.motivo', '', true);
END;
$$;

COMMENT ON FUNCTION public.bancos_horas_excluir_vigencia(UUID, TEXT, TEXT) IS
  'Exclui uma vigência de baseline ou repasse, com motivo; os meses dela passam para a anterior (ou, se for a primeira, para a seguinte). A última que sobrou não sai.';

REVOKE ALL ON FUNCTION public.bancos_horas_excluir_vigencia(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bancos_horas_excluir_vigencia(UUID, TEXT, TEXT) TO authenticated, service_role;
