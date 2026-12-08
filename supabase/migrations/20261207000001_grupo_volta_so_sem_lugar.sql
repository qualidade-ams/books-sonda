-- =====================================================================
-- O grupo só volta ao "A classificar" quando fica sem lugar em nenhuma
-- solução (pedido do usuário em 07/12/2026)
--
-- Antes (20261103000003), a volta era por solução: o grupo que perdia o último
-- lugar numa solução ia para o "A classificar" dela mesmo tendo lugares em outra.
-- Ex.: "AMS APL - APURAÇÃO/SPED PIS COFINS - N2", em COMPLY e SPED (FISCAIS),
-- desvinculado do produto da COMEX, ficava em COMEX › A classificar.
--
-- A volta existe para o grupo não sumir da tela Produtos e Módulos; com lugar em
-- outra solução ele não some. Agora:
--   - Com algum lugar em qualquer solução, o desvínculo só tira o vínculo.
--   - Sem lugar nenhum, volta ao "A classificar" da solução de onde saiu (como antes).
--   - Desvincular do próprio "A classificar" continua tirando o grupo de vez.
--
-- Só muda a auxiliar grupos_aranda_volta_ao_a_classificar; grupos_aranda_desvincular
-- (versão da 20261103000005) continua a chamá-la. Vínculos com o "A classificar"
-- criados pela regra antiga não são mexidos aqui: saem pela tela.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.grupos_aranda_volta_ao_a_classificar(
  p_grupo UUID,
  p_solucao UUID,
  p_produto_que_saiu UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_a_classificar UUID;
BEGIN
  IF p_produto_que_saiu IS NOT NULL
     AND EXISTS (SELECT 1 FROM produtos WHERE id = p_produto_que_saiu AND a_classificar) THEN
    RETURN;
  END IF;
  -- Qualquer lugar, em qualquer solução, mantém o grupo visível: não volta
  IF EXISTS (SELECT 1 FROM grupos_aranda_vinculos WHERE grupo_id = p_grupo) THEN
    RETURN;
  END IF;

  SELECT id INTO v_a_classificar
    FROM produtos
   WHERE solucao_id = p_solucao AND a_classificar
   ORDER BY ordem, id
   LIMIT 1;
  IF v_a_classificar IS NOT NULL THEN
    INSERT INTO grupos_aranda_vinculos (grupo_id, solucao_id, produto_id, modulo_id)
    VALUES (p_grupo, p_solucao, v_a_classificar, NULL);
  END IF;
END;
$$;

-- A auxiliar só é chamada por grupos_aranda_desvincular, que confere a permissão
REVOKE ALL ON FUNCTION public.grupos_aranda_volta_ao_a_classificar(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
