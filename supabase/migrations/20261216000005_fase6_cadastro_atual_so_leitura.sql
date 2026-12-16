-- =====================================================================
-- Fase 6, B6: o cadastro atual de empresas fica só leitura (Modelagem_Fase6.md, seção 6).
--
-- APLICAR SÓ DEPOIS DO DEPLOY DO FRONTEND da Fase 6: até lá a tela atual ainda grava
-- empresas_clientes e empresa_produtos pelo navegador.
--
-- Desde a virada, o cadastro é feito na tela Empresas (salvar_empresa, alterar_status_empresa)
-- e o atual acompanha pela sincronização invertida (sinc_empresa_para_legado). Todas as
-- funções que gravam nestas tabelas são SECURITY DEFINER e não dependem destas permissões:
-- sinc_empresa_para_legado, sync_percentual_repasse_to_empresa e
-- sync_percentual_repasse_to_empresa_on_delete. O sync-api e as Edge Functions só leem.
--
-- Duas barreiras: sem política de escrita (RLS) e sem o privilégio de escrita para o
-- navegador. Só a política não basta: UPDATE e DELETE sem política afetam 0 linhas sem
-- erro, e a gravação esquecida divergiria em silêncio. Sem o privilégio, falha com erro.
-- A leitura (políticas de SELECT) não muda.
-- =====================================================================

DROP POLICY IF EXISTS empresas_clientes_insert_authenticated ON public.empresas_clientes;
DROP POLICY IF EXISTS empresas_clientes_update_authenticated ON public.empresas_clientes;
DROP POLICY IF EXISTS empresas_clientes_delete_authenticated ON public.empresas_clientes;

DROP POLICY IF EXISTS empresa_produtos_insert_authenticated ON public.empresa_produtos;
DROP POLICY IF EXISTS empresa_produtos_update_authenticated ON public.empresa_produtos;
DROP POLICY IF EXISTS empresa_produtos_delete_authenticated ON public.empresa_produtos;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.empresas_clientes FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.empresa_produtos FROM anon, authenticated;

-- Volta (se precisar reabrir a tela atual):
--   GRANT INSERT, UPDATE, DELETE ON public.empresas_clientes, public.empresa_produtos TO authenticated;
--   CREATE POLICY empresas_clientes_insert_authenticated ON public.empresas_clientes FOR INSERT
--     TO authenticated WITH CHECK ((SELECT auth.uid()) IS NOT NULL);
--   (e o mesmo para update/delete e para empresa_produtos, como antes desta migration)
