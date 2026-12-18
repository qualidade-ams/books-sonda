-- =====================================================================
-- Fase 7, etapa C4a: grupo do usuário técnico do PDF do Book (Modelagem_Fase7.md, P3).
--
-- O PDF do Book é a rota /pdf/book/:id aberta pelo Puppeteer (api/pdf/generate). A partir da
-- C4 ela lê empresas e o organograma, que só abrem com login e permissão de tela. A função do
-- PDF lê sempre com o usuário técnico (PDF_USUARIO_EMAIL), que fica neste grupo: só "ver" em
-- Empresas e Organograma, sem acesso a nenhuma outra tela.
--
-- O usuário em si é criado na tela de Usuários e colocado neste grupo (o e-mail muda por
-- ambiente). Só grava em user_groups e screen_permissions; nenhuma tabela, política ou
-- função muda. Pode ser reaplicada sem efeito novo.
-- Teste: supabase/tests/fase7_06_c4a_usuario_tecnico_pdf.test.sql
-- =====================================================================

DO $$
BEGIN
  IF (SELECT count(*) FROM screens WHERE key IN ('empresas', 'organograma')) <> 2 THEN
    RAISE EXCEPTION 'Telas empresas e organograma precisam existir em screens';
  END IF;
END $$;

INSERT INTO user_groups (name, description, is_default_admin)
VALUES (
  'PDF do Book (usuário técnico)',
  'Usuário técnico que gera o PDF do Book (Puppeteer). Só leitura. Não colocar pessoas neste grupo.',
  false
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO screen_permissions (group_id, screen_key, permission_level)
SELECT g.id, t.tela, 'view'
  FROM user_groups g
 CROSS JOIN (VALUES ('empresas'), ('organograma')) AS t(tela)
 WHERE g.name = 'PDF do Book (usuário técnico)'
ON CONFLICT (group_id, screen_key) DO UPDATE
   SET permission_level = 'view',
       updated_at = NOW();
