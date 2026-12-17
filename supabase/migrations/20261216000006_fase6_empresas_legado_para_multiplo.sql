-- =====================================================================
-- Fase 6, B7: as empresas ativas com AMS ainda em Legado passam para o modelo múltiplo
-- (Modelagem_Fase6.md, seção 8, P10).
--
-- Em 16/12/2026 eram 12: BRASCOD, TELHANORTE e HYPERA PHARMA (com banco na tela nova) e
-- COPASA, COPREL, GOODYEAR, MAT INCENDIO, OI, TIM, V.TAL, VIBRA e VOTORANTIM (sem banco:
-- ficam com a pendência "sem banco" na tela nova até alguém cadastrar).
--
-- Nenhuma tem mês fechado no legado, então não há saldo para carregar nem fechamento de
-- transição (a Comparação não as mostra e o Liberar não vale para elas). Uma empresa que
-- tenha fechamento no legado fica de fora: essa passa pela Comparação e pelo Liberar.
--
-- Faz o mesmo UPDATE do liberar_empresa: o gatilho desligar_espelho_ao_liberar tira o
-- espelho do legado dos bancos, e a auditoria registra a troca com o motivo abaixo
-- (origem 'sistema'). Pode rodar de novo: a segunda vez não acha ninguém.
-- =====================================================================

DO $$
DECLARE
  v_qtd INT;
BEGIN
  PERFORM set_config('app.origem', 'sistema', true);
  PERFORM set_config('app.motivo', 'Fase 6: passagem ao modelo múltiplo sem fechamento de transição (P10)', true);

  UPDATE empresas e
     SET modelo_calculo = 'multiplo', modelo_alterado_em = NOW(), modelo_alterado_por = (SELECT auth.uid())
   WHERE e.modelo_calculo = 'legado'
     AND e.status = 'ativo'
     AND e.tem_ams
     AND NOT EXISTS (SELECT 1 FROM banco_horas_fechamentos f WHERE f.empresa_id = e.id);
  GET DIAGNOSTICS v_qtd = ROW_COUNT;

  PERFORM set_config('app.motivo', '', true);
  PERFORM set_config('app.origem', '', true);

  RAISE NOTICE 'Empresas passadas para o modelo múltiplo: %', v_qtd;
END;
$$;

-- Volta (por empresa, se precisar): UPDATE empresas SET modelo_calculo = 'legado' WHERE id = '<id>';
-- O espelho dos bancos não volta sozinho (o mesmo vale para o Liberar).
