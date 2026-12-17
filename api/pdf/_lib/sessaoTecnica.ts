/**
 * Usuário técnico do PDF (Fase 7, P3).
 *
 * A rota /pdf/book/:id lê empresas e organograma, que só abrem com login e com permissão
 * de tela. Se a página lesse com a sessão de quem pediu, um grupo sem Organograma geraria
 * o PDF sem organograma. Por isso a página lê sempre com o usuário técnico (só leitura,
 * PDF_USUARIO_EMAIL), e o token de quem pede só prova que ele está logado.
 *
 * Entrada sem senha: link de acesso gerado com a chave de serviço e trocado por sessão
 * num cliente separado. A sessão fica em memória enquanto a função estiver quente.
 */

const MARGEM_RENOVACAO_S = 5 * 60;

interface RespostaLink {
  data: { properties?: { hashed_token?: string } } | null;
  error: { message: string } | null;
}

interface RespostaSessao {
  data: { session: { access_token: string; expires_at?: number } | null } | null;
  error: { message: string } | null;
}

export interface DepsSessaoTecnica {
  supabaseAdmin: {
    auth: {
      admin: { generateLink(params: { type: 'magiclink'; email: string }): Promise<RespostaLink> };
    };
  };
  criarClienteAuth: () => {
    auth: { verifyOtp(params: { type: 'magiclink'; token_hash: string }): Promise<RespostaSessao> };
  };
  email: string;
  agoraSegundos?: () => number;
}

export function criarSessaoTecnica(deps: DepsSessaoTecnica): () => Promise<string | undefined> {
  const agora = deps.agoraSegundos ?? (() => Math.floor(Date.now() / 1000));
  let sessao: { token: string; expiraEm: number } | null = null;

  return async () => {
    if (!deps.email) return undefined;
    if (sessao && sessao.expiraEm - MARGEM_RENOVACAO_S > agora()) return sessao.token;

    const { data: link, error: erroLink } = await deps.supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: deps.email,
    });
    const hash = link?.properties?.hashed_token;
    if (erroLink || !hash) {
      throw new Error(
        `Não foi possível entrar como o usuário técnico do PDF (confira PDF_USUARIO_EMAIL e se o usuário existe): ${erroLink?.message ?? 'link sem token'}`
      );
    }

    const { data, error } = await deps
      .criarClienteAuth()
      .auth.verifyOtp({ type: 'magiclink', token_hash: hash });
    if (error || !data?.session?.access_token) {
      throw new Error(
        `Não foi possível abrir a sessão do usuário técnico do PDF: ${error?.message ?? 'sem sessão'}`
      );
    }

    sessao = {
      token: data.session.access_token,
      expiraEm: data.session.expires_at ?? agora() + 3600,
    };
    return sessao.token;
  };
}

export type ResultadoTokenPagina =
  { ok: true; token: string | undefined } | { ok: false; status: number; erro: string };

export async function resolverTokenDaPagina(deps: {
  tokenDeQuemPede: string | undefined;
  validarToken: (token: string) => Promise<boolean>;
  obterSessaoTecnica: () => Promise<string | undefined>;
}): Promise<ResultadoTokenPagina> {
  if (!deps.tokenDeQuemPede) return { ok: true, token: undefined };

  if (!(await deps.validarToken(deps.tokenDeQuemPede))) {
    return {
      ok: false,
      status: 401,
      erro: 'Sessão inválida ou vencida: entre de novo para gerar o PDF',
    };
  }

  try {
    return { ok: true, token: await deps.obterSessaoTecnica() };
  } catch (e) {
    return {
      ok: false,
      status: 500,
      erro: e instanceof Error ? e.message : 'Falha ao entrar como o usuário técnico do PDF',
    };
  }
}
