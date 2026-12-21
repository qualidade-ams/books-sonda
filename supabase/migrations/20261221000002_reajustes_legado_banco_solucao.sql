-- =====================================================================
-- Reajustes do legado: do Banco padrão para o banco por solução
--
-- A carga da Fase 4 (20261028000002) pôs todos os reajustes do Controle atual no
-- Banco padrão, porque na época a empresa só tinha ele. Depois cada empresa ganhou
-- o banco por solução ("Banco de Horas (Comex)", "(Fiscal)"...), e os reajustes
-- ficaram fora dele. Decisão do usuário (21/12/2026): mover todos.
--
--   banco_solucao_do_reajuste_legado(empresa, mes, ano)
--       o único banco ativo não padrão da empresa, se ele já vale no mês
--   espelhar_reajuste_legado()
--       reajuste novo vai para esse banco; o espelho que já está num banco por
--       solução não volta para o padrão quando o legado o altera
--   dados
--       os reajustes de origem carga_legado (ativos e inativos) que estão no padrão;
--       a MOSAIC FERTILIZANTES tem dois bancos por solução e vai para o GALLERY
--       (escolha do usuário). Empresa sem banco por solução continua no padrão.
--
-- Origem carga_legado não marca Book para retificação. Os fechamentos já gravados
-- (10 e 11/2026) não mudam aqui: o recálculo deles é feito à parte, pelo script
-- scripts/recalculo-fechamentos (executar-reajustes.ts), depois desta migration.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Banco por solução do reajuste
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.banco_solucao_do_reajuste_legado(p_empresa_id UUID, p_mes INTEGER, p_ano INTEGER)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN count(*) = 1 AND min(inicio_vigencia) <= make_date(p_ano, p_mes, 1)
              THEN (array_agg(id))[1] END
    FROM bancos_horas
   WHERE empresa_id = p_empresa_id AND NOT padrao AND ativo;
$$;

REVOKE EXECUTE ON FUNCTION public.banco_solucao_do_reajuste_legado(UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Espelho: igual ao da Fase 4, mais a escolha do banco (blocos "banco por solução")
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.espelhar_reajuste_legado(p_reajuste_id UUID, p_excluido BOOLEAN DEFAULT false)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r banco_horas_reajustes%ROWTYPE;
  v_espelho bancos_horas_reajustes%ROWTYPE;
  v_minutos INTEGER;
  v_tickets NUMERIC;
  v_tipo TEXT;
  v_banco UUID;
  v_justificativa TEXT;
  v_valido BOOLEAN;
  v_motivo_inativacao TEXT;
BEGIN
  SELECT * INTO v_espelho FROM bancos_horas_reajustes WHERE reajuste_legado_id = p_reajuste_id;

  -- Excluído no legado: o espelho fica inativo (no modelo novo nada é apagado)
  IF p_excluido THEN
    IF v_espelho.id IS NULL OR NOT v_espelho.ativo THEN
      RETURN 'ignorado';
    END IF;
    UPDATE bancos_horas_reajustes
       SET ativo = false, inativado_em = NOW(), motivo_inativacao = 'Excluído no Controle atual'
     WHERE id = v_espelho.id;
    RETURN 'inativado';
  END IF;

  SELECT * INTO r FROM banco_horas_reajustes WHERE id = p_reajuste_id;
  IF NOT FOUND THEN
    RETURN 'ignorado';
  END IF;

  -- Empresa liberada (ou fora do cadastro novo): o legado não manda mais
  IF NOT EXISTS (SELECT 1 FROM empresas WHERE id = r.empresa_id AND modelo_calculo = 'legado') THEN
    RETURN 'ignorado';
  END IF;

  v_minutos := bancos_horas_minutos_legado(r.valor_reajuste_horas);
  v_tickets := COALESCE(r.valor_reajuste_tickets, 0);
  v_valido := r.tipo_reajuste IN ('entrada', 'saida') AND (v_minutos <> 0 OR v_tickets <> 0);

  IF v_valido THEN
    IF sign(v_minutos) * sign(v_tickets) < 0 THEN
      RAISE EXCEPTION 'Reajuste com horas e tickets de sinais trocados não cabe no modelo novo'
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_tickets <> trunc(v_tickets) THEN
      RAISE EXCEPTION 'Reajuste com ticket fracionado não cabe no modelo novo' USING ERRCODE = 'check_violation';
    END IF;

    -- Valor negativo inverte o tipo: o legado soma entradas e saídas com o sinal
    v_tipo := r.tipo_reajuste;
    IF v_minutos < 0 OR v_tickets < 0 THEN
      v_tipo := CASE v_tipo WHEN 'entrada' THEN 'saida' ELSE 'entrada' END;
    END IF;

    -- Banco: o do segmento (mesmo nome), senão o banco por solução, senão o Banco padrão ativo
    v_justificativa := COALESCE(NULLIF(trim(r.observacao), ''), 'Reajuste lançado no Controle atual');
    IF NULLIF(trim(r.empresa_segmentada), '') IS NOT NULL THEN
      SELECT id INTO v_banco FROM bancos_horas
       WHERE empresa_id = r.empresa_id AND upper(trim(nome)) = upper(trim(r.empresa_segmentada))
       ORDER BY ativo DESC, created_at
       LIMIT 1;
      IF v_banco IS NULL THEN
        v_justificativa := v_justificativa || format(' (segmento %s, sem banco próprio)', trim(r.empresa_segmentada));
      END IF;
    END IF;
    -- banco por solução
    IF v_banco IS NULL THEN
      v_banco := banco_solucao_do_reajuste_legado(r.empresa_id, r.mes, r.ano);
    END IF;
    IF v_banco IS NULL THEN
      SELECT id INTO v_banco FROM bancos_horas WHERE empresa_id = r.empresa_id AND padrao AND ativo;
    END IF;
    IF v_banco IS NULL THEN
      RETURN 'sem_banco';
    END IF;
  END IF;

  -- Deixou de valer (tipo legado ou sem valor): inativa o espelho, se houver
  IF NOT v_valido THEN
    IF v_espelho.id IS NOT NULL AND v_espelho.ativo THEN
      UPDATE bancos_horas_reajustes
         SET ativo = false, inativado_em = NOW(), motivo_inativacao = 'Deixou de valer no Controle atual'
       WHERE id = v_espelho.id;
      RETURN 'inativado';
    END IF;
    RETURN 'ignorado';
  END IF;

  v_motivo_inativacao := CASE WHEN COALESCE(r.ativo, true) THEN NULL ELSE 'Inativado no Controle atual' END;

  IF v_espelho.id IS NULL THEN
    INSERT INTO bancos_horas_reajustes
      (banco_id, mes, ano, tipo, minutos, tickets, justificativa, origem, ativo,
       inativado_em, motivo_inativacao, reajuste_legado_id, created_at)
    VALUES
      (v_banco, r.mes, r.ano, v_tipo, abs(v_minutos), abs(v_tickets)::int, v_justificativa, 'carga_legado',
       COALESCE(r.ativo, true),
       CASE WHEN COALESCE(r.ativo, true) THEN NULL ELSE NOW() END,
       v_motivo_inativacao, r.id, r.created_at);
    RETURN 'espelhado';
  END IF;

  -- banco por solução: o espelho que já está num banco por solução fica nele
  IF EXISTS (SELECT 1 FROM bancos_horas WHERE id = v_espelho.banco_id AND NOT padrao) THEN
    v_banco := v_espelho.banco_id;
  END IF;

  UPDATE bancos_horas_reajustes
     SET banco_id = v_banco, mes = r.mes, ano = r.ano, tipo = v_tipo,
         minutos = abs(v_minutos), tickets = abs(v_tickets)::int, justificativa = v_justificativa,
         ativo = COALESCE(r.ativo, true),
         inativado_em = CASE WHEN COALESCE(r.ativo, true) THEN NULL ELSE COALESCE(inativado_em, NOW()) END,
         motivo_inativacao = v_motivo_inativacao
   WHERE id = v_espelho.id;
  RETURN 'atualizado';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.espelhar_reajuste_legado(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Dados: os reajustes do legado que estão no Banco padrão
-- ---------------------------------------------------------------------

DO $$
DECLARE
  -- MOSAIC FERTILIZANTES: dois bancos por solução; o usuário escolheu o GALLERY (21/12/2026)
  v_mosaic CONSTANT UUID := 'bbb616f9-c479-4da7-9a2e-8a3c87f5f7ea';
  v_mosaic_gallery CONSTANT UUID := '6777ffa0-fbe2-4ad5-852c-e43f92d4facb';
  v_regra INT;
  v_mosaic_n INT := 0;
  v_ficam INT;
BEGIN
  PERFORM set_config('app.origem', 'carga', true);
  PERFORM set_config('app.motivo', 'Reajustes do legado: do Banco padrão para o banco por solução', true);

  UPDATE bancos_horas_reajustes r
     SET banco_id = d.destino
    FROM (SELECT x.id, banco_solucao_do_reajuste_legado(p.empresa_id, x.mes, x.ano) AS destino
            FROM bancos_horas_reajustes x
            JOIN bancos_horas p ON p.id = x.banco_id AND p.padrao
           WHERE x.origem = 'carga_legado') d
   WHERE r.id = d.id AND d.destino IS NOT NULL;
  GET DIAGNOSTICS v_regra = ROW_COUNT;

  IF EXISTS (SELECT 1 FROM bancos_horas WHERE id = v_mosaic_gallery AND empresa_id = v_mosaic AND ativo) THEN
    UPDATE bancos_horas_reajustes r
       SET banco_id = v_mosaic_gallery
      FROM bancos_horas p
     WHERE p.id = r.banco_id AND p.padrao AND p.empresa_id = v_mosaic AND r.origem = 'carga_legado';
    GET DIAGNOSTICS v_mosaic_n = ROW_COUNT;
  END IF;

  SELECT count(*) INTO v_ficam
    FROM bancos_horas_reajustes r JOIN bancos_horas p ON p.id = r.banco_id AND p.padrao
   WHERE r.origem = 'carga_legado';

  PERFORM set_config('app.origem', '', true);
  PERFORM set_config('app.motivo', '', true);
  RAISE NOTICE 'Reajustes do legado movidos: % pela regra, % da MOSAIC; % ficam no Banco padrão',
    v_regra, v_mosaic_n, v_ficam;
END $$;
