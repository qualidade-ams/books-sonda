-- Teste da migration 20261217000006_fase7_c4a_usuario_tecnico_pdf.sql (Fase 7, C4a, P3)
-- Rodar no SQL Editor depois da migration. Tudo é revertido no fim: o teste termina com o
-- erro proposital "TESTE OK — tudo revertido".
--
-- Confere (Modelagem_Fase7.md, P3): existe o grupo do usuário técnico do PDF, sem ser
-- administrador, só com "ver" em Empresas e Organograma (o que o PDF do Book lê com login).
DO $$
DECLARE
  v_grupo user_groups%ROWTYPE;
  v_permissoes text;
BEGIN
  SELECT * INTO v_grupo FROM user_groups WHERE name = 'PDF do Book (usuário técnico)';
  IF v_grupo.id IS NULL THEN
    RAISE EXCEPTION 'grupo "PDF do Book (usuário técnico)" não encontrado';
  END IF;
  IF COALESCE(v_grupo.is_default_admin, false) THEN
    RAISE EXCEPTION 'o grupo do usuário técnico não pode ser administrador';
  END IF;

  SELECT string_agg(screen_key || ':' || permission_level, ', ' ORDER BY screen_key) INTO v_permissoes
    FROM screen_permissions WHERE group_id = v_grupo.id AND permission_level <> 'none';
  IF v_permissoes IS DISTINCT FROM 'empresas:view, organograma:view' THEN
    RAISE EXCEPTION 'permissões do grupo deveriam ser só "empresas:view, organograma:view", estão: %', v_permissoes;
  END IF;

  RAISE EXCEPTION 'TESTE OK — tudo revertido';
END;
$$;
