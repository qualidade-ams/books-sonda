/**
 * Sessão do PDF (Fase 7, P3): o Puppeteer abre /pdf/book/:id num navegador sem login,
 * e as tabelas novas (empresas) não têm leitura sem login. O token do usuário técnico
 * (ver sessaoTecnica) entra no lugar da chave anônima só nas chamadas à API REST do
 * Supabase.
 *
 * O token nunca vai para outro endereço (fontes, a própria página, auth) e só é usado
 * quando a página pedida é deste mesmo site. Sem token, nada muda.
 */

export interface RequisicaoInterceptada {
  url(): string;
  headers(): Record<string, string>;
  continue(overrides?: { headers?: Record<string, string> }): unknown;
}

export interface PaginaInterceptavel {
  setRequestInterception(ativo: boolean): Promise<unknown>;
  on(evento: 'request', tratar: (req: RequisicaoInterceptada) => void): unknown;
}

export interface OpcoesSessaoPdf {
  urlPagina: string;
  hostRequisicao: string | undefined;
  supabaseUrl: string | undefined;
  accessToken: string | undefined;
}

function origem(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export async function aplicarSessaoNaPagina(
  pagina: PaginaInterceptavel,
  { urlPagina, hostRequisicao, supabaseUrl, accessToken }: OpcoesSessaoPdf
): Promise<boolean> {
  if (!accessToken || !supabaseUrl || !hostRequisicao) return false;

  let hostPagina: string;
  try {
    hostPagina = new URL(urlPagina).host;
  } catch {
    return false;
  }
  if (hostPagina !== hostRequisicao) return false;

  const origemSupabase = origem(supabaseUrl);
  if (!origemSupabase) return false;

  await pagina.setRequestInterception(true);
  pagina.on('request', (req) => {
    let destino: URL | null = null;
    try {
      destino = new URL(req.url());
    } catch {
      destino = null;
    }

    if (destino && destino.origin === origemSupabase && destino.pathname.startsWith('/rest/v1/')) {
      req.continue({ headers: { ...req.headers(), authorization: `Bearer ${accessToken}` } });
      return;
    }
    req.continue();
  });
  return true;
}
