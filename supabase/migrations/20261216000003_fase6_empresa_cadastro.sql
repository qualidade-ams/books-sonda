-- Fase 6, B2: a tela Empresas passa a editar o cadastro (Modelagem_Fase6.md, seção 4)
--
--   1. empresas.tipo_cobranca (P4) e empresas.taxa_gallery (P7), carregadas do cadastro atual
--   2. nome completo e nome abreviado únicos sem diferenciar maiúsculas (RE-01/RE-02)
--   3. empresas.id gerado sozinho (nova empresa nasce na tela nova)
--   4. alterar_status_empresa: inativar inativa os contatos e encerra as taxas na mesma
--      transação (RE-06 a RE-09)
--   5. salvar_empresa: identidade, Book, soluções e grupos numa transação só
--   6. empresa_anexos aceita a permissão da tela Empresas
--
-- Reaplicável. Teste: supabase/tests/fase6_02_empresa_cadastro.test.sql
-- A sincronização invertida (empresas → empresas_clientes) vem na migration seguinte (B3).

-- 1. Colunas novas ---------------------------------------------------------------------
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS tipo_cobranca TEXT NOT NULL DEFAULT 'banco_horas';
ALTER TABLE public.empresas DROP CONSTRAINT IF EXISTS empresas_tipo_cobranca_check;
ALTER TABLE public.empresas ADD CONSTRAINT empresas_tipo_cobranca_check
  CHECK (tipo_cobranca IN ('banco_horas', 'ticket', 'outros'));

-- "Taxa GALLERY" da solução FISCAIS até a Fase 7: o legado guarda GALLERY como produto
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS taxa_gallery BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.empresas.tipo_cobranca IS 'Tipo de cobrança (banco_horas, ticket, outros); vai para empresas_clientes.tipo_cobranca';
COMMENT ON COLUMN public.empresas.taxa_gallery IS 'Empresa da FISCAIS com taxa GALLERY; vira o produto GALLERY em empresa_produtos até a Fase 7';

SELECT set_config('app.origem', 'carga', true);

UPDATE public.empresas e
   SET tipo_cobranca = COALESCE(c.tipo_cobranca::text, 'banco_horas')
  FROM public.empresas_clientes c
 WHERE c.id = e.id
   AND e.tipo_cobranca IS DISTINCT FROM COALESCE(c.tipo_cobranca::text, 'banco_horas');

UPDATE public.empresas e
   SET taxa_gallery = g.tem
  FROM (
    SELECT e2.id,
           EXISTS (SELECT 1 FROM public.empresa_produtos p
                    WHERE p.empresa_id = e2.id AND upper(p.produto) = 'GALLERY') AS tem
      FROM public.empresas e2
  ) g
 WHERE g.id = e.id
   AND e.taxa_gallery IS DISTINCT FROM g.tem;

SELECT set_config('app.origem', '', true);

-- 2. Nomes únicos ------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS empresas_nome_completo_uq ON public.empresas (lower(btrim(nome_completo)));
CREATE UNIQUE INDEX IF NOT EXISTS empresas_nome_abreviado_uq ON public.empresas (lower(btrim(nome_abreviado)));

-- 3. id gerado sozinho -------------------------------------------------------------------
ALTER TABLE public.empresas ALTER COLUMN id SET DEFAULT gen_random_uuid();

-- 4. Status --------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alterar_status_empresa(
  p_empresa_id UUID,
  p_status TEXT,
  p_justificativa TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_justificativa TEXT := NULLIF(btrim(p_justificativa), '');
  v_hoje DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_atual TEXT;
BEGIN
  IF NOT has_screen_permission('empresas'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para editar empresas.' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('ativo', 'inativo') THEN
    RAISE EXCEPTION 'Status inválido: %. Use ativo ou inativo.', p_status USING ERRCODE = '22023';
  END IF;
  IF p_status = 'inativo' AND v_justificativa IS NULL THEN
    RAISE EXCEPTION 'Informe a justificativa da inativação.' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_atual FROM empresas WHERE id = p_empresa_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF v_atual = p_status THEN
    RETURN;
  END IF;

  UPDATE empresas
     SET status = p_status, data_status = NOW(), descricao_status = v_justificativa
   WHERE id = p_empresa_id;

  -- RE-08 e RE-09: mesma regra da tela atual, agora na mesma transação
  IF p_status = 'inativo' THEN
    UPDATE clientes
       SET status = 'inativo', data_status = NOW(), descricao_status = v_justificativa
     WHERE empresa_id = p_empresa_id AND status = 'ativo';

    UPDATE taxas_clientes
       SET vigencia_fim = GREATEST(v_hoje, vigencia_inicio)
     WHERE cliente_id = p_empresa_id
       AND (vigencia_fim IS NULL OR vigencia_fim > v_hoje);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.alterar_status_empresa(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.alterar_status_empresa(UUID, TEXT, TEXT) TO authenticated, service_role;

-- 5. Salvar --------------------------------------------------------------------------------
-- p_empresa_id nulo cria a empresa. Em p_dados, só as chaves presentes mudam (chave com
-- texto vazio limpa o campo opcional). p_solucoes: [{codigo, contratada, tem_ams,
-- em_projeto, justificativa_projeto, motivo_cancelamento}]. p_grupos nulo não mexe nos
-- grupos; um array troca o conjunto. O status muda só por alterar_status_empresa.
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

-- 6. Anexos: a tela nova envia e exclui. Até a tela atual virar só leitura (B6), as duas
--    permissões valem; a migration A garante que quem edita a atual edita a nova.
DROP POLICY IF EXISTS empresa_anexos_select_policy ON public.empresa_anexos;
DROP POLICY IF EXISTS empresa_anexos_insert_policy ON public.empresa_anexos;
DROP POLICY IF EXISTS empresa_anexos_update_policy ON public.empresa_anexos;
DROP POLICY IF EXISTS empresa_anexos_delete_policy ON public.empresa_anexos;

CREATE POLICY empresa_anexos_select_policy ON public.empresa_anexos
  FOR SELECT TO authenticated
  USING (has_screen_permission('empresas'::text, 'view'::text)
         OR has_screen_permission('empresas_clientes'::character varying, 'view'::character varying));
CREATE POLICY empresa_anexos_insert_policy ON public.empresa_anexos
  FOR INSERT TO authenticated
  WITH CHECK (has_screen_permission('empresas'::text, 'edit'::text)
              OR has_screen_permission('empresas_clientes'::character varying, 'edit'::character varying));
CREATE POLICY empresa_anexos_update_policy ON public.empresa_anexos
  FOR UPDATE TO authenticated
  USING (has_screen_permission('empresas'::text, 'edit'::text)
         OR has_screen_permission('empresas_clientes'::character varying, 'edit'::character varying))
  WITH CHECK (has_screen_permission('empresas'::text, 'edit'::text)
              OR has_screen_permission('empresas_clientes'::character varying, 'edit'::character varying));
CREATE POLICY empresa_anexos_delete_policy ON public.empresa_anexos
  FOR DELETE TO authenticated
  USING (has_screen_permission('empresas'::text, 'edit'::text)
         OR has_screen_permission('empresas_clientes'::character varying, 'edit'::character varying));
