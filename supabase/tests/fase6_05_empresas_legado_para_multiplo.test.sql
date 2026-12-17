-- Teste da migration 20261216000006_fase6_empresas_legado_para_multiplo.sql (Fase 6, B7)
-- Rodar no SQL Editor depois da migration. Só lê: o teste termina com o erro proposital
-- "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase6.md, seção 8, P10):
--   1. nenhuma empresa ativa com AMS ficou em legado sem fechamento no legado
--   2. a migration só passou empresas ativas, com AMS, em legado e sem fechamento no legado
--      (inativas, sem AMS e as que têm fechamento no legado não foram mexidas)
--   3. as passadas têm a data da troca de modelo
--   4. nenhum banco das passadas espelha o legado
DO $$
DECLARE
  c_motivo CONSTANT TEXT := 'Fase 6: passagem ao modelo múltiplo sem fechamento de transição (P10)';
  v_txt TEXT;
  v_qtd INT;
BEGIN
  -- 1. Ninguém ficou para trás ------------------------------------------------------------
  SELECT string_agg(e.nome_abreviado, ', ' ORDER BY e.nome_abreviado) INTO v_txt
    FROM empresas e
   WHERE e.modelo_calculo = 'legado' AND e.status = 'ativo' AND e.tem_ams
     AND NOT EXISTS (SELECT 1 FROM banco_horas_fechamentos f WHERE f.empresa_id = e.id);
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'empresas ativas com AMS ainda em legado: %', v_txt;
  END IF;

  -- 2. Só as do critério foram passadas -----------------------------------------------------
  SELECT count(*) INTO v_qtd
    FROM auditoria_alteracoes a
   WHERE a.tabela = 'empresas' AND a.motivo = c_motivo AND 'modelo_calculo' = ANY (a.campos_alterados);
  IF v_qtd = 0 THEN
    RAISE EXCEPTION 'a passagem deveria estar na auditoria com o motivo "%"', c_motivo;
  END IF;

  SELECT string_agg(a.dados_antes ->> 'nome_abreviado', ', ') INTO v_txt
    FROM auditoria_alteracoes a
   WHERE a.tabela = 'empresas' AND a.motivo = c_motivo AND 'modelo_calculo' = ANY (a.campos_alterados)
     AND (a.dados_antes ->> 'status' IS DISTINCT FROM 'ativo'
          OR (a.dados_antes ->> 'tem_ams')::boolean IS NOT TRUE
          OR a.dados_antes ->> 'modelo_calculo' IS DISTINCT FROM 'legado'
          OR a.dados_depois ->> 'modelo_calculo' IS DISTINCT FROM 'multiplo'
          OR EXISTS (SELECT 1 FROM banco_horas_fechamentos f WHERE f.empresa_id = a.registro_id::uuid));
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'passadas fora do critério (inativa, sem AMS ou com fechamento no legado): %', v_txt;
  END IF;

  -- 3. Data da troca -----------------------------------------------------------------------
  SELECT string_agg(e.nome_abreviado, ', ') INTO v_txt
    FROM empresas e
    JOIN auditoria_alteracoes a ON a.registro_id = e.id::text
   WHERE a.tabela = 'empresas' AND a.motivo = c_motivo AND e.modelo_alterado_em IS NULL;
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'sem data da troca de modelo: %', v_txt;
  END IF;

  -- 4. Espelho desligado -------------------------------------------------------------------
  SELECT string_agg(DISTINCT e.nome_abreviado, ', ') INTO v_txt
    FROM empresas e
    JOIN auditoria_alteracoes a ON a.registro_id = e.id::text
    JOIN bancos_horas b ON b.empresa_id = e.id
   WHERE a.tabela = 'empresas' AND a.motivo = c_motivo AND b.espelha_legado;
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'bancos ainda espelhando o legado: %', v_txt;
  END IF;

  RAISE NOTICE 'empresas passadas para multiplo: %', v_qtd;
  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
