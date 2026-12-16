-- =====================================================================
-- Vigência por produto/módulo no escopo do banco (decisões de 16/12/2026)
--
-- O cliente contrata e cancela produtos/módulos ao longo do contrato. Cada
-- item de bancos_horas_escopo passa a ter vigência em mês, como o banco:
--   inicio_vigencia      dia 1 do primeiro mês; nulo = desde o início do banco
--                        (é o caso de todo item que já existe, e acompanha o
--                        banco se o início dele mudar)
--   fim_vigencia         dia 1 do último mês coberto; nulo = em aberto
--   motivo_encerramento  obrigatório ao encerrar pela função abaixo
--
-- Decisões do usuário:
--   1. Vigência em mês; o consumo e o classificador continuam por mês.
--   2. Encerrar um módulo de produto marcado inteiro divide o produto nos
--      módulos ativos que sobram, a partir do mês seguinte. Encerrar o
--      produto encerra todos os itens dele no banco.
--   3. Depois do fim, o consumo vai para o próximo banco na ordem que cobre o
--      produto, senão para o Banco padrão. A RN-05 passa a olhar só períodos
--      sobrepostos, o que permite passar o produto de um banco para outro.
--   4. Tirar (apagar) só item sem mês fechado; com uso, o caminho é encerrar.
--   5. Encerrar ou abrir com data que mexe em mês fechado: recusado. Vale o
--      fechamento do próprio banco.
--
-- Item novo sem início informado vale desde o início do banco, como hoje.
-- Se o banco já tem mês fechado, ou se o produto/módulo acabou num período
-- anterior (neste ou em outro banco), começa no mês seguinte ao maior deles.
-- Assim "desmarcar aqui e marcar no outro banco" passa o produto adiante, e
-- bancos_horas_criar continua funcionando sem mudança.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colunas do período
-- ---------------------------------------------------------------------

ALTER TABLE bancos_horas_escopo ADD COLUMN IF NOT EXISTS inicio_vigencia DATE;
ALTER TABLE bancos_horas_escopo ADD COLUMN IF NOT EXISTS fim_vigencia DATE;
ALTER TABLE bancos_horas_escopo ADD COLUMN IF NOT EXISTS motivo_encerramento TEXT;

ALTER TABLE bancos_horas_escopo DROP CONSTRAINT IF EXISTS bancos_horas_escopo_inicio_dia_um_ck;
ALTER TABLE bancos_horas_escopo ADD CONSTRAINT bancos_horas_escopo_inicio_dia_um_ck
  CHECK (inicio_vigencia IS NULL OR extract(day FROM inicio_vigencia) = 1);
ALTER TABLE bancos_horas_escopo DROP CONSTRAINT IF EXISTS bancos_horas_escopo_fim_dia_um_ck;
ALTER TABLE bancos_horas_escopo ADD CONSTRAINT bancos_horas_escopo_fim_dia_um_ck
  CHECK (fim_vigencia IS NULL OR extract(day FROM fim_vigencia) = 1);
ALTER TABLE bancos_horas_escopo DROP CONSTRAINT IF EXISTS bancos_horas_escopo_periodo_ck;
ALTER TABLE bancos_horas_escopo ADD CONSTRAINT bancos_horas_escopo_periodo_ck
  CHECK (fim_vigencia IS NULL OR inicio_vigencia IS NULL OR fim_vigencia >= inicio_vigencia);
ALTER TABLE bancos_horas_escopo DROP CONSTRAINT IF EXISTS bancos_horas_escopo_motivo_ck;
ALTER TABLE bancos_horas_escopo ADD CONSTRAINT bancos_horas_escopo_motivo_ck
  CHECK (motivo_encerramento IS NULL
         OR (fim_vigencia IS NOT NULL AND length(motivo_encerramento) <= 500));

COMMENT ON COLUMN bancos_horas_escopo.inicio_vigencia IS
  'Dia 1 do primeiro mês em que o item vale; nulo = desde o início do banco.';
COMMENT ON COLUMN bancos_horas_escopo.fim_vigencia IS
  'Dia 1 do último mês coberto pelo item; nulo = em aberto.';
COMMENT ON COLUMN bancos_horas_escopo.motivo_encerramento IS
  'Por que o item foi encerrado (contrato, transferência para outro banco...).';

-- Uma linha por item vira um período aberto por item; os encerrados ficam
DROP INDEX IF EXISTS bancos_horas_escopo_uq;
CREATE UNIQUE INDEX IF NOT EXISTS bancos_horas_escopo_aberto_uq
  ON bancos_horas_escopo (banco_id, produto_id, COALESCE(modulo_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE fim_vigencia IS NULL;
CREATE INDEX IF NOT EXISTS bancos_horas_escopo_banco_idx ON bancos_horas_escopo (banco_id);

-- ---------------------------------------------------------------------
-- 2. Primeiro mês fechado do banco num intervalo (p_ate nulo = sem fim).
--    Interna: só os gatilhos chamam.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.escopo_mes_fechado(p_banco_id UUID, p_de DATE, p_ate DATE)
RETURNS DATE
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT min(make_date(f.ano, f.mes, 1))
    FROM bancos_horas_fechamentos f
   WHERE f.banco_id = p_banco_id
     AND f.vigente
     AND make_date(f.ano, f.mes, 1) >= p_de
     AND (p_ate IS NULL OR make_date(f.ano, f.mes, 1) <= p_ate);
$$;

-- "desde 01/2025" ou "de 01/2025 a 06/2025"
CREATE OR REPLACE FUNCTION public.escopo_periodo_texto(p_inicio DATE, p_fim DATE)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN p_fim IS NULL THEN 'desde ' || to_char(p_inicio, 'MM/YYYY')
              ELSE 'de ' || to_char(p_inicio, 'MM/YYYY') || ' a ' || to_char(p_fim, 'MM/YYYY') END;
$$;

-- ---------------------------------------------------------------------
-- 3. Validação do item: início padrão, RN-05 por período e mês fechado
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validar_banco_horas_escopo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_banco RECORD;
  v_conflito RECORD;
  v_minimo DATE;
  v_inicio DATE;
  v_inicio_antigo DATE;
  v_de DATE;
  v_ate DATE;
  v_fechado DATE;
BEGIN
  SELECT id, empresa_id, nome, padrao, inicio_vigencia INTO v_banco FROM bancos_horas WHERE id = NEW.banco_id;

  IF v_banco.padrao THEN
    RAISE EXCEPTION 'O Banco padrão não tem escopo: ele recebe tudo o que não se encaixa em outro banco.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Serializa as validações de escopo da mesma empresa (evita conflito entre gravações simultâneas)
  PERFORM pg_advisory_xact_lock(hashtext('bancos_horas_escopo:' || v_banco.empresa_id::text));

  -- Sem início: desde o início do banco, ou depois do último mês fechado do
  -- banco e do fim mais recente do mesmo produto/módulo (neste ou em outro banco)
  IF TG_OP = 'INSERT' AND NEW.inicio_vigencia IS NULL THEN
    SELECT (GREATEST(
              (SELECT max(make_date(f.ano, f.mes, 1)) FROM bancos_horas_fechamentos f
                WHERE f.banco_id = NEW.banco_id AND f.vigente),
              (SELECT max(e.fim_vigencia)
                 FROM bancos_horas_escopo e
                 JOIN bancos_horas b ON b.id = e.banco_id
                WHERE b.empresa_id = v_banco.empresa_id
                  AND (b.ativo OR b.id = NEW.banco_id)
                  AND e.produto_id = NEW.produto_id
                  AND (e.modulo_id IS NULL OR NEW.modulo_id IS NULL OR e.modulo_id = NEW.modulo_id))
            ) + INTERVAL '1 month')::date
      INTO v_minimo;
    IF v_minimo > v_banco.inicio_vigencia THEN
      NEW.inicio_vigencia := v_minimo;
    END IF;
  END IF;

  v_inicio := COALESCE(NEW.inicio_vigencia, v_banco.inicio_vigencia);
  IF NEW.fim_vigencia IS NOT NULL AND NEW.fim_vigencia < v_inicio THEN
    RAISE EXCEPTION 'O último mês (%) é antes do início do item (%).',
      to_char(NEW.fim_vigencia, 'MM/YYYY'), to_char(v_inicio, 'MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;

  -- RN-05: o mesmo módulo (ou o produto inteiro) em períodos sobrepostos de
  -- bancos ativos da empresa, inclusive no próprio banco
  SELECT b.nome, COALESCE(e.inicio_vigencia, b.inicio_vigencia) AS inicio, e.fim_vigencia AS fim
    INTO v_conflito
    FROM bancos_horas_escopo e
    JOIN bancos_horas b ON b.id = e.banco_id
   WHERE b.empresa_id = v_banco.empresa_id
     AND (b.ativo OR b.id = NEW.banco_id)
     AND e.id <> NEW.id
     AND e.produto_id = NEW.produto_id
     AND (e.modulo_id IS NULL OR NEW.modulo_id IS NULL OR e.modulo_id = NEW.modulo_id)
     AND COALESCE(e.inicio_vigencia, b.inicio_vigencia) <= COALESCE(NEW.fim_vigencia, 'infinity'::date)
     AND v_inicio <= COALESCE(e.fim_vigencia, 'infinity'::date)
   ORDER BY COALESCE(e.inicio_vigencia, b.inicio_vigencia)
   LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Conflito de escopo: o banco "%" já cobre este produto/módulo %.',
      v_conflito.nome, escopo_periodo_texto(v_conflito.inicio, v_conflito.fim)
      USING ERRCODE = 'check_violation';
  END IF;

  -- Mês fechado não muda (D-11): nenhum mês fechado do banco pode ganhar ou
  -- perder o item
  IF TG_OP = 'INSERT' THEN
    v_fechado := escopo_mes_fechado(NEW.banco_id, v_inicio, NEW.fim_vigencia);
  ELSE
    IF NEW.inicio_vigencia IS DISTINCT FROM OLD.inicio_vigencia THEN
      v_inicio_antigo := COALESCE(OLD.inicio_vigencia, v_banco.inicio_vigencia);
      IF v_inicio_antigo <> v_inicio THEN
        v_fechado := escopo_mes_fechado(NEW.banco_id, LEAST(v_inicio_antigo, v_inicio),
                                        (GREATEST(v_inicio_antigo, v_inicio) - INTERVAL '1 month')::date);
      END IF;
    END IF;
    IF v_fechado IS NULL AND NEW.fim_vigencia IS DISTINCT FROM OLD.fim_vigencia THEN
      v_de := (LEAST(COALESCE(OLD.fim_vigencia, 'infinity'::date), COALESCE(NEW.fim_vigencia, 'infinity'::date))
               + INTERVAL '1 month')::date;
      v_ate := NULLIF(GREATEST(COALESCE(OLD.fim_vigencia, 'infinity'::date), COALESCE(NEW.fim_vigencia, 'infinity'::date)),
                      'infinity'::date);
      v_fechado := escopo_mes_fechado(NEW.banco_id, v_de, v_ate);
    END IF;
  END IF;

  IF v_fechado IS NOT NULL THEN
    RAISE EXCEPTION 'O mês % está fechado no banco "%" e não muda: escolha um mês depois dele.',
      to_char(v_fechado, 'MM/YYYY'), v_banco.nome
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

-- Tirar o item só se ele não conta em nenhum mês fechado; senão, encerrar
CREATE OR REPLACE FUNCTION public.proteger_escopo_com_mes_fechado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inicio DATE;
  v_fechado DATE;
BEGIN
  SELECT COALESCE(OLD.inicio_vigencia, b.inicio_vigencia) INTO v_inicio
    FROM bancos_horas b WHERE b.id = OLD.banco_id;
  v_fechado := escopo_mes_fechado(OLD.banco_id, v_inicio, OLD.fim_vigencia);
  IF v_fechado IS NOT NULL THEN
    RAISE EXCEPTION 'O item já conta no mês fechado %: em vez de tirar, encerre a vigência dele.',
      to_char(v_fechado, 'MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_bancos_horas_escopo_proteger ON bancos_horas_escopo;
CREATE TRIGGER trg_bancos_horas_escopo_proteger
  BEFORE DELETE ON bancos_horas_escopo
  FOR EACH ROW EXECUTE FUNCTION proteger_escopo_com_mes_fechado();

-- ---------------------------------------------------------------------
-- 4. Encerrar item do escopo, com motivo
-- ---------------------------------------------------------------------

-- p_modulo_id nulo: encerra o produto (o item do produto inteiro ou todos os
-- módulos dele). Com módulo: encerra o módulo; se o produto está marcado
-- inteiro, encerra o produto e abre os módulos ativos que sobram no mês
-- seguinte. p_ultimo_mes: dia 1 do último mês coberto.
CREATE OR REPLACE FUNCTION public.bancos_horas_escopo_encerrar(
  p_banco_id UUID, p_produto_id UUID, p_modulo_id UUID, p_ultimo_mes DATE, p_motivo TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_motivo TEXT;
  v_inteiro UUID;
BEGIN
  IF NOT pode_editar_bancos_horas() THEN
    RAISE EXCEPTION 'Sem permissão para alterar os bancos de horas.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_motivo := exigir_motivo(p_motivo);
  IF p_ultimo_mes IS NULL OR extract(day FROM p_ultimo_mes) <> 1 THEN
    RAISE EXCEPTION 'Informe o último mês coberto (dia 1 do mês).';
  END IF;

  PERFORM 1 FROM bancos_horas WHERE id = p_banco_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Banco não encontrado.';
  END IF;

  PERFORM set_config('app.motivo', v_motivo, true);

  IF p_modulo_id IS NULL THEN
    UPDATE bancos_horas_escopo
       SET fim_vigencia = p_ultimo_mes, motivo_encerramento = v_motivo
     WHERE banco_id = p_banco_id AND produto_id = p_produto_id AND fim_vigencia IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Este produto não está em aberto no escopo do banco.';
    END IF;
  ELSE
    UPDATE bancos_horas_escopo
       SET fim_vigencia = p_ultimo_mes, motivo_encerramento = v_motivo
     WHERE banco_id = p_banco_id AND produto_id = p_produto_id AND modulo_id = p_modulo_id
       AND fim_vigencia IS NULL;
    IF NOT FOUND THEN
      SELECT id INTO v_inteiro
        FROM bancos_horas_escopo
       WHERE banco_id = p_banco_id AND produto_id = p_produto_id AND modulo_id IS NULL
         AND fim_vigencia IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Este produto/módulo não está em aberto no escopo do banco.';
      END IF;
      UPDATE bancos_horas_escopo
         SET fim_vigencia = p_ultimo_mes, motivo_encerramento = v_motivo
       WHERE id = v_inteiro;
      INSERT INTO bancos_horas_escopo (banco_id, produto_id, modulo_id, inicio_vigencia)
      SELECT p_banco_id, p_produto_id, m.id, (p_ultimo_mes + INTERVAL '1 month')::date
        FROM produto_modulos m
       WHERE m.produto_id = p_produto_id AND m.ativo AND m.id <> p_modulo_id;
    END IF;
  END IF;

  PERFORM set_config('app.motivo', '', true);
END;
$$;

COMMENT ON FUNCTION public.bancos_horas_escopo_encerrar(UUID, UUID, UUID, DATE, TEXT) IS
  'Encerra produto ou módulo do escopo do banco no último mês informado, com motivo. Módulo de produto marcado inteiro divide o produto nos módulos que sobram.';

-- ---------------------------------------------------------------------
-- 5. Requerimento: o item precisa estar vigente no mês de cobrança
--    Igual à 20261105000001, mais o período do item.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.requerimento_banco_do_destino(
  p_empresa_id UUID,
  p_produto_id UUID,
  p_modulo_id UUID,
  p_mes DATE
)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id
    FROM bancos_horas b
   WHERE b.empresa_id = p_empresa_id
     AND b.ativo
     AND NOT b.padrao
     AND b.inicio_vigencia <= p_mes
     AND (b.fim_vigencia IS NULL OR b.fim_vigencia >= p_mes)
     AND EXISTS (SELECT 1 FROM bancos_horas_escopo e
                  WHERE e.banco_id = b.id
                    AND e.produto_id = p_produto_id
                    AND (e.modulo_id IS NULL OR e.modulo_id = p_modulo_id)
                    AND (e.inicio_vigencia IS NULL OR e.inicio_vigencia <= p_mes)
                    AND (e.fim_vigencia IS NULL OR e.fim_vigencia >= p_mes))
   ORDER BY b.ordem
   LIMIT 1;
$$;

-- A vigência de cada destino é a do banco cortada pela do item: a tela filtra
-- pelo mês de cobrança. Um item com dois períodos vira dois destinos.
CREATE OR REPLACE FUNCTION public.requerimento_destinos(
  p_empresa_id UUID,
  p_requerimento_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_liberada BOOLEAN;
  v_escolhido JSONB;
  v_opcoes JSONB;
BEGIN
  IF NOT has_screen_permission('lancar_requerimentos', 'view') THEN
    RAISE EXCEPTION 'Sem permissão para consultar os produtos do requerimento.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT COALESCE(e.modelo_calculo = 'multiplo', false) INTO v_liberada
    FROM empresas e WHERE e.id = p_empresa_id;
  v_liberada := COALESCE(v_liberada, false);

  IF NOT v_liberada THEN
    RETURN jsonb_build_object('liberada', false, 'escolhido', NULL, 'opcoes', '[]'::jsonb);
  END IF;

  SELECT jsonb_build_object('produtoId', rb.produto_id, 'moduloId', rb.modulo_id, 'bancoId', rb.banco_id)
    INTO v_escolhido
    FROM requerimentos_bancos rb
   WHERE rb.requerimento_id = p_requerimento_id
     AND rb.produto_id IS NOT NULL;

  WITH bancos AS (
    SELECT b.id, b.nome, b.ordem, b.inicio_vigencia, b.fim_vigencia
      FROM bancos_horas b
     WHERE b.empresa_id = p_empresa_id AND b.ativo AND NOT b.padrao
  ),
  itens AS (
    -- Período do item dentro do banco; o que não sobrepõe o banco não conta
    SELECT b.id, b.nome, b.ordem, e.produto_id, e.modulo_id,
           GREATEST(b.inicio_vigencia, e.inicio_vigencia) AS inicio_vigencia,
           LEAST(b.fim_vigencia, e.fim_vigencia) AS fim_vigencia
      FROM bancos b
      JOIN bancos_horas_escopo e ON e.banco_id = b.id
  ),
  total AS (
    SELECT m.produto_id, count(*)::int AS n
      FROM produto_modulos m WHERE m.ativo GROUP BY m.produto_id
  ),
  destinos AS (
    -- Módulo marcado
    SELECT i.id, i.nome, i.ordem, i.inicio_vigencia, i.fim_vigencia, i.produto_id, i.modulo_id
      FROM itens i
      JOIN produto_modulos m ON m.id = i.modulo_id AND m.ativo
     WHERE i.modulo_id IS NOT NULL
    UNION
    -- Produto inteiro com módulos: um destino por módulo ativo
    SELECT i.id, i.nome, i.ordem, i.inicio_vigencia, i.fim_vigencia, i.produto_id, m.id
      FROM itens i
      JOIN produto_modulos m ON m.produto_id = i.produto_id AND m.ativo
     WHERE i.modulo_id IS NULL
    UNION
    -- Produto inteiro sem módulos
    SELECT i.id, i.nome, i.ordem, i.inicio_vigencia, i.fim_vigencia, i.produto_id, NULL::uuid
      FROM itens i
     WHERE i.modulo_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM produto_modulos m WHERE m.produto_id = i.produto_id AND m.ativo)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'bancoId', d.id,
           'bancoNome', d.nome,
           'bancoOrdem', d.ordem,
           'inicioVigencia', d.inicio_vigencia,
           'fimVigencia', d.fim_vigencia,
           'produtoId', p.id,
           'produtoNome', p.nome,
           'produtoOrdem', p.ordem,
           'moduloId', m.id,
           'moduloNome', m.nome,
           'moduloOrdem', m.ordem,
           'totalModulos', COALESCE(t.n, 0)
         ) ORDER BY p.ordem, p.nome, m.ordem NULLS FIRST, m.nome, d.ordem, d.inicio_vigencia), '[]'::jsonb)
    INTO v_opcoes
    FROM destinos d
    JOIN produtos p ON p.id = d.produto_id AND p.ativo
    LEFT JOIN produto_modulos m ON m.id = d.modulo_id
    LEFT JOIN total t ON t.produto_id = p.id
   WHERE d.fim_vigencia IS NULL OR d.fim_vigencia >= d.inicio_vigencia;

  RETURN jsonb_build_object('liberada', true, 'escolhido', v_escolhido, 'opcoes', v_opcoes);
END;
$$;

COMMENT ON FUNCTION public.requerimento_destinos(UUID, UUID) IS
  'Produtos/módulos que o requerimento da empresa liberada pode escolher, com o banco de cada um e a vigência (do banco cortada pela do item); sem o Banco padrão.';

-- ---------------------------------------------------------------------
-- 6. Permissões de execução
-- ---------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public.escopo_mes_fechado(UUID, DATE, DATE),
  public.escopo_periodo_texto(DATE, DATE),
  public.proteger_escopo_com_mes_fechado(),
  public.requerimento_banco_do_destino(UUID, UUID, UUID, DATE)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.bancos_horas_escopo_encerrar(UUID, UUID, UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bancos_horas_escopo_encerrar(UUID, UUID, UUID, DATE, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.requerimento_destinos(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.requerimento_destinos(UUID, UUID) TO authenticated, service_role;
