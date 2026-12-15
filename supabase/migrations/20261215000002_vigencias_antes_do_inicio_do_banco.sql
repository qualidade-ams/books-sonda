-- =====================================================================
-- Vigências antes do início do banco (tela Empresas → banco → Gerenciar)
--
-- Caso de origem (15/12/2026): na REPSOL, o início dos dois bancos foi
-- mudado para 12/2024, mas as vigências de baseline e de repasse
-- continuaram começando em 12/2025. A tela não deixava mudar o primeiro mês
-- da primeira vigência, e a vigência nova não podia começar antes do banco.
--
-- Decisão do usuário (15/12/2026): mudar o primeiro mês da primeira
-- vigência muda também o início do banco. O limite continua sendo o início
-- da vigência do contrato da empresa (D-12, gatilho validar_banco_horas).
--
-- 1. Gatilho: quando o início do banco muda pelo app (inclusive no
--    formulário do banco), a primeira vigência de baseline e a de repasse
--    passam a começar nele. A sincronização e a carga ficam de fora.
-- 2. bancos_horas_editar_vigencia: a primeira vigência pode mudar o primeiro
--    mês; o banco acompanha (e, pelo gatilho, a primeira do outro tipo).
-- 3. bancos_horas_nova_vigencia: a vigência nova pode começar antes da mais
--    antiga. Vai até o mês anterior a ela, e o banco passa a começar no mês
--    escolhido, se for antes do início dele.
--
-- Mês fechado continua com o resultado congelado até a retificação (D-11).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. A primeira vigência acompanha o início do banco
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.alinhar_primeira_vigencia_ao_banco()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_origem TEXT := coalesce(nullif(current_setting('app.origem', true), ''), 'app');
  v_primeira RECORD;
BEGIN
  -- A sincronização do espelho e a carga cuidam das vigências por conta própria
  IF v_origem IN ('sincronizacao', 'carga')
     OR NEW.inicio_vigencia IS NOT DISTINCT FROM OLD.inicio_vigencia THEN
    RETURN NULL;
  END IF;

  SELECT id, data_inicio, data_fim INTO v_primeira
    FROM bancos_horas_baseline WHERE banco_id = NEW.id ORDER BY data_inicio LIMIT 1;
  IF FOUND AND v_primeira.data_inicio <> NEW.inicio_vigencia THEN
    IF v_primeira.data_fim IS NOT NULL AND v_primeira.data_fim < NEW.inicio_vigencia THEN
      RAISE EXCEPTION 'A primeira vigência de baseline termina em %, antes do novo início do banco (%). Corrija as vigências antes.',
        to_char(v_primeira.data_fim, 'MM/YYYY'), to_char(NEW.inicio_vigencia, 'MM/YYYY')
        USING ERRCODE = 'check_violation';
    END IF;
    UPDATE bancos_horas_baseline SET data_inicio = NEW.inicio_vigencia WHERE id = v_primeira.id;
  END IF;

  SELECT id, data_inicio, data_fim INTO v_primeira
    FROM bancos_horas_repasse WHERE banco_id = NEW.id ORDER BY data_inicio LIMIT 1;
  IF FOUND AND v_primeira.data_inicio <> NEW.inicio_vigencia THEN
    IF v_primeira.data_fim IS NOT NULL AND v_primeira.data_fim < NEW.inicio_vigencia THEN
      RAISE EXCEPTION 'A primeira vigência de repasse termina em %, antes do novo início do banco (%). Corrija as vigências antes.',
        to_char(v_primeira.data_fim, 'MM/YYYY'), to_char(NEW.inicio_vigencia, 'MM/YYYY')
        USING ERRCODE = 'check_violation';
    END IF;
    UPDATE bancos_horas_repasse SET data_inicio = NEW.inicio_vigencia WHERE id = v_primeira.id;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_bancos_horas_alinhar_primeira_vigencia ON bancos_horas;
CREATE TRIGGER trg_bancos_horas_alinhar_primeira_vigencia
  AFTER UPDATE OF inicio_vigencia ON bancos_horas
  FOR EACH ROW EXECUTE FUNCTION alinhar_primeira_vigencia_ao_banco();

COMMENT ON FUNCTION public.alinhar_primeira_vigencia_ao_banco() IS
  'Início do banco mudado pelo app: a primeira vigência de baseline e a de repasse passam a começar nele.';

REVOKE ALL ON FUNCTION public.alinhar_primeira_vigencia_ao_banco() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Editar vigência: a primeira pode mudar o primeiro mês (o banco acompanha)
--    Igual à 20261105000002, exceto a trava da primeira e o passo 4.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.bancos_horas_editar_vigencia(
  p_vigencia_id UUID, p_tipo TEXT, p_inicio DATE, p_ate DATE, p_valores JSONB, p_motivo TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_motivo TEXT;
  v_valores JSONB := coalesce(p_valores, '{}'::jsonb);
  v_fim DATE;
  v_atual RECORD;
  v_inicio_banco DATE;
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
  IF p_inicio IS NULL OR extract(day FROM p_inicio) <> 1 THEN
    RAISE EXCEPTION 'A vigência começa no dia 1 do mês.';
  END IF;
  IF p_ate IS NOT NULL AND extract(day FROM p_ate) <> 1 THEN
    RAISE EXCEPTION 'Informe o último mês da vigência.';
  END IF;
  v_fim := CASE WHEN p_ate IS NULL THEN NULL
                ELSE (p_ate + INTERVAL '1 month' - INTERVAL '1 day')::date END;
  IF v_fim IS NOT NULL AND v_fim < p_inicio THEN
    RAISE EXCEPTION 'O último mês da vigência é antes do primeiro.';
  END IF;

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
  SELECT inicio_vigencia INTO v_inicio_banco FROM bancos_horas WHERE id = v_atual.banco_id FOR UPDATE;

  IF p_tipo = 'baseline' THEN
    SELECT id, data_inicio, data_fim INTO v_anterior FROM bancos_horas_baseline
     WHERE banco_id = v_atual.banco_id AND data_inicio < v_atual.data_inicio
     ORDER BY data_inicio DESC LIMIT 1 FOR UPDATE;
    v_tem_anterior := FOUND;
    SELECT id, data_inicio, data_fim INTO v_seguinte FROM bancos_horas_baseline
     WHERE banco_id = v_atual.banco_id AND data_inicio > v_atual.data_inicio
     ORDER BY data_inicio LIMIT 1 FOR UPDATE;
    v_tem_seguinte := FOUND;
  ELSE
    SELECT id, data_inicio, data_fim INTO v_anterior FROM bancos_horas_repasse
     WHERE banco_id = v_atual.banco_id AND data_inicio < v_atual.data_inicio
     ORDER BY data_inicio DESC LIMIT 1 FOR UPDATE;
    v_tem_anterior := FOUND;
    SELECT id, data_inicio, data_fim INTO v_seguinte FROM bancos_horas_repasse
     WHERE banco_id = v_atual.banco_id AND data_inicio > v_atual.data_inicio
     ORDER BY data_inicio LIMIT 1 FOR UPDATE;
    v_tem_seguinte := FOUND;
  END IF;

  -- Fronteiras: sem buraco, sem sobreposição e sem vizinha vazia
  IF v_tem_anterior AND p_inicio <= v_anterior.data_inicio THEN
    RAISE EXCEPTION 'A vigência anterior (desde %) ficaria sem nenhum mês.', to_char(v_anterior.data_inicio, 'MM/YYYY');
  END IF;
  IF NOT v_tem_seguinte AND v_fim IS NOT NULL THEN
    RAISE EXCEPTION 'A última vigência fica em aberto: para encerrá-la, registre uma vigência nova.';
  END IF;
  IF v_tem_seguinte AND v_fim IS NULL THEN
    RAISE EXCEPTION 'Só a última vigência fica em aberto.';
  END IF;
  IF v_tem_seguinte AND v_seguinte.data_fim IS NOT NULL AND v_fim >= v_seguinte.data_fim THEN
    RAISE EXCEPTION 'A vigência seguinte (desde %) ficaria sem nenhum mês.', to_char(v_seguinte.data_inicio, 'MM/YYYY');
  END IF;

  PERFORM set_config('app.motivo', v_motivo, true);

  IF p_tipo = 'baseline' THEN
    -- 1. Encolhe a vizinha que perde meses
    IF v_tem_anterior AND p_inicio < v_atual.data_inicio THEN
      UPDATE bancos_horas_baseline SET data_fim = p_inicio - 1 WHERE id = v_anterior.id;
    END IF;
    IF v_tem_seguinte AND v_fim > v_atual.data_fim THEN
      UPDATE bancos_horas_baseline SET data_inicio = v_fim + 1 WHERE id = v_seguinte.id;
    END IF;
    -- 2. A vigência, com os valores e os meses novos
    UPDATE bancos_horas_baseline
       SET data_inicio = p_inicio,
           data_fim = v_fim,
           baseline_minutos = (v_valores ->> 'baseline_minutos')::integer,
           baseline_tickets = (v_valores ->> 'baseline_tickets')::integer,
           credito = coalesce(v_valores ->> 'credito', credito),
           motivo = v_motivo
     WHERE id = v_atual.id;
    -- 3. Estica a vizinha que ganha meses
    IF v_tem_anterior AND p_inicio > v_atual.data_inicio THEN
      UPDATE bancos_horas_baseline SET data_fim = p_inicio - 1 WHERE id = v_anterior.id;
    END IF;
    IF v_tem_seguinte AND v_fim < v_atual.data_fim THEN
      UPDATE bancos_horas_baseline SET data_inicio = v_fim + 1 WHERE id = v_seguinte.id;
    END IF;
  ELSE
    IF v_tem_anterior AND p_inicio < v_atual.data_inicio THEN
      UPDATE bancos_horas_repasse SET data_fim = p_inicio - 1 WHERE id = v_anterior.id;
    END IF;
    IF v_tem_seguinte AND v_fim > v_atual.data_fim THEN
      UPDATE bancos_horas_repasse SET data_inicio = v_fim + 1 WHERE id = v_seguinte.id;
    END IF;
    UPDATE bancos_horas_repasse
       SET data_inicio = p_inicio,
           data_fim = v_fim,
           percentual_mensal = (v_valores ->> 'percentual_mensal')::numeric,
           percentual_dentro_periodo = (v_valores ->> 'percentual_dentro_periodo')::numeric,
           percentual_entre_periodos = (v_valores ->> 'percentual_entre_periodos')::numeric,
           motivo = v_motivo
     WHERE id = v_atual.id;
    IF v_tem_anterior AND p_inicio > v_atual.data_inicio THEN
      UPDATE bancos_horas_repasse SET data_fim = p_inicio - 1 WHERE id = v_anterior.id;
    END IF;
    IF v_tem_seguinte AND v_fim < v_atual.data_fim THEN
      UPDATE bancos_horas_repasse SET data_inicio = v_fim + 1 WHERE id = v_seguinte.id;
    END IF;
  END IF;

  -- 4. A primeira vigência leva junto o início do banco. O gatilho do banco
  --    alinha a primeira do outro tipo; o D-12 barra antes do contrato.
  IF NOT v_tem_anterior AND p_inicio <> v_inicio_banco THEN
    UPDATE bancos_horas SET inicio_vigencia = p_inicio WHERE id = v_atual.banco_id;
  END IF;

  PERFORM set_config('app.motivo', '', true);
END;
$$;

COMMENT ON FUNCTION public.bancos_horas_editar_vigencia(UUID, TEXT, DATE, DATE, JSONB, TEXT) IS
  'Corrige valores e meses de uma vigência de baseline ou repasse; a vizinha acompanha a fronteira e, na primeira, o início do banco. Mês fechado fica congelado até a retificação.';

REVOKE ALL ON FUNCTION public.bancos_horas_editar_vigencia(UUID, TEXT, DATE, DATE, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bancos_horas_editar_vigencia(UUID, TEXT, DATE, DATE, JSONB, TEXT) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Vigência nova antes da mais antiga
--    Igual à 20261023000001, mais o caminho da vigência anterior.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.bancos_horas_nova_vigencia(
  p_banco_id UUID, p_tipo TEXT, p_desde DATE, p_valores JSONB, p_motivo TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_motivo TEXT;
  v_banco RECORD;
  v_fechado DATE;
  v_aberta_id UUID;
  v_aberta_inicio DATE;
  v_credito TEXT;
  v_mais_antiga DATE;
  v_id UUID;
  v_valores JSONB := coalesce(p_valores, '{}'::jsonb);
BEGIN
  IF NOT pode_editar_bancos_horas() THEN
    RAISE EXCEPTION 'Sem permissão para alterar os bancos de horas.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_tipo NOT IN ('baseline', 'repasse') THEN
    RAISE EXCEPTION 'Tipo de vigência desconhecido: %.', p_tipo;
  END IF;
  v_motivo := exigir_motivo(p_motivo);
  IF p_desde IS NULL OR extract(day FROM p_desde) <> 1 THEN
    RAISE EXCEPTION 'A vigência começa no dia 1 do mês.';
  END IF;

  SELECT id, inicio_vigencia INTO v_banco FROM bancos_horas WHERE id = p_banco_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Banco não encontrado.';
  END IF;

  IF p_tipo = 'baseline' THEN
    SELECT min(data_inicio) INTO v_mais_antiga FROM bancos_horas_baseline WHERE banco_id = p_banco_id;
  ELSE
    SELECT min(data_inicio) INTO v_mais_antiga FROM bancos_horas_repasse WHERE banco_id = p_banco_id;
  END IF;

  -- Antes da mais antiga: vai até o mês anterior a ela, e o banco passa a
  -- começar no mês escolhido (o gatilho alinha a primeira do outro tipo; o
  -- D-12 barra antes do contrato)
  IF v_mais_antiga IS NOT NULL AND p_desde < v_mais_antiga THEN
    PERFORM set_config('app.motivo', v_motivo, true);
    IF p_tipo = 'baseline' THEN
      INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, baseline_tickets, credito, data_inicio, data_fim, motivo)
      VALUES (
        p_banco_id,
        (v_valores ->> 'baseline_minutos')::integer,
        (v_valores ->> 'baseline_tickets')::integer,
        coalesce(v_valores ->> 'credito', 'mensal'),
        p_desde,
        v_mais_antiga - 1,
        v_motivo
      )
      RETURNING id INTO v_id;
    ELSE
      INSERT INTO bancos_horas_repasse (banco_id, percentual_mensal, percentual_dentro_periodo, percentual_entre_periodos, data_inicio, data_fim, motivo)
      VALUES (
        p_banco_id,
        (v_valores ->> 'percentual_mensal')::numeric,
        (v_valores ->> 'percentual_dentro_periodo')::numeric,
        (v_valores ->> 'percentual_entre_periodos')::numeric,
        p_desde,
        v_mais_antiga - 1,
        v_motivo
      )
      RETURNING id INTO v_id;
    END IF;
    IF p_desde < v_banco.inicio_vigencia THEN
      UPDATE bancos_horas SET inicio_vigencia = p_desde WHERE id = p_banco_id;
    END IF;
    PERFORM set_config('app.motivo', '', true);
    RETURN v_id;
  END IF;

  IF p_desde < v_banco.inicio_vigencia THEN
    RAISE EXCEPTION 'A vigência não pode começar antes do início do banco (%).', to_char(v_banco.inicio_vigencia, 'MM/YYYY');
  END IF;

  -- Mês fechado não muda (D-11): a vigência nova começa depois do último fechado
  SELECT max(make_date(f.ano, f.mes, 1)) INTO v_fechado
    FROM bancos_horas_fechamentos f
   WHERE f.banco_id = p_banco_id AND f.vigente;
  IF v_fechado IS NOT NULL AND p_desde <= v_fechado THEN
    RAISE EXCEPTION 'O mês % está fechado: a vigência nova começa depois dele.', to_char(v_fechado, 'MM/YYYY');
  END IF;

  IF p_tipo = 'baseline' THEN
    SELECT id, data_inicio, credito INTO v_aberta_id, v_aberta_inicio, v_credito
      FROM bancos_horas_baseline WHERE banco_id = p_banco_id AND data_fim IS NULL;
  ELSE
    SELECT id, data_inicio INTO v_aberta_id, v_aberta_inicio
      FROM bancos_horas_repasse WHERE banco_id = p_banco_id AND data_fim IS NULL;
  END IF;
  IF v_aberta_id IS NOT NULL AND p_desde <= v_aberta_inicio THEN
    RAISE EXCEPTION 'A vigência nova precisa começar depois de %.', to_char(v_aberta_inicio, 'MM/YYYY');
  END IF;

  PERFORM set_config('app.motivo', v_motivo, true);

  IF p_tipo = 'baseline' THEN
    UPDATE bancos_horas_baseline SET data_fim = p_desde - 1 WHERE id = v_aberta_id;
    INSERT INTO bancos_horas_baseline (banco_id, baseline_minutos, baseline_tickets, credito, data_inicio, motivo)
    VALUES (
      p_banco_id,
      (v_valores ->> 'baseline_minutos')::integer,
      (v_valores ->> 'baseline_tickets')::integer,
      coalesce(v_valores ->> 'credito', v_credito, 'mensal'),
      p_desde,
      v_motivo
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE bancos_horas_repasse SET data_fim = p_desde - 1 WHERE id = v_aberta_id;
    INSERT INTO bancos_horas_repasse (banco_id, percentual_mensal, percentual_dentro_periodo, percentual_entre_periodos, data_inicio, motivo)
    VALUES (
      p_banco_id,
      (v_valores ->> 'percentual_mensal')::numeric,
      (v_valores ->> 'percentual_dentro_periodo')::numeric,
      (v_valores ->> 'percentual_entre_periodos')::numeric,
      p_desde,
      v_motivo
    )
    RETURNING id INTO v_id;
  END IF;

  PERFORM set_config('app.motivo', '', true);
  RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.bancos_horas_nova_vigencia(UUID, TEXT, DATE, JSONB, TEXT) IS
  'Registra vigência nova de baseline ou repasse, com motivo. Depois da aberta: fecha a aberta no mês anterior. Antes da mais antiga: vai até o mês anterior a ela, e o banco acompanha.';

REVOKE ALL ON FUNCTION public.bancos_horas_nova_vigencia(UUID, TEXT, DATE, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bancos_horas_nova_vigencia(UUID, TEXT, DATE, JSONB, TEXT) TO authenticated, service_role;
