-- Fase 7, C3: chave para empresas em controle_mensal e historico_disparos (Disparos de Books e
-- Histórico; Modelagem_Fase7.md, seção 5)
--   A chave nova fica AO LADO da antiga para empresas_clientes, na mesma coluna e com o mesmo
--   ON DELETE (nenhum): o embutido antigo continua resolvendo até o código trocar, e a antiga
--   sai na Fase 8. Em 17/12/2026, 0 linhas (de 1.967 e 1.617) apontam para empresa fora de
--   empresas, então as chaves nascem validadas.
-- Pode ser reaplicada.

ALTER TABLE public.controle_mensal DROP CONSTRAINT IF EXISTS controle_mensal_empresa_id_empresas_fkey;
ALTER TABLE public.controle_mensal ADD CONSTRAINT controle_mensal_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id);

ALTER TABLE public.historico_disparos DROP CONSTRAINT IF EXISTS historico_disparos_empresa_id_empresas_fkey;
ALTER TABLE public.historico_disparos ADD CONSTRAINT historico_disparos_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id);

-- O PostgREST relê as relações (os embutidos novos passam a resolver)
NOTIFY pgrst, 'reload schema';
