-- Fase 7, C6: chave para empresas nas 12 tabelas do banco de horas antigo (fechamento;
-- Modelagem_Fase7.md, seções 5 e 8)
--   Com estas, toda tabela filha de empresas_clientes tem chave também para empresas (fora
--   empresa_produtos e a consolidadora da própria tabela antiga, que saem com ela). Assim a Fase 8
--   só apaga as chaves antigas. A chave nova fica AO LADO da antiga, na mesma coluna e com o mesmo
--   ON DELETE (CASCADE em todas). Em 18/12/2026, 0 linhas apontam para empresa fora de empresas,
--   então as chaves nascem validadas. Nenhum código muda: o legado segue lendo a tabela antiga (P1).
-- Pode ser reaplicada.

ALTER TABLE public.banco_horas_ajustes_retroativos DROP CONSTRAINT IF EXISTS banco_horas_ajustes_retroativos_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_ajustes_retroativos ADD CONSTRAINT banco_horas_ajustes_retroativos_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_alocacoes DROP CONSTRAINT IF EXISTS banco_horas_alocacoes_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_alocacoes ADD CONSTRAINT banco_horas_alocacoes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_audit_log DROP CONSTRAINT IF EXISTS banco_horas_audit_log_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_audit_log ADD CONSTRAINT banco_horas_audit_log_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_calculos DROP CONSTRAINT IF EXISTS banco_horas_calculos_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_calculos ADD CONSTRAINT banco_horas_calculos_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_envio_agendamento_empresas DROP CONSTRAINT IF EXISTS banco_horas_envio_agendamento_empresas_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_envio_agendamento_empresas ADD CONSTRAINT banco_horas_envio_agendamento_empresas_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_envio_execucoes DROP CONSTRAINT IF EXISTS banco_horas_envio_execucoes_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_envio_execucoes ADD CONSTRAINT banco_horas_envio_execucoes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_fechamentos DROP CONSTRAINT IF EXISTS banco_horas_fechamentos_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_fechamentos ADD CONSTRAINT banco_horas_fechamentos_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_observacoes DROP CONSTRAINT IF EXISTS banco_horas_observacoes_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_observacoes ADD CONSTRAINT banco_horas_observacoes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_reajustes DROP CONSTRAINT IF EXISTS banco_horas_reajustes_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_reajustes ADD CONSTRAINT banco_horas_reajustes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.banco_horas_versoes DROP CONSTRAINT IF EXISTS banco_horas_versoes_empresa_id_empresas_fkey;
ALTER TABLE public.banco_horas_versoes ADD CONSTRAINT banco_horas_versoes_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.baseline_historico DROP CONSTRAINT IF EXISTS baseline_historico_empresa_id_empresas_fkey;
ALTER TABLE public.baseline_historico ADD CONSTRAINT baseline_historico_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

ALTER TABLE public.percentual_repasse_historico DROP CONSTRAINT IF EXISTS percentual_repasse_historico_empresa_id_empresas_fkey;
ALTER TABLE public.percentual_repasse_historico ADD CONSTRAINT percentual_repasse_historico_empresa_id_empresas_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE;

-- O PostgREST relê as relações
NOTIFY pgrst, 'reload schema';
