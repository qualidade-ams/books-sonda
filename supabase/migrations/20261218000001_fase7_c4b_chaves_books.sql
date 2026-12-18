-- Fase 7, C4b: chave para empresas em books e book_generation_queue (Books; Modelagem_Fase7.md,
-- seção 5)
--   A chave nova fica AO LADO da antiga para empresas_clientes, na mesma coluna e com o mesmo
--   ON DELETE (books: CASCADE; fila: nenhum): o embutido antigo continua resolvendo até o código
--   trocar, e a antiga sai na Fase 8. Em 18/12/2026, 0 linhas (de 2.810 e 3) apontam para
--   empresa fora de empresas, então as chaves nascem validadas.
-- Pode ser reaplicada.

ALTER TABLE public.books DROP CONSTRAINT IF EXISTS books_empresa_id_empresas_fkey;
ALTER TABLE public.books ADD CONSTRAINT books_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.book_generation_queue DROP CONSTRAINT IF EXISTS book_generation_queue_empresa_id_empresas_fkey;
ALTER TABLE public.book_generation_queue ADD CONSTRAINT book_generation_queue_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id);

-- O PostgREST relê as relações (os embutidos novos passam a resolver)
NOTIFY pgrst, 'reload schema';
