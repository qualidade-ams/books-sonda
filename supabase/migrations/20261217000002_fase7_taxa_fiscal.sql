-- Fase 7: taxa FISCAL (e-docs) na solução FISCAIS, ao lado da taxa GALLERY (decisão de 17/12/2026)
--   No cadastro novo GALLERY e e-docs fazem parte da FISCAIS. "Taxa FISCAL" vira o produto FISCAL e
--   "Taxa GALLERY" o produto GALLERY; as duas podem valer juntas (SUZANO). A FISCAIS contratada
--   precisa de ao menos uma.
--   1. empresas.taxa_fiscal, carregada do produto FISCAL do cadastro atual
--   2. salvar_empresa grava a taxa FISCAL e recusa FISCAIS sem taxa
--   3. sinc_empresa_para_legado leva FISCAL e GALLERY pelas duas taxas
--   4. conferir_sincronizacao_empresas compara a taxa FISCAL
--   5. empresas_produtos_derivados (C0) segue as duas taxas
-- sinc_empresa_produtos (cadastro atual → novo) fica como está: o cadastro atual é só leitura desde a B6.
-- Pode ser reaplicada.

-- 1. Coluna e carga -------------------------------------------------------------------------------
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS taxa_fiscal BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.empresas.taxa_fiscal IS 'Empresa da FISCAIS com taxa FISCAL (e-docs); vira o produto FISCAL';
COMMENT ON COLUMN public.empresas.taxa_gallery IS 'Empresa da FISCAIS com taxa GALLERY; vira o produto GALLERY';

-- Carga: não volta para o cadastro atual (já é de lá que vem)
SELECT set_config('app.origem', 'carga', true);

UPDATE public.empresas e
   SET taxa_fiscal = f.tem
  FROM (
    SELECT e2.id,
           EXISTS (SELECT 1 FROM public.empresa_produtos p
                    WHERE p.empresa_id = e2.id AND upper(p.produto) = 'FISCAL') AS tem
      FROM public.empresas e2
  ) f
 WHERE f.id = e.id
   AND e.taxa_fiscal IS DISTINCT FROM f.tem;

SELECT set_config('app.origem', '', true);

-- 2. salvar_empresa (versão da 20261216000003 + taxa FISCAL) --------------------------------------
CREATE OR REPLACE FUNCTION public.salvar_empresa(
  p_empresa_id UUID,
  p_dados JSONB,
  p_solucoes JSONB DEFAULT NULL,
  p_grupos UUID[] DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  d JSONB := COALESCE(p_dados, '{}'::jsonb);
  v_id UUID := p_empresa_id;
  v_criada BOOLEAN := p_empresa_id IS NULL;
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_restricao TEXT;
  v_item JSONB;
  v_codigo TEXT;
  v_solucao UUID;
  v_aberta empresas_solucoes%ROWTYPE;
  v_reaberto UUID;
  v_projeto BOOLEAN;
  v_justificativa TEXT;
  v_motivo TEXT;
  v_vigencia DATE;
  v_banco RECORD;
BEGIN
  IF NOT has_screen_permission('empresas'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para editar empresas.' USING ERRCODE = '42501';
  END IF;

  -- Obrigatórios: na criação sempre; na edição, quando a chave vem
  IF (v_criada OR d ? 'nome_completo') AND NULLIF(btrim(d->>'nome_completo'), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o nome completo da empresa.' USING ERRCODE = '22023';
  END IF;
  IF (v_criada OR d ? 'nome_abreviado') AND NULLIF(btrim(d->>'nome_abreviado'), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o nome abreviado da empresa.' USING ERRCODE = '22023';
  END IF;
  IF (v_criada OR d ? 'email_gestor') AND NULLIF(btrim(d->>'email_gestor'), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o e-mail do Customer Success.' USING ERRCODE = '22023';
  END IF;

  -- D-12: o contrato não pode passar a começar depois de um banco ativo (mesma regra
  -- do cadastro atual; só quando a data muda, para cadastro antigo incoerente continuar editável)
  IF NOT v_criada AND d ? 'vigencia_inicio' THEN
    v_vigencia := NULLIF(btrim(d->>'vigencia_inicio'), '')::date;
    IF v_vigencia IS NOT NULL
       AND v_vigencia IS DISTINCT FROM (SELECT vigencia_inicio FROM empresas WHERE id = v_id) THEN
      SELECT nome, inicio_vigencia INTO v_banco
        FROM bancos_horas
       WHERE empresa_id = v_id AND ativo AND NOT espelha_legado
         AND inicio_vigencia < date_trunc('month', v_vigencia)::date
       ORDER BY inicio_vigencia
       LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'O banco "%" começa em %, antes do novo início da vigência do contrato (%). Ajuste o início desse banco antes de mudar a vigência.',
          v_banco.nome, to_char(v_banco.inicio_vigencia, 'MM/YYYY'), to_char(v_vigencia, 'DD/MM/YYYY')
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  BEGIN
    IF v_criada THEN
      -- Sem histórico no legado: nasce no modelo múltiplo
      INSERT INTO empresas (nome_completo, nome_abreviado, email_gestor, status, data_status, modelo_calculo)
      VALUES (upper(btrim(d->>'nome_completo')), upper(btrim(d->>'nome_abreviado')),
              lower(btrim(d->>'email_gestor')), 'ativo', NOW(), 'multiplo')
      RETURNING id INTO v_id;

      INSERT INTO empresas_informacoes_contrato (empresa_id) VALUES (v_id)
      ON CONFLICT (empresa_id) DO NOTHING;

      -- Organização do Aranda = nome completo, como na criação pela sincronização
      INSERT INTO empresas_organizacoes_aranda (empresa_id, nome_organizacao)
      VALUES (v_id, upper(btrim(d->>'nome_completo')))
      ON CONFLICT ((lower(trim(nome_organizacao)))) WHERE ativo DO NOTHING;
    ELSIF NOT EXISTS (SELECT 1 FROM empresas WHERE id = v_id) THEN
      RAISE EXCEPTION 'Empresa não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    UPDATE empresas SET
      nome_completo = CASE WHEN d ? 'nome_completo' THEN upper(btrim(d->>'nome_completo')) ELSE nome_completo END,
      nome_abreviado = CASE WHEN d ? 'nome_abreviado' THEN upper(btrim(d->>'nome_abreviado')) ELSE nome_abreviado END,
      grupo_empresarial = CASE WHEN d ? 'grupo_empresarial'
                               THEN upper(NULLIF(btrim(d->>'grupo_empresarial'), '')) ELSE grupo_empresarial END,
      email_gestor = CASE WHEN d ? 'email_gestor' THEN lower(btrim(d->>'email_gestor')) ELSE email_gestor END,
      email_comercial = CASE WHEN d ? 'email_comercial' THEN NULLIF(btrim(d->>'email_comercial'), '') ELSE email_comercial END,
      email_tm = CASE WHEN d ? 'email_tm' THEN NULLIF(btrim(d->>'email_tm'), '') ELSE email_tm END,
      vigencia_inicio = CASE WHEN d ? 'vigencia_inicio'
                             THEN NULLIF(btrim(d->>'vigencia_inicio'), '')::date ELSE vigencia_inicio END,
      vigencia_fim = CASE WHEN d ? 'vigencia_fim' THEN NULLIF(btrim(d->>'vigencia_fim'), '')::date ELSE vigencia_fim END,
      observacao = CASE WHEN d ? 'observacao' THEN NULLIF(btrim(d->>'observacao'), '') ELSE observacao END,
      tipo_cobranca = CASE WHEN d ? 'tipo_cobranca'
                           THEN COALESCE(NULLIF(btrim(d->>'tipo_cobranca'), ''), tipo_cobranca) ELSE tipo_cobranca END,
      taxa_gallery = CASE WHEN d ? 'taxa_gallery' THEN COALESCE((d->>'taxa_gallery')::boolean, taxa_gallery) ELSE taxa_gallery END,
      taxa_fiscal = CASE WHEN d ? 'taxa_fiscal' THEN COALESCE((d->>'taxa_fiscal')::boolean, taxa_fiscal) ELSE taxa_fiscal END,
      tipo_book = CASE WHEN d ? 'tipo_book' THEN COALESCE(NULLIF(btrim(d->>'tipo_book'), ''), tipo_book) ELSE tipo_book END,
      template_padrao = CASE WHEN d ? 'template_padrao' THEN NULLIF(btrim(d->>'template_padrao'), '') ELSE template_padrao END,
      link_sharepoint = CASE WHEN d ? 'link_sharepoint' THEN NULLIF(btrim(d->>'link_sharepoint'), '') ELSE link_sharepoint END,
      book_personalizado = CASE WHEN d ? 'book_personalizado'
                                THEN COALESCE((d->>'book_personalizado')::boolean, book_personalizado) ELSE book_personalizado END,
      book_anexo = CASE WHEN d ? 'book_anexo' THEN COALESCE((d->>'book_anexo')::boolean, book_anexo) ELSE book_anexo END,
      empresa_consolidadora_id = CASE WHEN d ? 'empresa_consolidadora_id'
                                      THEN NULLIF(btrim(d->>'empresa_consolidadora_id'), '')::uuid
                                      ELSE empresa_consolidadora_id END,
      meta_sla_percentual = CASE WHEN d ? 'meta_sla_percentual'
                                 THEN NULLIF(btrim(d->>'meta_sla_percentual'), '')::numeric ELSE meta_sla_percentual END,
      quantidade_minima_chamados_sla = CASE WHEN d ? 'quantidade_minima_chamados_sla'
                                            THEN NULLIF(btrim(d->>'quantidade_minima_chamados_sla'), '')::integer
                                            ELSE quantidade_minima_chamados_sla END
    WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_restricao = CONSTRAINT_NAME;
    IF v_restricao = 'empresas_nome_completo_uq' THEN
      RAISE EXCEPTION 'Já existe uma empresa com o nome completo "%".', upper(btrim(d->>'nome_completo'))
        USING ERRCODE = '23505';
    ELSIF v_restricao = 'empresas_nome_abreviado_uq' THEN
      RAISE EXCEPTION 'Já existe uma empresa com o nome abreviado "%".', upper(btrim(d->>'nome_abreviado'))
        USING ERRCODE = '23505';
    END IF;
    RAISE;
  END;

  -- Soluções: contratar abre período (ou reabre o cancelado hoje), cancelar encerra hoje
  IF p_solucoes IS NOT NULL THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_solucoes) LOOP
      v_codigo := upper(btrim(v_item->>'codigo'));
      SELECT id INTO v_solucao FROM solucoes WHERE codigo = v_codigo AND ativo;
      IF v_solucao IS NULL THEN
        RAISE EXCEPTION 'Solução desconhecida: %.', v_codigo USING ERRCODE = '22023';
      END IF;

      SELECT * INTO v_aberta FROM empresas_solucoes
       WHERE empresa_id = v_id AND solucao_id = v_solucao AND data_cancelamento IS NULL;

      IF COALESCE((v_item->>'contratada')::boolean, TRUE) THEN
        IF v_aberta.id IS NULL THEN
          SELECT id INTO v_reaberto FROM empresas_solucoes
           WHERE empresa_id = v_id AND solucao_id = v_solucao AND data_cancelamento >= v_hoje
           ORDER BY data_inicio DESC LIMIT 1;
          IF v_reaberto IS NOT NULL THEN
            UPDATE empresas_solucoes SET data_cancelamento = NULL, motivo_cancelamento = NULL
             WHERE id = v_reaberto;
          ELSE
            -- Solução nova entra com AMS. Na empresa nova, começa na vigência do contrato.
            INSERT INTO empresas_solucoes (empresa_id, solucao_id, tem_ams, em_projeto, data_inicio)
            SELECT v_id, v_solucao, TRUE, FALSE,
                   CASE WHEN v_criada THEN COALESCE(e.vigencia_inicio, v_hoje) ELSE v_hoje END
              FROM empresas e WHERE e.id = v_id;
          END IF;
          SELECT * INTO v_aberta FROM empresas_solucoes
           WHERE empresa_id = v_id AND solucao_id = v_solucao AND data_cancelamento IS NULL;
        END IF;

        v_projeto := CASE WHEN v_item ? 'em_projeto'
                          THEN COALESCE((v_item->>'em_projeto')::boolean, v_aberta.em_projeto)
                          ELSE v_aberta.em_projeto END;
        v_justificativa := CASE WHEN v_item ? 'justificativa_projeto'
                                THEN NULLIF(btrim(v_item->>'justificativa_projeto'), '')
                                ELSE v_aberta.justificativa_projeto END;
        IF v_projeto AND v_justificativa IS NULL THEN
          RAISE EXCEPTION 'Explique brevemente o projeto de %.', v_codigo USING ERRCODE = '22023';
        END IF;

        UPDATE empresas_solucoes
           SET tem_ams = COALESCE((v_item->>'tem_ams')::boolean, tem_ams),
               em_projeto = v_projeto,
               justificativa_projeto = CASE WHEN v_projeto THEN v_justificativa END
         WHERE id = v_aberta.id
           AND (tem_ams, em_projeto, justificativa_projeto) IS DISTINCT FROM
               (COALESCE((v_item->>'tem_ams')::boolean, tem_ams), v_projeto,
                CASE WHEN v_projeto THEN v_justificativa END);
      ELSIF v_aberta.id IS NOT NULL THEN
        v_motivo := NULLIF(btrim(v_item->>'motivo_cancelamento'), '');
        IF v_motivo IS NULL THEN
          RAISE EXCEPTION 'Informe o motivo do cancelamento de %.', v_codigo USING ERRCODE = '22023';
        END IF;
        UPDATE empresas_solucoes
           SET data_cancelamento = GREATEST(v_hoje, data_inicio), motivo_cancelamento = v_motivo
         WHERE id = v_aberta.id;
      END IF;
    END LOOP;
  END IF;

  -- FISCAIS contratada precisa da taxa FISCAL (e-docs), da GALLERY ou das duas
  IF EXISTS (SELECT 1 FROM empresas e
              WHERE e.id = v_id AND NOT e.taxa_fiscal AND NOT e.taxa_gallery
                AND EXISTS (SELECT 1 FROM empresas_solucoes es JOIN solucoes s ON s.id = es.solucao_id
                             WHERE es.empresa_id = v_id AND s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL)) THEN
    RAISE EXCEPTION 'Marque a taxa FISCAL (e-docs), a taxa GALLERY ou as duas na solução FISCAIS.' USING ERRCODE = '22023';
  END IF;

  -- Grupos de responsáveis
  IF p_grupos IS NOT NULL THEN
    DELETE FROM empresa_grupos
     WHERE empresa_id = v_id AND (grupo_id IS NULL OR grupo_id <> ALL (p_grupos));
    INSERT INTO empresa_grupos (empresa_id, grupo_id)
    SELECT DISTINCT v_id, g FROM unnest(p_grupos) AS g WHERE g IS NOT NULL
    ON CONFLICT (empresa_id, grupo_id) DO NOTHING;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.salvar_empresa(UUID, JSONB, JSONB, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_empresa(UUID, JSONB, JSONB, UUID[]) TO authenticated, service_role;

-- 3. Soluções → produtos do cadastro atual pelas duas taxas (versão da 20261216000004) -----------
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

  -- FISCAL pela taxa FISCAL (e-docs), GALLERY pela taxa GALLERY; sem FISCAIS, nenhum dos dois
  IF v_fiscais AND e.taxa_fiscal THEN
    INSERT INTO empresa_produtos (empresa_id, produto)
    SELECT p_empresa_id, 'FISCAL'
     WHERE NOT EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'FISCAL');
  ELSE
    DELETE FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'FISCAL';
  END IF;

  IF v_fiscais AND e.taxa_gallery THEN
    INSERT INTO empresa_produtos (empresa_id, produto)
    SELECT p_empresa_id, 'GALLERY'
     WHERE NOT EXISTS (SELECT 1 FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'GALLERY');
  ELSE
    DELETE FROM empresa_produtos WHERE empresa_id = p_empresa_id AND upper(produto) = 'GALLERY';
  END IF;

  PERFORM set_config('app.origem', v_origem_anterior, true);
END;
$$;

REVOKE ALL ON FUNCTION public.sinc_empresa_para_legado(UUID) FROM PUBLIC, anon, authenticated;

-- 4. Conferência com a taxa FISCAL (versão da 20261216000004) --------------------------------------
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
      EXISTS (SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) = 'GALLERY')::text),
     ('taxa_fiscal', (s.fiscais AND e.taxa_fiscal)::text,
      EXISTS (SELECT 1 FROM empresa_produtos p WHERE p.empresa_id = e.id AND upper(p.produto) = 'FISCAL')::text)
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

-- 5. Produtos derivados pelas duas taxas ------------------------------------------------------------
CREATE OR REPLACE VIEW public.empresas_produtos_derivados WITH (security_invoker = true) AS
SELECT es.empresa_id, 'COMEX'::text AS produto
  FROM public.empresas_solucoes es
  JOIN public.solucoes s ON s.id = es.solucao_id
 WHERE s.codigo = 'COMEX' AND es.data_cancelamento IS NULL
UNION
SELECT es.empresa_id, 'FISCAL'::text AS produto
  FROM public.empresas_solucoes es
  JOIN public.solucoes s ON s.id = es.solucao_id
  JOIN public.empresas e ON e.id = es.empresa_id
 WHERE s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL AND e.taxa_fiscal
UNION
SELECT es.empresa_id, 'GALLERY'::text AS produto
  FROM public.empresas_solucoes es
  JOIN public.solucoes s ON s.id = es.solucao_id
  JOIN public.empresas e ON e.id = es.empresa_id
 WHERE s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL AND e.taxa_gallery;

COMMENT ON VIEW public.empresas_produtos_derivados IS
  'Produtos do legado (COMEX, FISCAL, GALLERY) calculados das soluções vigentes e das taxas da FISCAIS; substitui empresa_produtos na Fase 7';

REVOKE ALL ON public.empresas_produtos_derivados FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.empresas_produtos_derivados TO authenticated, service_role;
