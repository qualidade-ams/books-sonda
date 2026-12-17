import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Sessão do usuário técnico do PDF (Fase 7, P3).
 *
 * O PDF do Book é a rota /pdf/book/:id aberta pelo Puppeteer, e as tabelas novas
 * (empresas) não têm leitura sem login. O sync-api entra como um usuário só de leitura
 * (PDF_USUARIO_EMAIL) sem guardar senha: gera um link de acesso com a chave de serviço
 * e troca o link por uma sessão num cliente separado (o cliente principal continua
 * com a chave de serviço). A sessão é reaproveitada até faltar pouco para vencer.
 */

const MARGEM_RENOVACAO_S = 5 * 60;

interface ClienteAuth {
  auth: Pick<SupabaseClient['auth'], 'verifyOtp'>;
}

export function criarSessaoTecnicaPdf(deps: {
  supabase: { auth: { admin: Pick<SupabaseClient['auth']['admin'], 'generateLink'> } };
  criarClienteAuth: () => ClienteAuth;
  email: string;
  agoraSegundos?: () => number;
}): () => Promise<string | undefined> {
  const agora = deps.agoraSegundos ?? (() => Math.floor(Date.now() / 1000));
  let sessao: { token: string; expiraEm: number } | null = null;

  return async () => {
    if (!deps.email) return undefined;
    if (sessao && sessao.expiraEm - MARGEM_RENOVACAO_S > agora()) return sessao.token;

    const { data: link, error: erroLink } = await deps.supabase.auth.admin.generateLink({
      type: 'magiclink',
      email: deps.email,
    });
    const hash = link?.properties?.hashed_token;
    if (erroLink || !hash) {
      throw new Error(
        `Não foi possível entrar como o usuário técnico do PDF (confira PDF_USUARIO_EMAIL no .env e se o usuário existe): ${erroLink?.message ?? 'link sem token'}`
      );
    }

    const { data, error } = await deps.criarClienteAuth().auth.verifyOtp({ type: 'magiclink', token_hash: hash });
    if (error || !data?.session?.access_token) {
      throw new Error(`Não foi possível abrir a sessão do usuário técnico do PDF: ${error?.message ?? 'sem sessão'}`);
    }

    sessao = { token: data.session.access_token, expiraEm: data.session.expires_at ?? agora() + 3600 };
    return sessao.token;
  };
}
