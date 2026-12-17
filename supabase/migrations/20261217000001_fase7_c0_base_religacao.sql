-- Fase 7, C0: base da religação dos módulos ao cadastro novo (Modelagem_Fase7.md, seções 4 e 5)
--   1. o grupo Arquitetura passa a ver a tela Empresas (P4): as telas religadas leem `empresas`,
--      cujo RLS pede a tela Empresas
--   2. view empresas_produtos_derivados: os produtos do legado (COMEX, FISCAL, GALLERY) calculados
--      das soluções vigentes, com a mesma regra de sinc_empresa_para_legado. Segue o RLS de quem
--      consulta (empresas e empresas_solucoes) e não abre para anon (P6)
--   3. books_com_empresa e as funções buscar_books_por_periodo, gerar_caminho_anexo e
--      notificacoes_nome_empresa passam a ler `empresas` no lugar de `empresas_clientes`
--      (mesmos nomes: a sincronização mantém as duas tabelas iguais)
--
-- Ficam para a Fase 8 (quebradas hoje e sem uso): buscar_historico_com_anexos e
-- validar_limite_anexos_empresa. user_has_baseline_permission é do baseline legado (P1).
-- Pode ser reaplicada.

-- 1. Arquitetura vê Empresas (só sobe a permissão; quem já tem edit continua com edit) -----------
DO $$
DECLARE
  v_grupo UUID;
BEGIN
  SELECT id INTO v_grupo FROM public.user_groups WHERE name = 'Arquitetura';
  IF v_grupo IS NULL THEN
    RAISE EXCEPTION 'grupo Arquitetura não encontrado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.screens WHERE key = 'empresas') THEN
    RAISE EXCEPTION 'tela empresas não encontrada';
  END IF;

  INSERT INTO public.screen_permissions (group_id, screen_key, permission_level)
  VALUES (v_grupo, 'empresas', 'view')
  ON CONFLICT (group_id, screen_key) DO UPDATE
    SET permission_level = 'view'
  WHERE public.screen_permissions.permission_level NOT IN ('view', 'edit');
END;
$$;

-- 2. Produtos derivados das soluções ---------------------------------------------------------------
CREATE OR REPLACE VIEW public.empresas_produtos_derivados WITH (security_invoker = true) AS
SELECT es.empresa_id, 'COMEX'::text AS produto
  FROM public.empresas_solucoes es
  JOIN public.solucoes s ON s.id = es.solucao_id
 WHERE s.codigo = 'COMEX' AND es.data_cancelamento IS NULL
UNION
SELECT es.empresa_id, CASE WHEN e.taxa_gallery THEN 'GALLERY' ELSE 'FISCAL' END::text AS produto
  FROM public.empresas_solucoes es
  JOIN public.solucoes s ON s.id = es.solucao_id
  JOIN public.empresas e ON e.id = es.empresa_id
 WHERE s.codigo = 'FISCAIS' AND es.data_cancelamento IS NULL;

COMMENT ON VIEW public.empresas_produtos_derivados IS
  'Produtos do legado (COMEX, FISCAL, GALLERY) calculados das soluções vigentes; substitui empresa_produtos na Fase 7';

REVOKE ALL ON public.empresas_produtos_derivados FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.empresas_produtos_derivados TO authenticated, service_role;

-- 3. books_com_empresa lê empresas (DROP + CREATE: os nomes mudam de varchar para text) -----------
DROP VIEW IF EXISTS public.books_com_empresa;
CREATE VIEW public.books_com_empresa WITH (security_invoker = true) AS
SELECT b.id,
       b.empresa_id,
       e.nome_completo AS empresa_nome,
       e.nome_abreviado AS empresa_nome_abreviado,
       b.mes,
       b.ano,
       b.status,
       b.pdf_url,
       b.pdf_gerado_em,
       b.created_at,
       b.updated_at,
       CASE WHEN b.dados_capa IS NOT NULL THEN true ELSE false END AS tem_dados
  FROM public.books b
  JOIN public.empresas e ON b.empresa_id = e.id;

COMMENT ON VIEW public.books_com_empresa IS 'Books com informações básicas da empresa. Usa security_invoker para respeitar RLS.';

REVOKE ALL ON public.books_com_empresa FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.books_com_empresa TO authenticated, service_role;

-- 4. Funções: mesma assinatura e mesmo modo de segurança, lendo empresas ----------------------------
-- SECURITY INVOKER de propósito nas duas primeiras: com DEFINER passariam por cima do RLS de empresas.
CREATE OR REPLACE FUNCTION public.buscar_books_por_periodo(p_mes integer, p_ano integer)
 RETURNS TABLE(id uuid, empresa_id uuid, empresa_nome text, mes integer, ano integer, status text,
               pdf_url text, data_geracao timestamp with time zone, tem_dados boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT b.id,
         b.empresa_id,
         e.nome_completo AS empresa_nome,
         b.mes,
         b.ano,
         b.status,
         b.pdf_url,
         b.created_at AS data_geracao,
         CASE WHEN b.dados_capa IS NOT NULL THEN true ELSE false END AS tem_dados
    FROM public.books b
    JOIN public.empresas e ON b.empresa_id = e.id
   WHERE b.mes = p_mes AND b.ano = p_ano
   ORDER BY e.nome_abreviado;
END;
$function$;

CREATE OR REPLACE FUNCTION public.gerar_caminho_anexo(p_empresa_id uuid, p_nome_arquivo character varying, p_temporario boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  empresa_nome TEXT;
  data_atual DATE;
BEGIN
  SELECT nome_abreviado INTO empresa_nome FROM public.empresas WHERE id = p_empresa_id;

  -- Se não encontrar a empresa, usa o ID
  IF empresa_nome IS NULL THEN
    empresa_nome := p_empresa_id::TEXT;
  END IF;

  empresa_nome := regexp_replace(empresa_nome, '[^a-zA-Z0-9_-]', '_', 'g');
  data_atual := CURRENT_DATE;

  IF p_temporario THEN
    RETURN format('%s/%s/temp/%s', empresa_nome, to_char(data_atual, 'YYYY-MM'), p_nome_arquivo);
  END IF;
  RETURN format('%s/%s/processed/%s', empresa_nome, to_char(data_atual, 'YYYY-MM'), p_nome_arquivo);
END;
$function$;

CREATE OR REPLACE FUNCTION public.notificacoes_nome_empresa(p_empresa_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(NULLIF(TRIM(nome_abreviado), ''), nome_completo, 'Empresa')
    FROM public.empresas WHERE id = p_empresa_id;
$function$;
