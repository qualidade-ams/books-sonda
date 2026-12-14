-- =====================================================================
-- Falhas da sincronização de empresas (cadastro atual → novo)
--
-- Caso de origem (11/12/2026): a vigência do contrato da HYPERA PHARMA foi
-- digitada como 07/03/2027, com o banco de horas começando em 09/2026. O
-- cadastro atual gravou, a cópia do banco para o cadastro novo foi recusada
-- (D-12) e o sino mostrou só "Há 1 falha(s)", sem dizer qual nem por quê.
-- Mesmo depois de corrigida, a falha só saía com UPDATE manual.
--
-- 1. D-12 também no cadastro atual: o banco de horas não começa antes do mês
--    de início da vigência do contrato. Barra só quando uma das duas datas
--    muda, para cadastro antigo já incoerente continuar editável.
-- 2. Mensagens com as datas legíveis (MM/AAAA e DD/MM/AAAA).
-- 3. Um aviso por empresa, com o nome dela, o que não foi copiado e o motivo.
-- 4. A falha se resolve sozinha quando a próxima gravação sincroniza sem erro
--    (e o aviso some). Resolver à mão continua funcionando.
-- 5. Reprocessa as falhas abertas e troca o aviso único pelos avisos por empresa.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. D-12 no cadastro atual
-- ---------------------------------------------------------------------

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

DROP TRIGGER IF EXISTS trg_empresas_clientes_validar_vigencia_banco ON empresas_clientes;
CREATE TRIGGER trg_empresas_clientes_validar_vigencia_banco
  BEFORE INSERT OR UPDATE OF vigencia_inicial, inicio_vigencia ON empresas_clientes
  FOR EACH ROW EXECUTE FUNCTION validar_vigencia_banco_legado();

-- ---------------------------------------------------------------------
-- 2. Cadastro novo: mesma regra, mensagem com datas legíveis
--    (resto da função igual à 20261015000003)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validar_banco_horas()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vigencia_contrato DATE;
BEGIN
  -- D-12: o banco não começa antes da vigência do contrato
  SELECT vigencia_inicio INTO v_vigencia_contrato FROM empresas WHERE id = NEW.empresa_id;
  IF v_vigencia_contrato IS NOT NULL AND NEW.inicio_vigencia < date_trunc('month', v_vigencia_contrato)::date THEN
    RAISE EXCEPTION 'O banco "%" começa em %, antes do início da vigência do contrato (%). Ajuste o início do banco ou a vigência do contrato.',
      NEW.nome, to_char(NEW.inicio_vigencia, 'MM/YYYY'), to_char(v_vigencia_contrato, 'DD/MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- RN-14: padrão não é inativado enquanto houver outro banco ativo
    IF OLD.padrao AND OLD.ativo AND NOT NEW.ativo AND EXISTS (
      SELECT 1 FROM bancos_horas WHERE empresa_id = NEW.empresa_id AND id <> NEW.id AND ativo
    ) THEN
      RAISE EXCEPTION 'O Banco padrão não pode ser inativado enquanto a empresa tiver outros bancos ativos.'
        USING ERRCODE = 'check_violation';
    END IF;

    -- Banco que vira padrão não pode ter escopo
    IF NEW.padrao AND NOT OLD.padrao AND EXISTS (SELECT 1 FROM bancos_horas_escopo WHERE banco_id = NEW.id) THEN
      RAISE EXCEPTION 'O banco "%" tem escopo e não pode virar Banco padrão (o padrão recebe o restante).', NEW.nome
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------
-- 3. Aviso por empresa (chave sincronizacao_legado:<registro>)
-- ---------------------------------------------------------------------

-- Abre, atualiza ou resolve o aviso do registro conforme as falhas abertas dele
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

  -- O registro é a empresa, salvo nos reajustes (id do reajuste)
  IF v_falha.tabela_origem = 'banco_horas_reajustes' THEN
    SELECT empresa_id INTO v_empresa FROM banco_horas_reajustes WHERE id::text = p_registro;
  ELSE
    SELECT id INTO v_empresa FROM empresas_clientes WHERE id::text = p_registro;
  END IF;

  v_parte := CASE
    WHEN v_falha.tabela_origem IN ('empresas_clientes (banco)', 'baseline_historico', 'percentual_repasse_historico', 'taxas_clientes')
      THEN 'o banco de horas'
    WHEN v_falha.tabela_origem = 'empresa_produtos' THEN 'os produtos contratados'
    WHEN v_falha.tabela_origem = 'banco_horas_reajustes' THEN 'o reajuste do banco de horas'
    WHEN v_falha.operacao = 'DELETE' THEN 'a exclusão da empresa'
    ELSE 'os dados da empresa'
  END;

  -- Regras do sistema (check_violation e RAISE) já explicam o que ajustar
  v_motivo := CASE
    WHEN v_falha.sqlstate IN ('23514', 'P0001') THEN v_falha.erro
    ELSE 'erro técnico (' || v_falha.sqlstate || '): ' || v_falha.erro
  END;

  v_mensagem := format('Não foi possível copiar %s para o cadastro novo: %s. Corrija na tela Empresas e salve de novo; o aviso some sozinho.',
    v_parte, rtrim(v_motivo, '. '));
  IF v_abertas > 1 THEN
    v_mensagem := v_mensagem || format(' (%s falhas pendentes neste cadastro)', v_abertas);
  END IF;

  PERFORM notificacoes_abrir(
    'sincronizacao_legado_falha',
    'empresas',
    format('%s: alteração não copiada para o cadastro novo', COALESCE(notificacoes_nome_empresa(v_empresa), 'Empresa')),
    v_mensagem,
    '/admin/empresas',
    v_empresa,
    'sincronizacao_legado:' || p_registro,
    jsonb_build_object('registro_id', p_registro, 'abertas', v_abertas)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.registrar_falha_sincronizacao(
  p_tabela TEXT, p_registro TEXT, p_operacao TEXT, p_sqlstate TEXT, p_erro TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Nem o registro da falha pode derrubar a gravação do legado
  BEGIN
    INSERT INTO sincronizacao_legado_falhas (tabela_origem, registro_id, operacao, sqlstate, erro)
    VALUES (p_tabela, p_registro, p_operacao, p_sqlstate, left(p_erro, 1000));
    PERFORM atualizar_notificacao_sincronizacao(p_registro);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
END;
$$;

-- Sincronizou sem erro: as falhas abertas daquela parte do registro estão resolvidas
CREATE OR REPLACE FUNCTION public.resolver_falhas_sincronizacao(p_registro TEXT, p_tabelas TEXT[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF EXISTS (
      SELECT 1 FROM sincronizacao_legado_falhas
       WHERE registro_id = p_registro AND resolvida_em IS NULL
         AND (p_tabelas IS NULL OR tabela_origem = ANY (p_tabelas))
    ) THEN
      UPDATE sincronizacao_legado_falhas
         SET resolvida_em = NOW(), resolvida_por = (SELECT auth.uid())
       WHERE registro_id = p_registro AND resolvida_em IS NULL
         AND (p_tabelas IS NULL OR tabela_origem = ANY (p_tabelas));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
END;
$$;

-- Falha resolvida (sozinha ou à mão): atualiza o aviso daquele registro
CREATE OR REPLACE FUNCTION public.resolver_notificacao_sincronizacao()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM atualizar_notificacao_sincronizacao(NEW.registro_id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sincronizacao_legado_falhas_resolver ON sincronizacao_legado_falhas;
CREATE TRIGGER trg_sincronizacao_legado_falhas_resolver
  AFTER UPDATE OF resolvida_em ON sincronizacao_legado_falhas
  FOR EACH ROW
  WHEN (OLD.resolvida_em IS NULL AND NEW.resolvida_em IS NOT NULL)
  EXECUTE FUNCTION resolver_notificacao_sincronizacao();

-- ---------------------------------------------------------------------
-- 4. Gatilhos de sincronização: resolvem as falhas quando dá certo
--    (iguais aos da 20261015000004 e 20261028000002, mais a resolução)
-- ---------------------------------------------------------------------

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

  -- Empresa e banco em blocos separados: falha no banco não impede a empresa
  BEGIN
    PERFORM sinc_empresa_do_legado(v_id);
    PERFORM resolver_falhas_sincronizacao(v_id::text, ARRAY['empresas_clientes', 'empresa_produtos']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao('empresas_clientes', v_id::text, TG_OP, SQLSTATE, SQLERRM);
  END;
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

CREATE OR REPLACE FUNCTION public.trg_sinc_empresa_produtos()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD.empresa_id ELSE NEW.empresa_id END;
BEGIN
  BEGIN
    PERFORM sinc_empresa_produtos(v_empresa);
    PERFORM resolver_falhas_sincronizacao(v_empresa::text, ARRAY['empresa_produtos']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao('empresa_produtos', v_empresa::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

-- baseline_historico, percentual_repasse_historico (empresa_id) e taxas_clientes (cliente_id)
CREATE OR REPLACE FUNCTION public.trg_sinc_banco_espelho()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_linha JSONB := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  v_empresa UUID := COALESCE(v_linha ->> 'empresa_id', v_linha ->> 'cliente_id')::uuid;
BEGIN
  BEGIN
    PERFORM sinc_banco_espelho(v_empresa);
    PERFORM resolver_falhas_sincronizacao(v_empresa::text,
      ARRAY['empresas_clientes (banco)', 'baseline_historico', 'percentual_repasse_historico', 'taxas_clientes']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM registrar_falha_sincronizacao(TG_TABLE_NAME, v_empresa::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sinc_reajuste_legado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  v_origem_anterior TEXT := COALESCE(current_setting('app.origem', true), '');
BEGIN
  BEGIN
    PERFORM set_config('app.origem', 'sincronizacao', true);
    PERFORM espelhar_reajuste_legado(v_id, TG_OP = 'DELETE');
    PERFORM set_config('app.origem', v_origem_anterior, true);
    PERFORM resolver_falhas_sincronizacao(v_id::text, ARRAY['banco_horas_reajustes']);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.origem', v_origem_anterior, true);
    PERFORM registrar_falha_sincronizacao(TG_TABLE_NAME, v_id::text, TG_OP, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END;
$$;

-- Funções internas: ninguém chama direto pela API
REVOKE EXECUTE ON FUNCTION
  public.validar_vigencia_banco_legado(),
  public.validar_banco_horas(),
  public.atualizar_notificacao_sincronizacao(TEXT),
  public.registrar_falha_sincronizacao(TEXT, TEXT, TEXT, TEXT, TEXT),
  public.resolver_falhas_sincronizacao(TEXT, TEXT[]),
  public.resolver_notificacao_sincronizacao(),
  public.trg_sinc_empresas_clientes(),
  public.trg_sinc_empresa_produtos(),
  public.trg_sinc_banco_espelho(),
  public.trg_sinc_reajuste_legado()
FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Falhas já abertas: reprocessa as de empresa/banco (a que já foi corrigida
--    se resolve agora) e troca o aviso único pelos avisos por empresa
-- ---------------------------------------------------------------------

DO $$
DECLARE
  v_registro RECORD;
  v_estado TEXT;
  v_erro TEXT;
BEGIN
  FOR v_registro IN
    SELECT DISTINCT f.registro_id, ec.id AS empresa_id
      FROM sincronizacao_legado_falhas f
      JOIN empresas_clientes ec ON ec.id::text = f.registro_id
     WHERE f.resolvida_em IS NULL
       AND f.tabela_origem <> 'banco_horas_reajustes'
  LOOP
    -- Continua falhando: fica aberta, com a causa atual (já na mensagem nova)
    BEGIN
      PERFORM sinc_empresa_do_legado(v_registro.empresa_id);
      PERFORM resolver_falhas_sincronizacao(v_registro.registro_id, ARRAY['empresas_clientes', 'empresa_produtos']);
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_erro = MESSAGE_TEXT;
      UPDATE sincronizacao_legado_falhas SET sqlstate = v_estado, erro = left(v_erro, 1000)
       WHERE registro_id = v_registro.registro_id AND resolvida_em IS NULL
         AND tabela_origem IN ('empresas_clientes', 'empresa_produtos');
    END;
    BEGIN
      PERFORM sinc_banco_espelho(v_registro.empresa_id);
      PERFORM resolver_falhas_sincronizacao(v_registro.registro_id,
        ARRAY['empresas_clientes (banco)', 'baseline_historico', 'percentual_repasse_historico', 'taxas_clientes']);
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_erro = MESSAGE_TEXT;
      UPDATE sincronizacao_legado_falhas SET sqlstate = v_estado, erro = left(v_erro, 1000)
       WHERE registro_id = v_registro.registro_id AND resolvida_em IS NULL
         AND tabela_origem IN ('empresas_clientes (banco)', 'baseline_historico', 'percentual_repasse_historico', 'taxas_clientes');
    END;
  END LOOP;

  PERFORM notificacoes_resolver('sincronizacao_legado', 'Substituído pelo aviso por empresa');

  FOR v_registro IN
    SELECT DISTINCT registro_id FROM sincronizacao_legado_falhas WHERE resolvida_em IS NULL
  LOOP
    PERFORM atualizar_notificacao_sincronizacao(v_registro.registro_id);
  END LOOP;
END;
$$;
