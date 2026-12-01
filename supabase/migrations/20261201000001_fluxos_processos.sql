-- =====================================================================
-- Fluxos de Processos: tela real do protótipo /prototipos/fluxos-processos
--
--   processos_grupos      árvore de grupos (pasta dentro de pasta); o processo fica
--                         num grupo folha
--   processos_cargos      cargos e equipes: raias do fluxo, colunas do RACI e dono
--   processos             um por processo: dados, fluxo BPMN (nós e arestas do
--                         editor, com a documentação e o RACI de cada etapa) e mapa
--                         mental, em JSONB. Status e versão só mudam por
--                         processo_mudar_status; publicado não é alterado.
--   processos_versoes     histórico: uma linha por versão; ao publicar guarda o
--                         retrato do processo (conteudo)
--   processos-anexos      bucket privado dos anexos das etapas; os arquivos não são
--                         apagados porque as versões publicadas apontam para eles
--   processo_mudar_status enviar_revisao, devolver, publicar e nova_versao. Quem tem
--                         Edição na tela aprova e publica (decisão de 01/12/2026).
--   tela fluxos_processos registrada, com Edição para Administradores
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tela (as políticas abaixo dependem da chave)
-- ---------------------------------------------------------------------

INSERT INTO screens (key, name, description, category, route) VALUES
  ('fluxos_processos', 'Fluxos de Processos',
   'Desenho, documentação, matriz RACI e versões dos processos', 'Processos', '/admin/fluxos-processos')
ON CONFLICT (key) DO NOTHING;

INSERT INTO screen_permissions (group_id, screen_key, permission_level)
SELECT ug.id, 'fluxos_processos', 'edit'
  FROM user_groups ug
 WHERE ug.name = 'Administradores'
   AND NOT EXISTS (SELECT 1 FROM screen_permissions sp WHERE sp.group_id = ug.id AND sp.screen_key = 'fluxos_processos');

-- ---------------------------------------------------------------------
-- 2. Tabelas
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS processos_grupos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Nulo = raiz da árvore
  pai_id UUID REFERENCES processos_grupos(id) ON DELETE RESTRICT,
  nome TEXT NOT NULL CHECK (length(trim(nome)) > 0),
  -- Posição entre os irmãos
  ordem INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS processos_grupos_pai_idx ON processos_grupos (pai_id, ordem);

CREATE TABLE IF NOT EXISTS processos_cargos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL UNIQUE CHECK (length(trim(nome)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS processos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo_id UUID NOT NULL REFERENCES processos_grupos(id) ON DELETE RESTRICT,
  -- "2.3"; nulo nos processos do ARPO que não têm código
  codigo TEXT CHECK (codigo IS NULL OR length(trim(codigo)) > 0),
  nome TEXT NOT NULL CHECK (length(trim(nome)) > 0),
  -- Posição no grupo; nulo na gravação = fim do grupo (processos_definir_ordem)
  ordem INTEGER NOT NULL,
  dono_cargo_id UUID REFERENCES processos_cargos(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'em_revisao', 'publicado')),
  versao TEXT NOT NULL DEFAULT '0.1' CHECK (versao ~ '^[0-9]+\.[0-9]+$'),
  objetivo TEXT NOT NULL DEFAULT '',
  escopo TEXT NOT NULL DEFAULT '',
  gatilho TEXT NOT NULL DEFAULT '',
  indicadores TEXT[] NOT NULL DEFAULT '{}',
  regras TEXT[] NOT NULL DEFAULT '{}',
  -- Nós e arestas do editor (React Flow). Cargo da raia, processo do link e RACI
  -- apontam para os ids de processos_cargos e processos.
  fluxo JSONB NOT NULL DEFAULT '{"nodes": [], "edges": []}'::jsonb
    CHECK (jsonb_typeof(fluxo -> 'nodes') = 'array' AND jsonb_typeof(fluxo -> 'edges') = 'array'),
  -- Árvore do mapa mental; nulo = gerado do fluxo ao abrir a aba
  mapa_mental JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS processos_codigo_uq ON processos (codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS processos_grupo_idx ON processos (grupo_id, ordem);
CREATE INDEX IF NOT EXISTS processos_dono_idx ON processos (dono_cargo_id);

CREATE TABLE IF NOT EXISTS processos_versoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  processo_id UUID NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
  versao TEXT NOT NULL CHECK (versao ~ '^[0-9]+\.[0-9]+$'),
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'em_revisao', 'publicado')),
  observacao TEXT NOT NULL DEFAULT '',
  -- Nulo na carga do ARPO
  autor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  data TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Retrato do processo (dados, fluxo e mapa) no momento da publicação
  conteudo JSONB,
  CONSTRAINT processos_versoes_uq UNIQUE (processo_id, versao)
);
CREATE INDEX IF NOT EXISTS processos_versoes_autor_idx ON processos_versoes (autor_id);

-- ---------------------------------------------------------------------
-- 3. Gatilhos
-- ---------------------------------------------------------------------

DO $$
DECLARE
  v_tabela TEXT;
BEGIN
  FOREACH v_tabela IN ARRAY ARRAY['processos_grupos', 'processos_cargos', 'processos'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_autoria ON %1$I', v_tabela);
    EXECUTE format('CREATE TRIGGER trg_%1$s_autoria BEFORE INSERT OR UPDATE ON %1$I FOR EACH ROW EXECUTE FUNCTION definir_autoria()', v_tabela);
  END LOOP;
END $$;

-- Processo novo entra no fim do grupo
CREATE OR REPLACE FUNCTION public.processos_definir_ordem()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.ordem IS NULL THEN
    SELECT COALESCE(max(ordem) + 1, 0) INTO NEW.ordem FROM processos WHERE grupo_id = NEW.grupo_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_processos_ordem ON processos;
CREATE TRIGGER trg_processos_ordem BEFORE INSERT ON processos
  FOR EACH ROW EXECUTE FUNCTION processos_definir_ordem();

-- Primeira versão do processo. A carga define app.observacao.
CREATE OR REPLACE FUNCTION public.processos_registrar_criacao()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO processos_versoes (processo_id, versao, status, observacao, autor_id)
  VALUES (NEW.id, NEW.versao, NEW.status,
          COALESCE(NULLIF(current_setting('app.observacao', true), ''), 'Processo criado'),
          (SELECT auth.uid()));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_processos_criacao ON processos;
CREATE TRIGGER trg_processos_criacao AFTER INSERT ON processos
  FOR EACH ROW EXECUTE FUNCTION processos_registrar_criacao();

-- Status e versão só mudam por processo_mudar_status; publicado não muda
CREATE OR REPLACE FUNCTION public.processos_proteger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_autoria TEXT[] := ARRAY['created_at', 'created_by', 'updated_at', 'updated_by'];
BEGIN
  IF COALESCE(current_setting('app.mudando_status', true), '') = 'sim' THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.versao IS DISTINCT FROM OLD.versao THEN
    RAISE EXCEPTION 'O status e a versão do processo só mudam pelo fluxo de aprovação.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'publicado' AND (to_jsonb(NEW) - v_autoria) IS DISTINCT FROM (to_jsonb(OLD) - v_autoria) THEN
    RAISE EXCEPTION 'Processo publicado não pode ser alterado. Crie uma nova versão.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_processos_proteger ON processos;
CREATE TRIGGER trg_processos_proteger BEFORE UPDATE ON processos
  FOR EACH ROW EXECUTE FUNCTION processos_proteger();

REVOKE EXECUTE ON FUNCTION public.processos_definir_ordem() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.processos_registrar_criacao() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.processos_proteger() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------

ALTER TABLE processos_grupos ENABLE ROW LEVEL SECURITY;
ALTER TABLE processos_cargos ENABLE ROW LEVEL SECURITY;
ALTER TABLE processos ENABLE ROW LEVEL SECURITY;
ALTER TABLE processos_versoes ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_tabela TEXT;
  v_acao TEXT;
BEGIN
  FOREACH v_tabela IN ARRAY ARRAY['processos_grupos', 'processos_cargos', 'processos', 'processos_versoes'] LOOP
    FOREACH v_acao IN ARRAY ARRAY['select', 'insert', 'update', 'delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', v_tabela || '_' || v_acao, v_tabela);
    END LOOP;
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (has_screen_permission(%L::text, %L::text))',
                   v_tabela || '_select', v_tabela, 'fluxos_processos', 'view');
  END LOOP;

  -- Grupos e cargos: quem edita a tela (a FK impede excluir o que está em uso)
  FOREACH v_tabela IN ARRAY ARRAY['processos_grupos', 'processos_cargos'] LOOP
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (has_screen_permission(%L::text, %L::text))',
                   v_tabela || '_insert', v_tabela, 'fluxos_processos', 'edit');
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (has_screen_permission(%L::text, %L::text)) WITH CHECK (has_screen_permission(%L::text, %L::text))',
                   v_tabela || '_update', v_tabela, 'fluxos_processos', 'edit', 'fluxos_processos', 'edit');
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO authenticated USING (has_screen_permission(%L::text, %L::text))',
                   v_tabela || '_delete', v_tabela, 'fluxos_processos', 'edit');
  END LOOP;
END $$;

-- Processo: nasce rascunho 0.1; o resto do ciclo é processo_mudar_status
CREATE POLICY "processos_insert" ON processos
  FOR INSERT TO authenticated
  WITH CHECK (has_screen_permission('fluxos_processos'::text, 'edit'::text)
              AND status = 'rascunho' AND versao = '0.1');
CREATE POLICY "processos_update" ON processos
  FOR UPDATE TO authenticated
  USING (has_screen_permission('fluxos_processos'::text, 'edit'::text))
  WITH CHECK (has_screen_permission('fluxos_processos'::text, 'edit'::text));
-- Só o rascunho que nunca teve versão publicada
CREATE POLICY "processos_delete" ON processos
  FOR DELETE TO authenticated
  USING (has_screen_permission('fluxos_processos'::text, 'edit'::text)
         AND status = 'rascunho'
         AND NOT EXISTS (SELECT 1 FROM processos_versoes v
                          WHERE v.processo_id = processos.id AND v.status = 'publicado'));

-- processos_versoes: só leitura pela API; gravação pelas funções (SECURITY DEFINER)

-- ---------------------------------------------------------------------
-- 5. Anexos das etapas (Storage)
-- ---------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('processos-anexos', 'processos-anexos', false, 20971520)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "processos_anexos_select" ON storage.objects;
DROP POLICY IF EXISTS "processos_anexos_insert" ON storage.objects;
DROP POLICY IF EXISTS "processos_anexos_update" ON storage.objects;
DROP POLICY IF EXISTS "processos_anexos_delete" ON storage.objects;
CREATE POLICY "processos_anexos_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'processos-anexos' AND public.has_screen_permission('fluxos_processos'::text, 'view'::text));
CREATE POLICY "processos_anexos_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'processos-anexos' AND public.has_screen_permission('fluxos_processos'::text, 'edit'::text));
-- Sem UPDATE nem DELETE: as versões publicadas apontam para os arquivos

-- ---------------------------------------------------------------------
-- 6. Aprovação
-- ---------------------------------------------------------------------

-- p_acao: enviar_revisao (rascunho → em_revisao), devolver (em_revisao → rascunho),
--   publicar (em_revisao → publicado, guarda o retrato) e nova_versao
--   (publicado → rascunho na versão seguinte: 1.0 → 1.1).
-- p_observacao: nula = texto padrão da ação.
CREATE OR REPLACE FUNCTION public.processo_mudar_status(p_processo_id UUID, p_acao TEXT, p_observacao TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_p processos%ROWTYPE;
  v_de TEXT;
  v_para TEXT;
  v_padrao TEXT;
  v_versao TEXT;
  v_obs TEXT;
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para alterar o status do processo.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  CASE p_acao
    WHEN 'enviar_revisao' THEN v_de := 'rascunho';   v_para := 'em_revisao'; v_padrao := 'Enviado para revisão';
    WHEN 'devolver'       THEN v_de := 'em_revisao'; v_para := 'rascunho';   v_padrao := 'Devolvido para ajustes';
    WHEN 'publicar'       THEN v_de := 'em_revisao'; v_para := 'publicado';  v_padrao := 'Aprovado e publicado';
    WHEN 'nova_versao'    THEN v_de := 'publicado';  v_para := 'rascunho';   v_padrao := 'Nova versão em elaboração';
    ELSE RAISE EXCEPTION 'Ação desconhecida: %', p_acao USING ERRCODE = 'invalid_parameter_value';
  END CASE;

  SELECT * INTO v_p FROM processos WHERE id = p_processo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Processo não encontrado.' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_p.status <> v_de THEN
    RAISE EXCEPTION 'O processo está em "%" e esta ação vale só para "%".', v_p.status, v_de
      USING ERRCODE = 'check_violation';
  END IF;

  v_obs := COALESCE(NULLIF(trim(p_observacao), ''), v_padrao);
  v_versao := CASE WHEN p_acao = 'nova_versao'
                   THEN split_part(v_p.versao, '.', 1) || '.' || (split_part(v_p.versao, '.', 2)::int + 1)
                   ELSE v_p.versao END;

  PERFORM set_config('app.mudando_status', 'sim', true);
  UPDATE processos SET status = v_para, versao = v_versao WHERE id = p_processo_id;
  PERFORM set_config('app.mudando_status', '', true);

  IF p_acao = 'nova_versao' THEN
    INSERT INTO processos_versoes (processo_id, versao, status, observacao, autor_id)
    VALUES (p_processo_id, v_versao, v_para, v_obs, (SELECT auth.uid()));
  ELSE
    UPDATE processos_versoes
       SET status = v_para,
           observacao = v_obs,
           autor_id = (SELECT auth.uid()),
           data = NOW(),
           conteudo = CASE WHEN p_acao = 'publicar' THEN jsonb_build_object(
             'codigo', v_p.codigo, 'nome', v_p.nome, 'grupo_id', v_p.grupo_id,
             'dono_cargo_id', v_p.dono_cargo_id, 'objetivo', v_p.objetivo, 'escopo', v_p.escopo,
             'gatilho', v_p.gatilho, 'indicadores', to_jsonb(v_p.indicadores),
             'regras', to_jsonb(v_p.regras), 'fluxo', v_p.fluxo, 'mapa_mental', v_p.mapa_mental)
           ELSE conteudo END
     WHERE processo_id = p_processo_id AND versao = v_versao;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.processo_mudar_status(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.processo_mudar_status(UUID, TEXT, TEXT) TO authenticated, service_role;
