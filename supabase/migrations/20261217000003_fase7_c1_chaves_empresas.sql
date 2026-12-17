-- Fase 7, C1: chave para empresas nas tabelas filhas de Clientes, Plano de ação, Elogios,
-- Pesquisas e Taxas (Modelagem_Fase7.md, seção 4)
--   A chave nova fica AO LADO da antiga para empresas_clientes, na mesma coluna e com o mesmo
--   ON DELETE: o embutido antigo continua resolvendo até o código trocar, e a antiga sai na
--   Fase 8. Os ids são os mesmos nas duas tabelas (0 órfãos em 17/12/2026), então a chave nasce
--   validada. empresas não tem exclusão física, então o ON DELETE não dispara na prática.
-- Pode ser reaplicada.

ALTER TABLE public.clientes DROP CONSTRAINT IF EXISTS clientes_empresa_id_empresas_fkey;
ALTER TABLE public.clientes ADD CONSTRAINT clientes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.empresa_grupos DROP CONSTRAINT IF EXISTS empresa_grupos_empresa_id_empresas_fkey;
ALTER TABLE public.empresa_grupos ADD CONSTRAINT empresa_grupos_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.elogios DROP CONSTRAINT IF EXISTS elogios_empresa_id_empresas_fkey;
ALTER TABLE public.elogios ADD CONSTRAINT elogios_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id);

ALTER TABLE public.pesquisas_satisfacao DROP CONSTRAINT IF EXISTS pesquisas_satisfacao_empresa_id_empresas_fkey;
ALTER TABLE public.pesquisas_satisfacao ADD CONSTRAINT pesquisas_satisfacao_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE SET NULL;

ALTER TABLE public.taxas_clientes DROP CONSTRAINT IF EXISTS taxas_clientes_cliente_id_empresas_fkey;
ALTER TABLE public.taxas_clientes ADD CONSTRAINT taxas_clientes_cliente_id_empresas_fkey
  FOREIGN KEY (cliente_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.empresa_anexos DROP CONSTRAINT IF EXISTS empresa_anexos_empresa_id_empresas_fkey;
ALTER TABLE public.empresa_anexos ADD CONSTRAINT empresa_anexos_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.anexos_temporarios DROP CONSTRAINT IF EXISTS anexos_temporarios_empresa_id_empresas_fkey;
ALTER TABLE public.anexos_temporarios ADD CONSTRAINT anexos_temporarios_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.notificacoes DROP CONSTRAINT IF EXISTS notificacoes_empresa_id_empresas_fkey;
ALTER TABLE public.notificacoes ADD CONSTRAINT notificacoes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

-- O PostgREST relê as relações (os embutidos novos passam a resolver)
NOTIFY pgrst, 'reload schema';
