-- =====================================================================
-- Comparação Legado x Novo: justificativa da área para o mês Divergente
--
-- Quando a rotina não reconhece o motivo da diferença de um mês, a área explica
-- na tela. A justificativa guarda os números do mês naquele momento (copiados de
-- bancos_horas_comparacao_meses). A rotina do sync-api trata o mês como Explicada
-- enquanto os números forem os mesmos (justificativaVale, comparacao.ts); se a
-- diferença mudar, o mês volta a Divergente até a área explicar de novo.
--
--   bancos_horas_comparacao_justificativas   uma por empresa e mês
--   justificar_mes_comparacao                gravar, trocar o texto ou remover (texto nulo)
--
-- A tabela é só de leitura para a tela; quem grava é a função. Fica fora de
-- bancos_horas_comparacao_meses porque a rotina regrava os meses a cada cálculo.
-- =====================================================================

CREATE TABLE IF NOT EXISTS bancos_horas_comparacao_justificativas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
  ano SMALLINT NOT NULL,
  mes SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
  texto TEXT NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 1000),
  -- Medidas do mês quando a justificativa foi escrita (legado e novo da comparação)
  legado JSONB NOT NULL,
  novo JSONB NOT NULL,
  justificada_por UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  justificada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bancos_horas_comparacao_justificativas_mes_uk UNIQUE (empresa_id, ano, mes)
);

DROP TRIGGER IF EXISTS trg_bancos_horas_comparacao_justificativas_auditoria
  ON bancos_horas_comparacao_justificativas;
CREATE TRIGGER trg_bancos_horas_comparacao_justificativas_auditoria
  AFTER INSERT OR UPDATE OR DELETE ON bancos_horas_comparacao_justificativas
  FOR EACH ROW EXECUTE FUNCTION registrar_auditoria('id');

ALTER TABLE bancos_horas_comparacao_justificativas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bancos_horas_comparacao_justificativas_select" ON bancos_horas_comparacao_justificativas;
DROP POLICY IF EXISTS "bancos_horas_comparacao_justificativas_insert" ON bancos_horas_comparacao_justificativas;
DROP POLICY IF EXISTS "bancos_horas_comparacao_justificativas_update" ON bancos_horas_comparacao_justificativas;
DROP POLICY IF EXISTS "bancos_horas_comparacao_justificativas_delete" ON bancos_horas_comparacao_justificativas;
-- Escrita só pela função justificar_mes_comparacao (sem política de INSERT/UPDATE/DELETE)
CREATE POLICY "bancos_horas_comparacao_justificativas_select" ON bancos_horas_comparacao_justificativas
  FOR SELECT TO authenticated
  USING (has_screen_permission('bancos_horas_comparacao'::text, 'view'::text));

-- Grava (ou troca o texto) da justificativa do mês; p_texto nulo remove
CREATE OR REPLACE FUNCTION public.justificar_mes_comparacao(
  p_empresa_id UUID,
  p_ano INTEGER,
  p_mes INTEGER,
  p_texto TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_texto TEXT := trim(p_texto);
  v_mes bancos_horas_comparacao_meses%ROWTYPE;
  v_existe BOOLEAN;
BEGIN
  IF NOT has_screen_permission('bancos_horas_comparacao'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para justificar a comparação.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM bancos_horas_comparacao_justificativas
     WHERE empresa_id = p_empresa_id AND ano = p_ano AND mes = p_mes
  ) INTO v_existe;

  IF p_texto IS NULL THEN
    IF NOT v_existe THEN
      RAISE EXCEPTION 'O mês não tem justificativa para remover.';
    END IF;
    DELETE FROM bancos_horas_comparacao_justificativas
     WHERE empresa_id = p_empresa_id AND ano = p_ano AND mes = p_mes;
    RETURN;
  END IF;

  IF v_texto = '' THEN
    RAISE EXCEPTION 'Informe a justificativa.';
  END IF;

  SELECT * INTO v_mes FROM bancos_horas_comparacao_meses
   WHERE empresa_id = p_empresa_id AND ano = p_ano AND mes = p_mes;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mês fora da comparação da empresa.';
  END IF;
  -- Mês Divergente, ou já explicado por esta justificativa (troca do texto)
  IF v_mes.situacao <> 'divergente' AND NOT v_existe THEN
    RAISE EXCEPTION 'Só mês com diferença sem explicação recebe justificativa.';
  END IF;

  INSERT INTO bancos_horas_comparacao_justificativas
    (empresa_id, ano, mes, texto, legado, novo, justificada_por, justificada_em)
  VALUES
    (p_empresa_id, p_ano, p_mes, v_texto, v_mes.legado, v_mes.novo, (SELECT auth.uid()), NOW())
  ON CONFLICT (empresa_id, ano, mes) DO UPDATE
     SET texto = EXCLUDED.texto,
         legado = EXCLUDED.legado,
         novo = EXCLUDED.novo,
         justificada_por = EXCLUDED.justificada_por,
         justificada_em = EXCLUDED.justificada_em;
END;
$$;

REVOKE ALL ON FUNCTION public.justificar_mes_comparacao(UUID, INTEGER, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.justificar_mes_comparacao(UUID, INTEGER, INTEGER, TEXT) TO authenticated, service_role;
