-- Teste da migration 20261217000001_fase7_c0_base_religacao.sql (Fase 7, C0)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase7.md, seções 4 e 5, P4 e P6):
--   1. o grupo Arquitetura vê a tela Empresas
--   2. a view empresas_produtos_derivados existe, segue o RLS de quem consulta e não abre para anon
--   3. os produtos derivados batem com empresa_produtos (mantido pela sincronização), menos as
--      empresas com FISCAL e GALLERY juntos no legado, que o modelo novo não representa (aviso)
--   4. books_com_empresa e as funções religadas não leem mais empresas_clientes e dão o mesmo
--      resultado de antes
--   5. quem não vê a tela Empresas não lê os produtos pela view
DO $$
DECLARE
  v_txt TEXT;
  v_qtd INT;
  v_dif INT;
  v_id UUID;
  v_sem_permissao UUID;
  v_mes INT;
  v_ano INT;
BEGIN
  -- 1. Arquitetura ------------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM screen_permissions sp JOIN user_groups g ON g.id = sp.group_id
                  WHERE g.name = 'Arquitetura' AND sp.screen_key = 'empresas'
                    AND sp.permission_level IN ('view', 'edit')) THEN
    RAISE EXCEPTION 'Arquitetura deveria ver a tela Empresas (P4)';
  END IF;

  -- 2. View de produtos ------------------------------------------------------------------------
  IF to_regclass('public.empresas_produtos_derivados') IS NULL THEN
    RAISE EXCEPTION 'view empresas_produtos_derivados não existe';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class
                  WHERE oid = 'public.empresas_produtos_derivados'::regclass
                    AND 'security_invoker=true' = ANY (reloptions)) THEN
    RAISE EXCEPTION 'empresas_produtos_derivados deveria seguir o RLS de quem consulta (security_invoker)';
  END IF;
  IF has_table_privilege('anon', 'public.empresas_produtos_derivados', 'SELECT') THEN
    RAISE EXCEPTION 'anon não deveria ler empresas_produtos_derivados';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.empresas_produtos_derivados', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated deveria ler empresas_produtos_derivados';
  END IF;

  -- 3. Mesmos produtos do legado -------------------------------------------------------------
  WITH legado AS (
    SELECT DISTINCT empresa_id, upper(produto) AS produto FROM empresa_produtos
  ), excecao AS (
    SELECT empresa_id FROM legado GROUP BY empresa_id
    HAVING bool_or(produto = 'FISCAL') AND bool_or(produto = 'GALLERY')
  ), diferencas AS (
    (SELECT empresa_id, produto FROM legado EXCEPT SELECT empresa_id, produto FROM empresas_produtos_derivados)
    UNION
    (SELECT empresa_id, produto FROM empresas_produtos_derivados EXCEPT SELECT empresa_id, produto FROM legado)
  )
  SELECT string_agg(DISTINCT e.nome_abreviado || ' (' || d.produto || ')', ', ') INTO v_txt
    FROM diferencas d JOIN empresas e ON e.id = d.empresa_id
   WHERE d.empresa_id NOT IN (SELECT empresa_id FROM excecao);
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'produtos derivados diferentes do legado: %', v_txt;
  END IF;

  SELECT string_agg(e.nome_abreviado, ', ') INTO v_txt
    FROM empresas e
   WHERE e.id IN (SELECT empresa_id FROM empresa_produtos GROUP BY empresa_id
                   HAVING bool_or(upper(produto) = 'FISCAL') AND bool_or(upper(produto) = 'GALLERY'));
  IF v_txt IS NOT NULL THEN
    RAISE NOTICE 'Com FISCAL e GALLERY juntos no legado (a view dá só GALLERY): %', v_txt;
  END IF;

  -- 4. View e funções religadas ------------------------------------------------------------------
  IF pg_get_viewdef('public.books_com_empresa'::regclass) ILIKE '%empresas_clientes%' THEN
    RAISE EXCEPTION 'books_com_empresa ainda lê empresas_clientes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.books_com_empresa'::regclass
                    AND 'security_invoker=true' = ANY (reloptions)) THEN
    RAISE EXCEPTION 'books_com_empresa deveria seguir o RLS de quem consulta (security_invoker)';
  END IF;
  IF has_table_privilege('anon', 'public.books_com_empresa', 'SELECT') THEN
    RAISE EXCEPTION 'anon não deveria ler books_com_empresa';
  END IF;

  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_txt
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.oid IN ('public.buscar_books_por_periodo(integer, integer)'::regprocedure,
                   'public.gerar_caminho_anexo(uuid, character varying, boolean)'::regprocedure,
                   'public.notificacoes_nome_empresa(uuid)'::regprocedure)
     AND pg_get_functiondef(p.oid) ILIKE '%empresas_clientes%';
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'funções ainda leem empresas_clientes: %', v_txt;
  END IF;

  -- Mesmo resultado de antes (a sincronização mantém os nomes iguais nas duas tabelas)
  SELECT count(*) INTO v_dif
    FROM empresas_clientes ec
   WHERE notificacoes_nome_empresa(ec.id)
         IS DISTINCT FROM COALESCE(NULLIF(TRIM(ec.nome_abreviado), ''), ec.nome_completo, 'Empresa');
  IF v_dif > 0 THEN
    RAISE EXCEPTION 'notificacoes_nome_empresa mudou o nome de % empresa(s)', v_dif;
  END IF;

  SELECT count(*) INTO v_dif
    FROM empresas_clientes ec
   WHERE gerar_caminho_anexo(ec.id, 'teste.pdf'::varchar, true)
         IS DISTINCT FROM format('%s/%s/temp/%s',
                                 regexp_replace(ec.nome_abreviado, '[^a-zA-Z0-9_-]', '_', 'g'),
                                 to_char(CURRENT_DATE, 'YYYY-MM'), 'teste.pdf');
  IF v_dif > 0 THEN
    RAISE EXCEPTION 'gerar_caminho_anexo mudou o caminho de % empresa(s)', v_dif;
  END IF;

  -- Antes falhava (varchar do legado numa coluna text); agora traz todos os books do mês
  SELECT mes, ano INTO v_mes, v_ano FROM books ORDER BY ano DESC, mes DESC LIMIT 1;
  IF v_mes IS NOT NULL THEN
    SELECT count(*) INTO v_qtd FROM buscar_books_por_periodo(v_mes, v_ano);
    IF v_qtd <> (SELECT count(*) FROM books WHERE mes = v_mes AND ano = v_ano) THEN
      RAISE EXCEPTION 'buscar_books_por_periodo deveria trazer todos os books de %/%', v_mes, v_ano;
    END IF;
  END IF;

  -- 5. Sem a tela Empresas, a view não mostra nada ------------------------------------------------
  SELECT u.id INTO v_sem_permissao
    FROM auth.users u
   WHERE NOT EXISTS (SELECT 1 FROM user_group_assignments uga
                       JOIN screen_permissions sp ON sp.group_id = uga.group_id
                      WHERE uga.user_id = u.id AND sp.screen_key = 'empresas'
                        AND sp.permission_level IN ('view', 'edit'))
   LIMIT 1;
  IF v_sem_permissao IS NOT NULL THEN
    PERFORM set_config('request.jwt.claim.sub', v_sem_permissao::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sem_permissao)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO v_qtd FROM empresas_produtos_derivados;
    RESET ROLE;
    IF v_qtd > 0 THEN
      RAISE EXCEPTION 'usuário sem a tela Empresas leu % produto(s) pela view', v_qtd;
    END IF;
  ELSE
    RAISE NOTICE 'Todos os usuários veem a tela Empresas: item 5 não conferido';
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
