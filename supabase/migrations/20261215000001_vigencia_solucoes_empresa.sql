-- =====================================================================
-- Vigência das soluções contratadas pela empresa (decisão de 14/12/2026)
--
-- O cliente assina uma solução, depois cancela; a solução foi usada para criar o
-- banco na época e o registro precisa ficar. Por isso empresas_solucoes passa a
-- guardar períodos:
--   data_inicio          desde quando a solução é contratada
--   data_cancelamento    primeiro dia sem a solução; nulo = aberta (contratada hoje)
--   motivo_cancelamento  opcional, só em período encerrado
--
-- Desmarcar o produto na tela atual encerra o período (antes apagava a linha);
-- marcar de novo reabre o período encerrado no mesmo dia (a tela atual regrava os
-- produtos) ou abre um período novo. A tela nova mostra só as soluções abertas e
-- corrige data e motivo do cancelamento.
--
-- Regras: um só período aberto por solução; períodos não se sobrepõem;
-- cancelamento não é futuro nem anterior ao início. Tem AMS / Em projeto da
-- empresa só mexem nos períodos abertos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colunas do período
-- ---------------------------------------------------------------------

ALTER TABLE empresas_solucoes ADD COLUMN IF NOT EXISTS data_inicio DATE;
ALTER TABLE empresas_solucoes ADD COLUMN IF NOT EXISTS data_cancelamento DATE;
ALTER TABLE empresas_solucoes ADD COLUMN IF NOT EXISTS motivo_cancelamento TEXT;

-- Linhas que já existem: início na vigência do contrato da empresa; sem ela, no
-- dia em que a linha nasceu (horário de Brasília)
DO $$
BEGIN
  PERFORM set_config('app.origem', 'carga', true);
  UPDATE empresas_solucoes es
     SET data_inicio = COALESCE(e.vigencia_inicio, (es.created_at AT TIME ZONE 'America/Sao_Paulo')::date)
    FROM empresas e
   WHERE e.id = es.empresa_id
     AND es.data_inicio IS NULL;
  PERFORM set_config('app.origem', '', true);
END $$;

ALTER TABLE empresas_solucoes ALTER COLUMN data_inicio SET DEFAULT ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE empresas_solucoes ALTER COLUMN data_inicio SET NOT NULL;

ALTER TABLE empresas_solucoes DROP CONSTRAINT IF EXISTS empresas_solucoes_periodo_ck;
ALTER TABLE empresas_solucoes ADD CONSTRAINT empresas_solucoes_periodo_ck
  CHECK (data_cancelamento IS NULL OR data_cancelamento >= data_inicio);

ALTER TABLE empresas_solucoes DROP CONSTRAINT IF EXISTS empresas_solucoes_motivo_ck;
ALTER TABLE empresas_solucoes ADD CONSTRAINT empresas_solucoes_motivo_ck
  CHECK (motivo_cancelamento IS NULL
         OR (data_cancelamento IS NOT NULL AND length(motivo_cancelamento) <= 200));

-- Uma linha por solução vira um período aberto por solução
ALTER TABLE empresas_solucoes DROP CONSTRAINT IF EXISTS empresas_solucoes_uq;
CREATE UNIQUE INDEX IF NOT EXISTS empresas_solucoes_aberta_uq
  ON empresas_solucoes (empresa_id, solucao_id) WHERE data_cancelamento IS NULL;
CREATE INDEX IF NOT EXISTS empresas_solucoes_empresa_idx ON empresas_solucoes (empresa_id);

-- ---------------------------------------------------------------------
-- 2. Períodos sem sobreposição e cancelamento que não é futuro
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validar_periodo_solucao()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_codigo TEXT;
BEGIN
  IF NEW.data_cancelamento < NEW.data_inicio THEN
    RAISE EXCEPTION 'A data de cancelamento (%) não pode ser anterior ao início (%).',
      to_char(NEW.data_cancelamento, 'DD/MM/YYYY'), to_char(NEW.data_inicio, 'DD/MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;

  -- Cancelamento futuro não é registrado (só o período de início futuro cancelado
  -- antes de começar, que fica vazio)
  IF NEW.data_cancelamento IS NOT NULL
     AND NEW.data_cancelamento > v_hoje
     AND NEW.data_cancelamento > NEW.data_inicio
     AND (TG_OP = 'INSERT' OR NEW.data_cancelamento IS DISTINCT FROM OLD.data_cancelamento) THEN
    RAISE EXCEPTION 'A data de cancelamento (%) não pode ser futura.', to_char(NEW.data_cancelamento, 'DD/MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM empresas_solucoes o
     WHERE o.empresa_id = NEW.empresa_id
       AND o.solucao_id = NEW.solucao_id
       AND o.id <> NEW.id
       AND daterange(o.data_inicio, o.data_cancelamento, '[)')
           && daterange(NEW.data_inicio, NEW.data_cancelamento, '[)')
  ) THEN
    SELECT codigo INTO v_codigo FROM solucoes WHERE id = NEW.solucao_id;
    RAISE EXCEPTION 'O período de % se sobrepõe a outro período da mesma solução. Ajuste as datas.', v_codigo
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_empresas_solucoes_periodo ON empresas_solucoes;
CREATE TRIGGER trg_empresas_solucoes_periodo
  BEFORE INSERT OR UPDATE OF data_inicio, data_cancelamento, empresa_id, solucao_id ON empresas_solucoes
  FOR EACH ROW EXECUTE FUNCTION validar_periodo_solucao();

-- ---------------------------------------------------------------------
-- 3. Sincronização com a tela atual: encerra e abre períodos
-- ---------------------------------------------------------------------

-- COMEX → COMEX; FISCAL ou GALLERY → FISCAIS. Só mexe em COMEX e FISCAIS, as
-- soluções que a tela atual conhece.
CREATE OR REPLACE FUNCTION public.sinc_empresa_produtos(p_empresa_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_solucao UUID;
  v_reaberto UUID;
BEGIN
  -- Empresa excluída no legado ou ainda não sincronizada: nada a fazer
  IF NOT EXISTS (SELECT 1 FROM empresas_clientes WHERE id = p_empresa_id)
     OR NOT EXISTS (SELECT 1 FROM empresas WHERE id = p_empresa_id) THEN
    RETURN;
  END IF;

  -- Encerra hoje o período aberto da solução que nenhum produto da tela atual
  -- leva mais (tirar GALLERY com FISCAL ainda contratado mantém FISCAIS). Período
  -- que ainda não começou fica vazio (cancelado no próprio início).
  UPDATE empresas_solucoes es
     SET data_cancelamento = GREATEST(v_hoje, es.data_inicio)
    FROM solucoes s
   WHERE es.empresa_id = p_empresa_id
     AND s.id = es.solucao_id
     AND s.codigo IN ('COMEX', 'FISCAIS')
     AND es.data_cancelamento IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM empresa_produtos lp
        WHERE lp.empresa_id = p_empresa_id
          AND CASE upper(lp.produto) WHEN 'COMEX' THEN 'COMEX' ELSE 'FISCAIS' END = s.codigo
     );

  -- Solução marcada sem período aberto
  FOR v_solucao IN
    SELECT DISTINCT s.id
      FROM empresa_produtos lp
      JOIN solucoes s ON s.codigo = CASE upper(lp.produto) WHEN 'COMEX' THEN 'COMEX' ELSE 'FISCAIS' END
     WHERE lp.empresa_id = p_empresa_id
       AND NOT EXISTS (SELECT 1 FROM empresas_solucoes es
                        WHERE es.empresa_id = p_empresa_id
                          AND es.solucao_id = s.id
                          AND es.data_cancelamento IS NULL)
  LOOP
    -- Encerrado hoje (desmarcou e marcou, ou a tela atual regravou os produtos):
    -- o mesmo período volta, com o AMS e o projeto que tinha
    SELECT id INTO v_reaberto
      FROM empresas_solucoes
     WHERE empresa_id = p_empresa_id
       AND solucao_id = v_solucao
       AND data_cancelamento >= v_hoje
     ORDER BY data_inicio DESC
     LIMIT 1;

    IF v_reaberto IS NOT NULL THEN
      UPDATE empresas_solucoes
         SET data_cancelamento = NULL, motivo_cancelamento = NULL
       WHERE id = v_reaberto;
    ELSE
      -- Período novo com o Tem AMS da empresa. O primeiro começa na vigência do
      -- contrato; uma recontratação, hoje.
      INSERT INTO empresas_solucoes (empresa_id, solucao_id, tem_ams, em_projeto, data_inicio)
      SELECT p_empresa_id, v_solucao, e.tem_ams, FALSE,
             CASE WHEN EXISTS (SELECT 1 FROM empresas_solucoes
                                WHERE empresa_id = p_empresa_id AND solucao_id = v_solucao)
                  THEN v_hoje
                  ELSE COALESCE(e.vigencia_inicio, v_hoje)
             END
        FROM empresas e
       WHERE e.id = p_empresa_id;
    END IF;
  END LOOP;
END;
$$;

-- Tem AMS e Em projeto da empresa (espelho da tela atual) valem para as soluções
-- contratadas hoje; o período encerrado fica como estava.
CREATE OR REPLACE FUNCTION public.sinc_solucoes_da_empresa()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.tem_ams IS DISTINCT FROM OLD.tem_ams THEN
    UPDATE empresas_solucoes SET tem_ams = NEW.tem_ams
     WHERE empresa_id = NEW.id AND data_cancelamento IS NULL AND tem_ams IS DISTINCT FROM NEW.tem_ams;
  END IF;
  IF OLD.em_projeto AND NOT NEW.em_projeto THEN
    UPDATE empresas_solucoes SET em_projeto = FALSE, justificativa_projeto = NULL
     WHERE empresa_id = NEW.id AND data_cancelamento IS NULL
       AND (em_projeto OR justificativa_projeto IS NOT NULL);
  END IF;
  RETURN NULL;
END;
$$;

-- Funções internas: só os gatilhos e a sincronização chamam
REVOKE EXECUTE ON FUNCTION
  public.validar_periodo_solucao(),
  public.sinc_empresa_produtos(UUID),
  public.sinc_solucoes_da_empresa()
FROM PUBLIC, anon, authenticated;
