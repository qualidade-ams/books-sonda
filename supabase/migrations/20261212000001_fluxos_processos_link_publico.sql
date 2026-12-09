-- =====================================================================
-- Fluxos de Processos: link público por pasta principal
--
-- Cada pasta principal (raiz da árvore) tem um link fixo, só de leitura,
-- que abre sem login os processos daquela pasta na última versão publicada.
-- Rascunho e revisão não aparecem; autoria e observações das versões também
-- não. O link pode ser desativado, reativado ou trocado por um novo.
--
-- Teste: supabase/tests/fluxos_processos_link_publico.test.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS processos_links_publicos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo_id UUID NOT NULL UNIQUE REFERENCES processos_grupos(id) ON DELETE CASCADE,
  -- 32 hexadecimais aleatórios (122 bits do gen_random_uuid)
  token TEXT NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', '')
    CHECK (token ~ '^[0-9a-f]{32}$'),
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_processos_links_publicos_autoria ON processos_links_publicos;
CREATE TRIGGER trg_processos_links_publicos_autoria BEFORE INSERT OR UPDATE ON processos_links_publicos
  FOR EACH ROW EXECUTE FUNCTION definir_autoria();

-- ---------------------------------------------------------------------
-- 2. RLS: quem vê a tela vê o link; quem edita altera
-- ---------------------------------------------------------------------

ALTER TABLE processos_links_publicos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "processos_links_publicos_select" ON processos_links_publicos;
DROP POLICY IF EXISTS "processos_links_publicos_insert" ON processos_links_publicos;
DROP POLICY IF EXISTS "processos_links_publicos_update" ON processos_links_publicos;
DROP POLICY IF EXISTS "processos_links_publicos_delete" ON processos_links_publicos;

CREATE POLICY "processos_links_publicos_select" ON processos_links_publicos
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND has_screen_permission('fluxos_processos'::text, 'view'::text));
CREATE POLICY "processos_links_publicos_insert" ON processos_links_publicos
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND has_screen_permission('fluxos_processos'::text, 'edit'::text));
CREATE POLICY "processos_links_publicos_update" ON processos_links_publicos
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND has_screen_permission('fluxos_processos'::text, 'edit'::text))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND has_screen_permission('fluxos_processos'::text, 'edit'::text));
CREATE POLICY "processos_links_publicos_delete" ON processos_links_publicos
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND has_screen_permission('fluxos_processos'::text, 'edit'::text));

-- ---------------------------------------------------------------------
-- 3. Pasta principal ganha link ao nascer (ou ao virar principal)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.processos_link_publico_criar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.pai_id IS NULL THEN
    INSERT INTO processos_links_publicos (grupo_id) VALUES (NEW.id)
    ON CONFLICT (grupo_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_processos_grupos_link_publico ON processos_grupos;
CREATE TRIGGER trg_processos_grupos_link_publico AFTER INSERT OR UPDATE OF pai_id ON processos_grupos
  FOR EACH ROW EXECUTE FUNCTION processos_link_publico_criar();

REVOKE EXECUTE ON FUNCTION public.processos_link_publico_criar() FROM PUBLIC, anon, authenticated;

-- Pastas principais que já existem
INSERT INTO processos_links_publicos (grupo_id)
SELECT g.id FROM processos_grupos g WHERE g.pai_id IS NULL
ON CONFLICT (grupo_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 4. Desativar, reativar e trocar o link (quem edita a tela)
-- ---------------------------------------------------------------------

-- p_acao: desativar, ativar ou regenerar (token novo; o antigo para de abrir)
CREATE OR REPLACE FUNCTION public.processos_link_publico_alterar(p_grupo_id UUID, p_acao TEXT)
RETURNS processos_links_publicos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link processos_links_publicos%ROWTYPE;
BEGIN
  IF NOT has_screen_permission('fluxos_processos'::text, 'edit'::text) THEN
    RAISE EXCEPTION 'Sem permissão para alterar o link público.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_acao IS NULL OR p_acao NOT IN ('desativar', 'ativar', 'regenerar') THEN
    RAISE EXCEPTION 'Ação desconhecida: %', p_acao USING ERRCODE = 'invalid_parameter_value';
  END IF;

  UPDATE processos_links_publicos
     SET ativo = CASE p_acao WHEN 'desativar' THEN false WHEN 'ativar' THEN true ELSE ativo END,
         token = CASE WHEN p_acao = 'regenerar' THEN replace(gen_random_uuid()::text, '-', '') ELSE token END
   WHERE grupo_id = p_grupo_id
  RETURNING * INTO v_link;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pasta sem link público.' USING ERRCODE = 'no_data_found';
  END IF;
  RETURN v_link;
END;
$$;

REVOKE ALL ON FUNCTION public.processos_link_publico_alterar(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.processos_link_publico_alterar(UUID, TEXT) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Leitura pública pelo token
-- ---------------------------------------------------------------------

-- Pasta principal do token ativo; nulo se o token não existe, está
-- desativado ou a pasta deixou de ser principal. Uso interno.
CREATE OR REPLACE FUNCTION public.processos_publico_raiz(p_token TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.id
    FROM processos_links_publicos l
    JOIN processos_grupos g ON g.id = l.grupo_id
   WHERE p_token ~ '^[0-9a-f]{32}$' AND l.token = p_token AND l.ativo AND g.pai_id IS NULL;
$$;

-- Última versão publicada (com retrato) de cada processo da pasta principal
-- e das subpastas. Uso interno.
CREATE OR REPLACE FUNCTION public.processos_publico_versoes(p_raiz UUID)
RETURNS TABLE (processo_id UUID, grupo_id UUID, ordem INTEGER, versao TEXT, data TIMESTAMPTZ, conteudo JSONB)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH RECURSIVE arvore AS (
    SELECT g.id FROM processos_grupos g WHERE g.id = p_raiz
    UNION ALL
    SELECT g.id FROM processos_grupos g JOIN arvore a ON g.pai_id = a.id
  )
  SELECT DISTINCT ON (p.id) p.id, p.grupo_id, p.ordem, v.versao, v.data, v.conteudo
    FROM processos p
    JOIN processos_versoes v ON v.processo_id = p.id AND v.status = 'publicado' AND v.conteudo IS NOT NULL
   WHERE p.grupo_id IN (SELECT id FROM arvore)
   ORDER BY p.id, split_part(v.versao, '.', 1)::int DESC, split_part(v.versao, '.', 2)::int DESC;
$$;

REVOKE ALL ON FUNCTION public.processos_publico_raiz(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.processos_publico_versoes(UUID) FROM PUBLIC, anon, authenticated;

-- { raiz, grupos (subpastas), cargos, processos } ou nulo. Processo na última
-- versão publicada, sem diagrama (vem em processos_publico_detalhe) e sem
-- autoria nem observação da versão.
CREATE OR REPLACE FUNCTION public.processos_publico(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raiz processos_grupos%ROWTYPE;
BEGIN
  SELECT * INTO v_raiz FROM processos_grupos WHERE id = processos_publico_raiz(p_token);
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'raiz', jsonb_build_object('id', v_raiz.id, 'nome', v_raiz.nome),
    'grupos', (
      WITH RECURSIVE arvore AS (
        SELECT g.id, g.pai_id, g.nome, g.ordem FROM processos_grupos g WHERE g.pai_id = v_raiz.id
        UNION ALL
        SELECT g.id, g.pai_id, g.nome, g.ordem FROM processos_grupos g JOIN arvore a ON g.pai_id = a.id
      )
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', a.id, 'pai_id', a.pai_id, 'nome', a.nome, 'ordem', a.ordem)
                                ORDER BY a.ordem, a.nome), '[]'::jsonb)
        FROM arvore a),
    'cargos', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) ORDER BY c.nome), '[]'::jsonb)
        FROM processos_cargos c),
    'processos', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', u.processo_id,
               'grupo_id', u.grupo_id,
               'ordem', u.ordem,
               'versao', u.versao,
               'publicado_em', u.data,
               'codigo', u.conteudo ->> 'codigo',
               'nome', u.conteudo ->> 'nome',
               'dono_cargo_id', u.conteudo ->> 'dono_cargo_id',
               'objetivo', COALESCE(u.conteudo ->> 'objetivo', ''),
               'escopo', COALESCE(u.conteudo ->> 'escopo', ''),
               'gatilho', COALESCE(u.conteudo ->> 'gatilho', ''),
               'indicadores', COALESCE(u.conteudo -> 'indicadores', '[]'::jsonb),
               'regras', COALESCE(u.conteudo -> 'regras', '[]'::jsonb))
               ORDER BY u.ordem, u.conteudo ->> 'nome'), '[]'::jsonb)
        FROM processos_publico_versoes(v_raiz.id) u));
END;
$$;

-- { versao, fluxo, mapa_mental } do processo na última versão publicada, ou
-- nulo se o token não abre ou o processo não é da pasta.
CREATE OR REPLACE FUNCTION public.processos_publico_detalhe(p_token TEXT, p_processo_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
           'versao', u.versao,
           'fluxo', COALESCE(u.conteudo -> 'fluxo', '{"nodes": [], "edges": []}'::jsonb),
           'mapa_mental', u.conteudo -> 'mapa_mental')
    FROM processos_publico_versoes(processos_publico_raiz(p_token)) u
   WHERE u.processo_id = p_processo_id;
$$;

REVOKE ALL ON FUNCTION public.processos_publico(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.processos_publico_detalhe(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.processos_publico(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.processos_publico_detalhe(TEXT, UUID) TO anon, authenticated, service_role;
