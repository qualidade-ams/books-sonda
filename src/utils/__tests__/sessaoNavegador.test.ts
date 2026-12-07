import { describe, it, expect, beforeEach } from 'vitest';
import {
  COOKIE_SESSAO_NAVEGADOR,
  CHAVE_ULTIMA_ATIVIDADE,
  prepararSessaoDoNavegador,
  lerUltimaAtividadeCompartilhada,
} from '@/utils/sessaoNavegador';

const CHAVE_TOKEN = 'sb-projeto-auth-token';

function apagarCookie() {
  document.cookie = `${COOKIE_SESSAO_NAVEGADOR}=; path=/; max-age=0`;
}

describe('prepararSessaoDoNavegador', () => {
  beforeEach(() => {
    localStorage.clear();
    apagarCookie();
  });

  it('navegador recém-aberto (sem o cookie): descarta o login guardado e a última atividade', () => {
    localStorage.setItem(CHAVE_TOKEN, '{"access_token":"x"}');
    localStorage.setItem(CHAVE_ULTIMA_ATIVIDADE, '123');
    localStorage.setItem('theme', 'dark');

    prepararSessaoDoNavegador();

    expect(localStorage.getItem(CHAVE_TOKEN)).toBeNull();
    expect(localStorage.getItem(CHAVE_ULTIMA_ATIVIDADE)).toBeNull();
    // o que não é sessão fica
    expect(localStorage.getItem('theme')).toBe('dark');
  });

  it('marca o navegador com um cookie de sessão (sem validade)', () => {
    prepararSessaoDoNavegador();

    expect(document.cookie).toContain(`${COOKIE_SESSAO_NAVEGADOR}=1`);
  });

  it('nova aba no mesmo navegador (cookie presente): mantém o login das outras abas', () => {
    prepararSessaoDoNavegador();
    localStorage.setItem(CHAVE_TOKEN, '{"access_token":"x"}');

    // segunda aba
    prepararSessaoDoNavegador();

    expect(localStorage.getItem(CHAVE_TOKEN)).toBe('{"access_token":"x"}');
  });

  it('devolve o armazenamento compartilhado entre abas', () => {
    expect(prepararSessaoDoNavegador()).toBe(window.localStorage);
  });
});

describe('lerUltimaAtividadeCompartilhada', () => {
  beforeEach(() => localStorage.clear());

  it('lê o instante gravado por qualquer aba', () => {
    localStorage.setItem(CHAVE_ULTIMA_ATIVIDADE, '1700000000000');
    expect(lerUltimaAtividadeCompartilhada()).toBe(1700000000000);
  });

  it('sem registro ou com valor inválido, devolve 0', () => {
    expect(lerUltimaAtividadeCompartilhada()).toBe(0);
    localStorage.setItem(CHAVE_ULTIMA_ATIVIDADE, 'abc');
    expect(lerUltimaAtividadeCompartilhada()).toBe(0);
  });
});
