-- Fase 6, B3: sincronização invertida, cadastro novo → cadastro atual (Modelagem_Fase6.md, seção 5)
--
--   1. sinc_empresa_para_legado: empresas → empresas_clientes (mapa 5.2) e soluções →
--      empresa_produtos (mapa 5.3)
--   2. gatilho em empresas (INSERT/UPDATE) e em empresas_solucoes (Tem AMS e Em projeto da
--      empresa passam a ser derivados das soluções)
--   3. as duas direções marcam app.origem = 'sincronizacao' e ignoram a gravação que a
--      outra fez: sem laço. A direção antiga continua valendo até a tela atual virar só
--      leitura (B6), agora levando também tipo de cobrança e taxa GALLERY
--   4. a D-12 do cadastro atual não barra a sincronização (a tela nova já validou)
--   5. inativar_empresas_vencidas grava em empresas (mesma assinatura)
--   6. conferir_sincronizacao_empresas() para o aviso na tela nova (P8)
--   7. aviso de falha com a direção certa
--
-- Depende da 20261216000003. Reaplicável.
-- Teste: supabase/tests/fase6_03_sincronizacao_invertida.test.sql

-- 1. Cadastro novo → cadastro atual -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sinc_empresa_para_legado(p_empresa_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e empresas%ROWTYPE;
  v_origem_anterior TEXT := COALESCE(current_setting('app.origem', true), '');
  v_comex BOOLEAN;
  v_fiscais BOOLEAN;
BEGIN
  SELECT * INTO e FROM empresas WHERE id = p_empresa_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  PERFORM set_config('app.origem', 'sincronizacao', true);

  -- A consolidadora precisa existir antes (FK do cadastro atual)
  IF e.empresa_consolidadora_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM empresas_clientes WHERE id = e.empresa_consolidadora_id) THEN
    PERFORM sinc_empresa_para_legado(e.empresa_consolidadora_id);
  END IF;

  -- Os parâmetros de banco do legado não voltam (P3): ficam congelados
  INSERT INTO empresas_clientes (
    id, nome_completo, nome_abreviado, status, data_status, descricao_status,
    email_gestor, email_comercial, email_tm, link_sharepoint, observacao,
    em_projeto, tem_ams, vigencia_inicial, vigencia_final, empresa_consolidadora_id,
    tipo_book, tipo_cobranca, book_personalizado, anexo, template_padrao,
    meta_sla_percentual, quantidade_minima_chamados_sla
  ) VALUES (
    e.id, e.nome_completo, e.nome_abreviado, e.status, e.data_status, e.descricao_status,
    e.email_gestor, e.email_comercial, e.email_tm, e.link_sharepoint, e.observacao,
    e.em_projeto, e.tem_ams, e.vigencia_inicio, e.vigencia_fim, e.empresa_consolidadora_id,
    e.tipo_book::tipo_book_enum, e.tipo_cobranca::tipo_cobranca_enum, e.book_personalizado, e.book_anexo,
    e.template_padrao, e.meta_sla_percentual, e.quantidade_minima_chamados_sla
  )
  ON CONFLICT (id) DO UPDATE SET
    nome_completo = EXCLUDED.nome_completo,
    nome_abreviado = EXCLUDED.nome_abreviado,
    status = EXCLUDED.status,
    data_status = EXCLUDED.data_status,
    descricao_status = EXCLUDED.descricao_status,
    email_gestor = EXCLUDED.email_gestor,
    email_comercial = EXCLUDED.email_comercial,
    email_tm = EXCLUDED.email_tm,
    link_sharepoint = EXCLUDED.link_sharepoint,
    observacao = EXCLUDED.observacao,
    em_projeto = EXCLUDED.em_projeto,
    tem_ams = EXCLUDED.tem_ams,
    vigencia_inicial = EXCLUDED.vigencia_inicial,
    vigencia_final = EXCLUDED.vigencia_final,
    empresa_consolidadora_id = EXCLUDED.empresa_consolidadora_id,
    tipo_book = EXCLUDED.tipo_book,
    tipo_cobranca = EXCLUDED.tipo_cobranca,
    book_personalizado = EXCLUDED.book_personalizado,
    anexo = EXCLUDED.anexo,
    template_padrao = EXCLUDED.template_padrao,
    meta_sla_percentual = EXCLUDED.meta_sla_percentual,
    quantidade_minima_chamados_sla = EXCLUDED.quantidade_minima_chamados_sla
  -- Só grava quando algo mudou (consolidadora apontando para si mesma = nenhuma)
  WHERE (empresas_clientes.nome_completo::text, empresas_clientes.nome_abreviado::text,
         CASE WHEN empresas_clientes.status = 'ativo' THEN 'ativo' ELSE 'inativo' END,
         empresas_clientes.data_status, empresas_clientes.descricao_status,
         empresas_clientes.email_gestor::text, empresas_clientes.email_comercial::text, empresas_clientes.email_tm,
         empresas_clientes.link_sharepoint, empresas_clientes.observacao,
         COALESCE(empresas_clientes.em_projeto, false), COALESCE(empresas_clientes.tem_ams, false),
         empresas_clientes.vigencia_inicial, empresas_clientes.vigencia_final,
         NULLIF(empresas_clientes.empresa_consolidadora_id, empresas_clientes.id),
         empresas_clientes.tipo_book, empresas_clientes.tipo_cobranca,
         COALESCE(empresas_clientes.book_personalizado, false), COALESCE(empresas_clientes.anexo, false),
         empresas_clientes.template_padrao::text, empresas_clientes.meta_sla_percentual,
         empresas_clientes.quantidade_minima_chamados_sla)
        IS DISTINCT FROM
        (EXCLUDED.nome_completo::text, EXCLUDED.nome_abreviado::text, EXCLUDED.status::text,
         EXCLUDED.data_status, EXCLUDED.descricao_status,
         EXCLUDED.email_gestor::text, EXCLUDED.email_comercial::text, EXCLUDED.email_tm,
         EXCLUDED.link_sharepoint, EXCLUDED.observacao,
         EXCLUDED.em_projeto, EXCLUDED.tem_ams,
         EXCLUDED.vigencia_inicial, EXCLUDED.vigencia_final,
         EXCLUDED.empresa_consolidadora_id,
         EXCLUDED.tipo_book, EXCLUDED.tipo_cobranca,
         EXCLUDED.book_personalizado, EXCLUDED.anexo,
         EXCLUDED.template_padrao::text, EXCLUDED.meta_sla_percentual,
         EXCLUDED.quantidade_minima_chamados_sla);

  -- Soluções → produtos do legado (COMEX, FISCAL, GALLERY). Outra solução não tem produto no legado.
  v_comex := EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
                      WHERE es.empresa_id = p_empresa_id AND s.codigo = 'COMEX' AND es.data_cancelamento IS NULL);
  v_fiscais := EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
                        WHERE es.empresa_id = p_empresa_id AND s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL);

  IF v_comex THEN
    INSERT INTO empresa_produtos (empresa_id, produto)
    SELECT p_empresa_id, 'COMEX'
     WHERE NOT EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'COMEX');
  ELSE
    DELETE FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'COMEX';
  END IF;

  IF v_fiscais AND e.taxa_gallery THEN
    -- GALLERY garantido; um FISCAL que já exista fica
    INSERT INTO empresa_produtos (empresa_id, produto)
    SELECT p_empresa_id, 'GALLERY'
     WHERE NOT EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'GALLERY');
  ELSIF v_fiscais THEN
    DELETE FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'GALLERY';
    INSERT INTO empresa_produtos (empresa_id, produto)
    SELECT p_empresa_id, 'FISCAL'
     WHERE NOT EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'FISCAL');
  ELSE
    DELETE FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) IN ('FISCAL', 'GALLERY');
  END IF;

  PERFORM set_config('app.origem', v_origem_anterior, true);
END;
$$;

REVOKE ALL ON FUNCTION public.sinc_empresa_para_legado(UUID) FROM PUBLIC, anon, authenticated;

-- 2a. Gatilho em empresas --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_sinc_empresa_para_legado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Gravação que veio do cadastro atual ou de carga: não volta
  IF COALESCE(current_setting('app.origem', true), '') IN ('sincronizacao', 'carga') THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM sinc_empresa_para_legado(NEW.id);
    PERFORM resolver_falhas_sincronizacao(NEW.id::text, ARRAY['empresas', 'empresas_solucoes']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao('empresas', NEW.id::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_sinc_empresa_para_legado() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_empresas_sinc_legado ON public.empresas;
CREATE TRIGGER trg_empresas_sinc_legado
  AFTER INSERT OR UPDATE ON public.empresas
  FOR EACH ROW EXECUTE FUNCTION public.trg_sinc_empresa_para_legado();

-- 2b. Gatilho em empresas_solucoes: deriva Tem AMS e Em projeto e leva os produtos ----------
CREATE OR REPLACE FUNCTION public.trg_empresas_solucoes_derivar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD.empresa_id ELSE NEW.empresa_id END;
BEGIN
  IF COALESCE(current_setting('app.origem', true), '') IN ('sincronizacao', 'carga') THEN
    RETURN NULL;
  END IF;

  UPDATE empresas e
     SET tem_ams = d.ams, em_projeto = d.projeto
    FROM (SELECT COALESCE(bool_or(tem_ams), false) AS ams, COALESCE(bool_or(em_projeto), false) AS projeto
            FROM empresas_solucoes
           WHERE empresa_id = v_empresa AND data_cancelamento IS NULL) d
   WHERE e.id = v_empresa
     AND (e.tem_ams, e.em_projeto) IS DISTINCT FROM (d.ams, d.projeto);

  BEGIN
    PERFORM sinc_empresa_para_legado(v_empresa);
    PERFORM resolver_falhas_sincronizacao(v_empresa::text, ARRAY['empresas', 'empresas_solucoes']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao('empresas_solucoes', v_empresa::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_empresas_solucoes_derivar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_empresas_solucoes_derivar ON public.empresas_solucoes;
CREATE TRIGGER trg_empresas_solucoes_derivar
  AFTER INSERT OR UPDATE OR DELETE ON public.empresas_solucoes
  FOR EACH ROW EXECUTE FUNCTION public.trg_empresas_solucoes_derivar();

-- 3. Direção antiga (cadastro atual → novo): ignora o que a invertida gravou ------------------

-- O AMS/projeto da empresa só é espalhado para as soluções quando veio do cadastro atual;
-- na tela nova cada solução tem o seu e a empresa é derivada delas
CREATE OR REPLACE FUNCTION public.sinc_solucoes_da_empresa()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('app.origem', true), '') NOT IN ('sincronizacao', 'carga') THEN
    RETURN NULL;
  END IF;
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

CREATE OR REPLACE FUNCTION public.trg_sinc_empresas_clientes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
BEGIN
  IF TG_OP = 'DELETE' THEN
    BEGIN
      PERFORM sinc_empresa_excluida(v_id);
      PERFORM resolver_falhas_sincronizacao(v_id::text, NULL);
    EXCEPTION WHEN OTHERS THEN
      PERFORM registrar_falha_sincronizacao('empresas_clientes', v_id::text, 'DELETE', SQLSTATE, SQLERRM);
    END;
    RETURN NULL;
  END IF;

  -- Empresa e banco em blocos separados: falha no banco não impede a empresa.
  -- A empresa não volta quando quem gravou foi a sincronização invertida.
  IF COALESCE(current_setting('app.origem', true), '') <> 'sincronizacao' THEN
    BEGIN
      PERFORM sinc_empresa_do_legado(v_id);
      PERFORM resolver_falhas_sincronizacao(v_id::text, ARRAY['empresas_clientes', 'empresa_produtos']);
    EXCEPTION WHEN OTHERS THEN
      PERFORM registrar_falha_sincronizacao('empresas_clientes', v_id::text, TG_OP, SQLSTATE, SQLERRM);
    END;
  END IF;
  BEGIN
    PERFORM sinc_banco_espelho(v_id);
    PERFORM resolver_falhas_sincronizacao(v_id::text,
      ARRAY['empresas_clientes (banco)', 'baseline_historico', 'percentual_repasse_historico', 'taxas_clientes']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao('empresas_clientes (banco)', v_id::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

-- Produtos do cadastro atual: marca a origem, para as soluções que mudarem não voltarem
CREATE OR REPLACE FUNCTION public.trg_sinc_empresa_produtos()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD.empresa_id ELSE NEW.empresa_id END;
  v_origem_anterior TEXT := COALESCE(current_setting('app.origem', true), '');
BEGIN
  IF v_origem_anterior = 'sincronizacao' THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF v_origem_anterior <> 'carga' THEN
      PERFORM set_config('app.origem', 'sincronizacao', true);
    END IF;
    PERFORM sinc_empresa_produtos(v_empresa);
    PERFORM resolver_falhas_sincronizacao(v_empresa::text, ARRAY['empresa_produtos']);
    PERFORM set_config('app.origem', v_origem_anterior, true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao('empresa_produtos', v_empresa::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

-- Produtos → soluções (versão da 20261215000001) + taxa GALLERY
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

  -- Taxa GALLERY = produto GALLERY no cadastro atual
  UPDATE empresas e
     SET taxa_gallery = g.tem
    FROM (SELECT EXISTS (SELECT 1 FROM empresa_produtos
                          WHERE empresa_id = p_empresa_id AND upper(produto) = 'GALLERY') AS tem) g
   WHERE e.id = p_empresa_id
     AND e.taxa_gallery IS DISTINCT FROM g.tem;
END;
$$;

-- Cadastro atual → novo (versão da 20261015000004) + tipo de cobrança
CREATE OR REPLACE FUNCTION public.sinc_empresa_do_legado(p_empresa_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e empresas_clientes%ROWTYPE;
  v_nova BOOLEAN;
  v_origem_anterior TEXT := COALESCE(current_setting('app.origem', true), '');
BEGIN
  SELECT * INTO e FROM empresas_clientes WHERE id = p_empresa_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_origem_anterior NOT IN ('carga') THEN
    PERFORM set_config('app.origem', 'sincronizacao', true);
  END IF;

  -- A consolidadora precisa existir antes (FK)
  IF e.empresa_consolidadora_id IS NOT NULL
     AND e.empresa_consolidadora_id <> p_empresa_id
     AND NOT EXISTS (SELECT 1 FROM empresas WHERE id = e.empresa_consolidadora_id) THEN
    PERFORM sinc_empresa_do_legado(e.empresa_consolidadora_id);
  END IF;

  v_nova := NOT EXISTS (SELECT 1 FROM empresas WHERE id = p_empresa_id);

  INSERT INTO empresas (
    id, nome_completo, nome_abreviado, status, data_status, descricao_status,
    email_gestor, email_comercial, email_tm, link_sharepoint, observacao,
    em_projeto, tem_ams, vigencia_inicio, vigencia_fim, empresa_consolidadora_id,
    tipo_book, book_personalizado, book_anexo, template_padrao,
    meta_sla_percentual, quantidade_minima_chamados_sla, tipo_cobranca, sincronizado_em
  ) VALUES (
    e.id, e.nome_completo, e.nome_abreviado,
    CASE WHEN e.status = 'ativo' THEN 'ativo' ELSE 'inativo' END,  -- D-13: suspenso vira inativo
    e.data_status, e.descricao_status,
    e.email_gestor, e.email_comercial, e.email_tm, e.link_sharepoint, e.observacao,
    COALESCE(e.em_projeto, false), COALESCE(e.tem_ams, false), e.vigencia_inicial, e.vigencia_final,
    NULLIF(e.empresa_consolidadora_id, e.id),
    COALESCE(e.tipo_book::text, 'nao_tem_book'), COALESCE(e.book_personalizado, false), COALESCE(e.anexo, false),
    e.template_padrao, e.meta_sla_percentual, e.quantidade_minima_chamados_sla,
    COALESCE(e.tipo_cobranca::text, 'banco_horas'), NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    nome_completo = EXCLUDED.nome_completo,
    nome_abreviado = EXCLUDED.nome_abreviado,
    status = EXCLUDED.status,
    data_status = EXCLUDED.data_status,
    descricao_status = EXCLUDED.descricao_status,
    email_gestor = EXCLUDED.email_gestor,
    email_comercial = EXCLUDED.email_comercial,
    email_tm = EXCLUDED.email_tm,
    link_sharepoint = EXCLUDED.link_sharepoint,
    observacao = EXCLUDED.observacao,
    em_projeto = EXCLUDED.em_projeto,
    tem_ams = EXCLUDED.tem_ams,
    vigencia_inicio = EXCLUDED.vigencia_inicio,
    vigencia_fim = EXCLUDED.vigencia_fim,
    empresa_consolidadora_id = EXCLUDED.empresa_consolidadora_id,
    tipo_book = EXCLUDED.tipo_book,
    book_personalizado = EXCLUDED.book_personalizado,
    book_anexo = EXCLUDED.book_anexo,
    template_padrao = EXCLUDED.template_padrao,
    meta_sla_percentual = EXCLUDED.meta_sla_percentual,
    quantidade_minima_chamados_sla = EXCLUDED.quantidade_minima_chamados_sla,
    tipo_cobranca = EXCLUDED.tipo_cobranca,
    sincronizado_em = EXCLUDED.sincronizado_em
  -- Só grava (e audita) quando algum campo de identidade mudou
  WHERE (empresas.nome_completo, empresas.nome_abreviado, empresas.status, empresas.data_status,
         empresas.descricao_status, empresas.email_gestor, empresas.email_comercial, empresas.email_tm,
         empresas.link_sharepoint, empresas.observacao, empresas.em_projeto, empresas.tem_ams,
         empresas.vigencia_inicio, empresas.vigencia_fim, empresas.empresa_consolidadora_id,
         empresas.tipo_book, empresas.book_personalizado, empresas.book_anexo, empresas.template_padrao,
         empresas.meta_sla_percentual, empresas.quantidade_minima_chamados_sla, empresas.tipo_cobranca)
        IS DISTINCT FROM
        (EXCLUDED.nome_completo, EXCLUDED.nome_abreviado, EXCLUDED.status, EXCLUDED.data_status,
         EXCLUDED.descricao_status, EXCLUDED.email_gestor, EXCLUDED.email_comercial, EXCLUDED.email_tm,
         EXCLUDED.link_sharepoint, EXCLUDED.observacao, EXCLUDED.em_projeto, EXCLUDED.tem_ams,
         EXCLUDED.vigencia_inicio, EXCLUDED.vigencia_fim, EXCLUDED.empresa_consolidadora_id,
         EXCLUDED.tipo_book, EXCLUDED.book_personalizado, EXCLUDED.book_anexo, EXCLUDED.template_padrao,
         EXCLUDED.meta_sla_percentual, EXCLUDED.quantidade_minima_chamados_sla, EXCLUDED.tipo_cobranca);

  INSERT INTO empresas_informacoes_contrato (empresa_id) VALUES (p_empresa_id)
  ON CONFLICT (empresa_id) DO NOTHING;

  -- Organização do Aranda = nome completo, só na criação (renomear depois não
  -- desliga o consumo no modelo novo; Inventário 5)
  IF v_nova THEN
    INSERT INTO empresas_organizacoes_aranda (empresa_id, nome_organizacao)
    VALUES (p_empresa_id, e.nome_completo)
    ON CONFLICT ((lower(trim(nome_organizacao)))) WHERE ativo DO NOTHING;
  END IF;

  PERFORM sinc_empresa_produtos(p_empresa_id);

  PERFORM set_config('app.origem', v_origem_anterior, true);
END;
$$;

-- 4. D-12 do cadastro atual: a sincronização invertida não é barrada --------------------------
--    (versão da 20261214000001 + a guarda)
CREATE OR REPLACE FUNCTION public.validar_vigencia_banco_legado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inicio_contrato DATE;
  v_banco RECORD;
BEGIN
  -- A tela nova já validou os bancos do modelo novo; os parâmetros de banco do legado
  -- estão congelados e não valem mais (P3)
  IF COALESCE(current_setting('app.origem', true), '') = 'sincronizacao' THEN
    RETURN NEW;
  END IF;

  -- Edição que não mexe nas datas não é barrada (cadastro antigo incoerente continua editável)
  IF TG_OP = 'UPDATE'
     AND NEW.vigencia_inicial IS NOT DISTINCT FROM OLD.vigencia_inicial
     AND NEW.inicio_vigencia IS NOT DISTINCT FROM OLD.inicio_vigencia THEN
    RETURN NEW;
  END IF;
  IF NEW.vigencia_inicial IS NULL THEN
    RETURN NEW;
  END IF;
  v_inicio_contrato := date_trunc('month', NEW.vigencia_inicial)::date;

  IF NEW.inicio_vigencia IS NOT NULL AND NEW.inicio_vigencia < v_inicio_contrato THEN
    RAISE EXCEPTION 'O banco de horas começa em %, antes do início da vigência do contrato (%). Ajuste uma das duas datas.',
      to_char(NEW.inicio_vigencia, 'MM/YYYY'), to_char(NEW.vigencia_inicial, 'DD/MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;

  -- Bancos próprios do modelo novo (o espelho acompanha o legado e fica de fora)
  IF TG_OP = 'UPDATE' AND NEW.vigencia_inicial IS DISTINCT FROM OLD.vigencia_inicial THEN
    SELECT nome, inicio_vigencia INTO v_banco
      FROM bancos_horas
     WHERE empresa_id = NEW.id AND ativo AND NOT espelha_legado AND inicio_vigencia < v_inicio_contrato
     ORDER BY inicio_vigencia
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'O banco "%" começa em %, antes do novo início da vigência do contrato (%). Ajuste o início desse banco antes de mudar a vigência.',
        v_banco.nome, to_char(v_banco.inicio_vigencia, 'MM/YYYY'), to_char(NEW.vigencia_inicial, 'DD/MM/YYYY')
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Inativação por vigência vencida grava no cadastro novo (o atual acompanha) ----------------
CREATE OR REPLACE FUNCTION public.inativar_empresas_vencidas()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  empresas_inativadas INTEGER := 0;
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  UPDATE public.empresas
     SET status = 'inativo',
         data_status = NOW(),
         descricao_status = 'Inativado automaticamente por vigência vencida em ' || vigencia_fim::text
   WHERE vigencia_fim IS NOT NULL
     AND vigencia_fim < v_hoje
     AND status = 'ativo';

  GET DIAGNOSTICS empresas_inativadas = ROW_COUNT;

  INSERT INTO public.logs_sistema (operacao, detalhes, data_operacao)
  VALUES ('inativacao_automatica_vigencia',
          'Inativadas ' || empresas_inativadas || ' empresas por vigência vencida', NOW());

  RETURN empresas_inativadas;
EXCEPTION
  WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.logs_sistema (operacao, detalhes, data_operacao)
      VALUES ('erro_inativacao_vigencia', 'Erro ao inativar empresas: ' || SQLERRM, NOW());
    EXCEPTION
      WHEN OTHERS THEN
        NULL;
    END;
    RETURN 0;
END;
$$;

-- 6. Conferência (P8: aviso na tela nova) -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.conferir_sincronizacao_empresas()
RETURNS TABLE (empresa_id UUID, nome_abreviado TEXT, campo TEXT, valor_novo TEXT, valor_atual TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT has_screen_permission('empresas'::text, 'view'::text) THEN
    RAISE EXCEPTION 'Sem permissão para ver empresas.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH s AS (
    SELECT e.id,
           EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes so ON so.id = es.solucao_id
                    WHERE es.empresa_id = e.id AND so.codigo = 'COMEX' AND es.data_cancelamento IS NULL) AS comex,
           EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes so ON so.id = es.solucao_id
                    WHERE es.empresa_id = e.id AND so.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL) AS fiscais
      FROM empresas e
  )
  SELECT e.id, e.nome_abreviado, x.campo, x.novo, x.atual
    FROM empresas e
    JOIN empresas_clientes c ON c.id = e.id
    JOIN s ON s.id = e.id
   CROSS JOIN LATERAL (VALUES
     ('nome_completo', e.nome_completo, c.nome_completo::text),
     ('nome_abreviado', e.nome_abreviado, c.nome_abreviado::text),
     ('status', e.status, CASE WHEN c.status = 'ativo' THEN 'ativo' ELSE 'inativo' END),
     ('data_status', e.data_status::text, c.data_status::text),
     ('descricao_status', e.descricao_status, c.descricao_status),
     ('email_gestor', e.email_gestor, c.email_gestor::text),
     ('email_comercial', e.email_comercial, c.email_comercial::text),
     ('email_tm', e.email_tm, c.email_tm),
     ('link_sharepoint', e.link_sharepoint, c.link_sharepoint),
     ('observacao', e.observacao, c.observacao),
     ('em_projeto', e.em_projeto::text, COALESCE(c.em_projeto, false)::text),
     ('tem_ams', e.tem_ams::text, COALESCE(c.tem_ams, false)::text),
     ('vigencia_inicio', e.vigencia_inicio::text, c.vigencia_inicial::text),
     ('vigencia_fim', e.vigencia_fim::text, c.vigencia_final::text),
     ('empresa_consolidadora', e.empresa_consolidadora_id::text, NULLIF(c.empresa_consolidadora_id, c.id)::text),
     ('tipo_book', e.tipo_book, COALESCE(c.tipo_book::text, 'nao_tem_book')),
     ('tipo_cobranca', e.tipo_cobranca, COALESCE(c.tipo_cobranca::text, 'banco_horas')),
     ('book_personalizado', e.book_personalizado::text, COALESCE(c.book_personalizado, false)::text),
     ('book_anexo', e.book_anexo::text, COALESCE(c.anexo, false)::text),
     ('template_padrao', e.template_padrao, c.template_padrao::text),
     ('meta_sla_percentual', e.meta_sla_percentual::text, c.meta_sla_percentual::text),
     ('quantidade_minima_chamados_sla', e.quantidade_minima_chamados_sla::text, c.quantidade_minima_chamados_sla::text),
     ('COMEX', s.comex::text,
      EXISTS (SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) = 'COMEX')::text),
     ('FISCAIS', s.fiscais::text,
      EXISTS (SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) IN ('FISCAL', 'GALLERY'))::text),
     ('taxa_gallery', (s.fiscais AND e.taxa_gallery)::text,
      EXISTS (SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) = 'GALLERY')::text)
   ) AS x(campo, novo, atual)
   WHERE x.novo IS DISTINCT FROM x.atual
  UNION ALL
  SELECT e.id, e.nome_abreviado, 'cadastro', 'existe', NULL::text
    FROM empresas e
   WHERE NOT EXISTS (SELECT 1 FROM empresas_clientes c WHERE c.id = e.id)
  UNION ALL
  SELECT c.id, c.nome_abreviado::text, 'cadastro', NULL::text, 'existe'
    FROM empresas_clientes c
   WHERE NOT EXISTS (SELECT 1 FROM empresas e WHERE e.id = c.id);
END;
$$;

REVOKE ALL ON FUNCTION public.conferir_sincronizacao_empresas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.conferir_sincronizacao_empresas() TO authenticated, service_role;

-- 7. Aviso de falha: diz para qual cadastro não foi copiado --------------------------------------
--    (versão da 20261214000001 + a direção invertida)
CREATE OR REPLACE FUNCTION public.atualizar_notificacao_sincronizacao(p_registro TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_falha sincronizacao_legado_falhas%ROWTYPE;
  v_abertas INTEGER;
  v_empresa UUID;
  v_parte TEXT;
  v_motivo TEXT;
  v_mensagem TEXT;
  v_invertida BOOLEAN;
BEGIN
  SELECT * INTO v_falha
    FROM sincronizacao_legado_falhas
   WHERE registro_id = p_registro AND resolvida_em IS NULL
   ORDER BY created_at DESC, id DESC
   LIMIT 1;

  IF NOT FOUND THEN
    PERFORM notificacoes_resolver('sincronizacao_legado:' || p_registro, 'Sincronização corrigida');
    RETURN;
  END IF;

  SELECT count(*) INTO v_abertas
    FROM sincronizacao_legado_falhas
   WHERE registro_id = p_registro AND resolvida_em IS NULL;

  v_invertida := v_falha.tabela_origem IN ('empresas', 'empresas_solucoes');

  -- O registro é a empresa, salvo nos reajustes (id do reajuste)
  IF v_falha.tabela_origem = 'banco_horas_reajustes' THEN
    SELECT empresa_id INTO v_empresa FROM banco_horas_reajustes WHERE id::text = p_registro;
  ELSIF v_invertida THEN
    SELECT id INTO v_empresa FROM empresas WHERE id::text = p_registro;
  ELSE
    SELECT id INTO v_empresa FROM empresas_clientes WHERE id::text = p_registro;
  END IF;

  v_parte := CASE
    WHEN v_falha.tabela_origem IN ('empresas_clientes (banco)', 'baseline_historico', 'percentual_repasse_historico', 'taxas_clientes')
      THEN 'o banco de horas'
    WHEN v_falha.tabela_origem IN ('empresa_produtos', 'empresas_solucoes') THEN 'os produtos contratados'
    WHEN v_falha.tabela_origem = 'banco_horas_reajustes' THEN 'o reajuste do banco de horas'
    WHEN v_falha.operacao = 'DELETE' THEN 'a exclusão da empresa'
    ELSE 'os dados da empresa'
  END;

  -- Regras do sistema (check_violation e RAISE) já explicam o que ajustar
  v_motivo := CASE
    WHEN v_falha.sqlstate IN ('23514', 'P0001') THEN v_falha.erro
    ELSE 'erro técnico (' || v_falha.sqlstate || '): ' || v_falha.erro
  END;

  IF v_invertida THEN
    v_mensagem := format('Não foi possível copiar %s para o cadastro atual: %s. Corrija na tela Empresas e salve de novo; o aviso some sozinho.',
      v_parte, rtrim(v_motivo, '. '));
  ELSE
    v_mensagem := format('Não foi possível copiar %s para o cadastro novo: %s. Corrija na tela Empresas e salve de novo; o aviso some sozinho.',
      v_parte, rtrim(v_motivo, '. '));
  END IF;
  IF v_abertas > 1 THEN
    v_mensagem := v_mensagem || format(' (%s falhas pendentes neste cadastro)', v_abertas);
  END IF;

  PERFORM notificacoes_abrir(
    'sincronizacao_legado_falha',
    'empresas',
    format('%s: alteração não copiada para o cadastro %s',
      COALESCE(notificacoes_nome_empresa(v_empresa), 'Empresa'),
      CASE WHEN v_invertida THEN 'atual' ELSE 'novo' END),
    v_mensagem,
    '/admin/empresas',
    v_empresa,
    'sincronizacao_legado:' || p_registro,
    jsonb_build_object('registro_id', p_registro, 'abertas', v_abertas)
  );
END;
$$;
