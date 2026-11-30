/**
 * Limite de texto por célula do Excel.
 *
 * O xlsx lança "Text length must not exceed 32767 characters" ao gravar uma célula
 * maior que isso, e a planilha inteira deixa de ser gerada (foi o que tirou o anexo
 * do Saldo Parcial do Grupo Enel: uma descrição de tarefa do Aranda com 37.027
 * caracteres). Antes de montar a folha, os textos longos são cortados no limite,
 * terminando em "[...]" para mostrar o corte.
 */

export const LIMITE_TEXTO_CELULA_EXCEL = 32767;
const MARCA_CORTE = '[...]';

function limitarTexto(texto: string): string {
  if (texto.length <= LIMITE_TEXTO_CELULA_EXCEL) return texto;
  let corte = LIMITE_TEXTO_CELULA_EXCEL - MARCA_CORTE.length;
  // Não deixar meio par substituto (emoji e afins) no fim do corte
  const ultimo = texto.charCodeAt(corte - 1);
  if (ultimo >= 0xd800 && ultimo <= 0xdbff) corte -= 1;
  return texto.slice(0, corte) + MARCA_CORTE;
}

/** Devolve as linhas com os textos acima do limite cortados; o resto não muda */
export function limitarCelulasExcel<T>(linhas: T[][]): T[][] {
  return linhas.map((linha) =>
    linha.map((celula) =>
      typeof celula === 'string' ? (limitarTexto(celula) as unknown as T) : celula
    )
  );
}
