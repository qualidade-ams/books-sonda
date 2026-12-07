/**
 * Sessão compartilhada entre as abas do mesmo navegador.
 *
 * O login fica no localStorage (todas as abas enxergam o mesmo e o supabase-js
 * coordena a renovação do token entre elas). Para manter a regra de que fechar o
 * navegador encerra a sessão, um cookie sem validade marca o navegador aberto:
 * quando ele não existe, o navegador acabou de ser aberto e o login guardado é
 * descartado.
 */

export const COOKIE_SESSAO_NAVEGADOR = 'books_sessao_navegador';
export const CHAVE_ULTIMA_ATIVIDADE = 'last_activity';

const CHAVE_TOKEN_SUPABASE = /^sb-.+-auth-token(-code-verifier)?$/;

function navegadorJaMarcado(doc: Pick<Document, 'cookie'>): boolean {
  return doc.cookie.split(';').some((parte) => parte.trim() === `${COOKIE_SESSAO_NAVEGADOR}=1`);
}

export function prepararSessaoDoNavegador(
  storage: Storage = window.localStorage,
  doc: Pick<Document, 'cookie'> = document
): Storage {
  if (!navegadorJaMarcado(doc)) {
    for (const chave of Object.keys(storage)) {
      if (CHAVE_TOKEN_SUPABASE.test(chave)) storage.removeItem(chave);
    }
    storage.removeItem(CHAVE_ULTIMA_ATIVIDADE);

    const seguro =
      typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
    doc.cookie = `${COOKIE_SESSAO_NAVEGADOR}=1; path=/; SameSite=Strict${seguro}`;
  }
  return storage;
}

/** Último instante de atividade registrado por qualquer aba (0 se não houver). */
export function lerUltimaAtividadeCompartilhada(storage: Storage = window.localStorage): number {
  const valor = Number(storage.getItem(CHAVE_ULTIMA_ATIVIDADE));
  return Number.isFinite(valor) ? valor : 0;
}
