/**
 * Gera o SQL dos reajustes do acerto com o legado a partir da saída de
 * executar-acerto-legado.ts. Não acessa o banco.
 *
 *   npx vite-node scripts/recalculo-fechamentos/gerar-sql-acerto-legado.ts
 *
 * Entram só as empresas em que os reajustes acertam o saldo em todos os meses (situação
 * "reajustes acertam"), autorizadas pelo usuário em 22/12/2026. As que dependem de correção
 * do cadastro e as de divergência alta ficam de fora.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReajusteBanco } from '@/services/bancosHoras/motorBancosHoras';
import { gerarSqlAcerto } from './acertoLegado';
import { PASTA_SAIDA } from './comum';

const AUTORIZADA = 'reajustes acertam';

const resumo = readFileSync(resolve(PASTA_SAIDA, 'acerto_legado_resumo.csv'), 'utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(';'));
const autorizadas = new Set(resumo.filter((l) => l.at(-1) === AUTORIZADA).map((l) => l[0]));

const itens = (
  JSON.parse(readFileSync(resolve(PASTA_SAIDA, 'acerto_legado_reajustes.json'), 'utf8')) as {
    empresa: { id: string; nome: string };
    reajustes: ReajusteBanco[];
  }[]
).filter((i) => autorizadas.has(i.empresa.nome));

const sql = resolve(PASTA_SAIDA, 'acerto_legado_reajustes.sql');
writeFileSync(sql, gerarSqlAcerto(itens), 'utf8');
const total = itens.reduce((s, i) => s + i.reajustes.length, 0);
console.log(
  `Empresas autorizadas: ${autorizadas.size}; com reajuste: ${itens.filter((i) => i.reajustes.length).length}; reajustes: ${total}`
);
console.log(`SQL: ${sql}`);
