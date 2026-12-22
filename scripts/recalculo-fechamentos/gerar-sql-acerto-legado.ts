/**
 * Gera o SQL dos reajustes do acerto com o legado a partir da saída de
 * executar-acerto-legado.ts. Não acessa o banco.
 *
 *   npx vite-node scripts/recalculo-fechamentos/gerar-sql-acerto-legado.ts
 *
 * Lotes autorizados pelo usuário:
 *   22/12/2026, 1º (gravado): as 75 empresas em "reajustes acertam" → acerto_legado_reajustes.sql.
 *   22/12/2026, 2º: as 7 de divergência alta já analisadas (apontamentos com mais de 24h e,
 *     na SUPERGASBRAS, o código Alocação) → acerto_legado_reajustes_lote2.sql (gravado).
 *   22/12/2026, 3º: as 8 que passaram a "reajustes acertam" depois da correção do cadastro
 *     → acerto_legado_reajustes_lote3.sql (gravado).
 *   22/12/2026, 4º: as 15 em "reajustes não bastam" só por 06/2026 (o legado fechou junho antes
 *     de gerar maio de novo; de julho em diante bate) → acerto_legado_reajustes_lote4.sql (gravado).
 *   22/12/2026, 5º: SHINAGAWA, depois do cadastro corrigido (trimestral, repasse 50%)
 *     → acerto_legado_reajustes_lote5.sql (gravado).
 * O SQL só confere os bancos do próprio lote, então um lote não esbarra no anterior.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReajusteBanco } from '@/services/bancosHoras/motorBancosHoras';
import { gerarSqlAcerto } from './acertoLegado';
import { PASTA_SAIDA } from './comum';

/** Empresas do lote; vazio: todas em "reajustes acertam" */
const LOTE = ['SHINAGAWA'];
const ARQUIVO = 'acerto_legado_reajustes_lote5.sql';

const resumo = readFileSync(resolve(PASTA_SAIDA, 'acerto_legado_resumo.csv'), 'utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(';'));
const situacao = new Map(resumo.map((l) => [l[0], l.at(-1) ?? '']));
const autorizadas = new Set(
  LOTE.length > 0
    ? LOTE.filter((nome) => /^reajustes (acertam|não bastam)$/.test(situacao.get(nome) ?? ''))
    : resumo.filter((l) => l.at(-1) === 'reajustes acertam').map((l) => l[0])
);
for (const nome of LOTE.filter((n) => !autorizadas.has(n)))
  console.log(`Fora do SQL: ${nome} (${situacao.get(nome) ?? 'não está no resumo'})`);

const itens = (
  JSON.parse(readFileSync(resolve(PASTA_SAIDA, 'acerto_legado_reajustes.json'), 'utf8')) as {
    empresa: { id: string; nome: string };
    reajustes: ReajusteBanco[];
  }[]
).filter((i) => autorizadas.has(i.empresa.nome));

const sql = resolve(PASTA_SAIDA, ARQUIVO);
writeFileSync(sql, gerarSqlAcerto(itens), 'utf8');
const total = itens.reduce((s, i) => s + i.reajustes.length, 0);
console.log(
  `Empresas autorizadas: ${autorizadas.size}; com reajuste: ${itens.filter((i) => i.reajustes.length).length}; reajustes: ${total}`
);
console.log(`SQL: ${sql}`);
