-- Fase 7, C2: chave para empresas em requerimentos.cliente_id (Modelagem_Fase7.md, seção 5)
--   A chave nova fica AO LADO da antiga para empresas_clientes, na mesma coluna e com o mesmo
--   ON DELETE (nenhum): o embutido antigo continua resolvendo até o código trocar, e a antiga
--   sai na Fase 8. Em 17/12/2026, 0 dos 731 requerimentos apontam para empresa fora de
--   empresas, então a chave nasce validada.
-- Pode ser reaplicada.

ALTER TABLE public.requerimentos DROP CONSTRAINT IF EXISTS requerimentos_cliente_id_empresas_fkey;
ALTER TABLE public.requerimentos ADD CONSTRAINT requerimentos_cliente_id_empresas_fkey
  FOREIGN KEY (cliente_id) REFERENCES public.empresas(id);

-- O PostgREST relê as relações (os embutidos novos passam a resolver)
NOTIFY pgrst, 'reload schema';
