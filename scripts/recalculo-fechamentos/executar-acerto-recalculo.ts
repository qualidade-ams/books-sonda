/**
 * Gera o SQL do recálculo dos fechamentos (10 e 11/2026) depois de gravar os reajustes do
 * acerto com o legado (saida/acerto_legado_reajustes.sql, 22/12/2026). Rode DEPOIS daquele
 * SQL. Só lê o banco; quem grava é o SQL, rodado à mão no SQL Editor.
 *
 *   export SUPABASE_SERVICE_ROLE_KEY='<chave service role>'   # bash, só neste terminal
 *   npx vite-node scripts/recalculo-fechamentos/executar-acerto-recalculo.ts
 *
 * Os reajustes do acerto são achados pela justificativa (PREFIXO_JUSTIFICATIVA). Um reajuste
 * num mês anterior muda o saldo que chega aos meses fechados, então entram todos os meses
 * fechados a partir do primeiro reajuste da empresa. Cenário "antes": sem esses reajustes;
 * a empresa entra no SQL só se, nele, o cálculo bate com o que está gravado.
 *
 * Saída (fora do git): scripts/recalculo-fechamentos/saida/
 *   acerto_legado_recalculo.sql            a gravação, para revisar e rodar
 *   acerto_legado_recalculo_relatorio.csv  o que muda em cada empresa, e quem ficou de fora
 */

import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { MesAno } from '@/services/bancosHoras/calculo';
import { comCache } from '@/services/bancosHoras/cache';
import { criarRepositorioSombra } from '@/services/bancosHoras/repositorioSombra';
import {
  criarRepositorioSupabase,
  type ClienteSupabase,
} from '@/services/bancosHoras/repositorioSupabase';
import { MOTIVO_ACERTO, PREFIXO_JUSTIFICATIVA } from './acertoLegado';
import {
  avaliarEmpresa,
  gerarRelatorio,
  gerarSql,
  incluirDivergentes,
  type AvaliacaoEmpresa,
  type MesARefazer,
} from './recalculo';
import { consultar, indice, mesesARefazer, PASTA_SAIDA, urlDoProjeto, type Linha } from './comum';

const MOTIVO = `Recálculo dos fechamentos: ${MOTIVO_ACERTO}`;

/**
 * Divergentes que o usuário aprovar incluir (o recálculo completo leva também o que mudou).
 * Gravações feitas em 22/12/2026:
 *   1ª: 20 incluídas, nenhuma divergente.
 *   2ª: AXALTA — o De-para de 15/12 (COMPLY › Fiscal nos grupos COMPLY/SATI -
 *     INVENTÁRIO/INDUSTRIALIZAÇÃO) moveu 15 min de 08/2026 do padrão para o Fiscal depois do
 *     fechamento de 10/2026.
 *   3ª: FORTLEV — o mesmo De-para (grupo SPED FISCAL/PRIS) moveu 2:05 de 10/2026 (chamado
 *     9610358) do padrão para o Comex + Fiscal depois do fechamento de 09/12; o recálculo leva
 *     também a saída de 05:40 do acerto em 10/2026 (chamados 9475932 e 9607214, contados pelo
 *     legado e hoje Banco=N).
 *   4ª: KLABIN — o chamado 9278570 trocou de Erro Programa Standard (Banco=N) para Erro de
 *     programa especifico (Banco=S) em 18/12 e passou a contar 8:30 em 09/2026 e 10:30 em
 *     11/2026; as entradas do acerto compensam (consumo de 11/2026 sobe, saldo igual).
 *   5ª: MOTIVA — em 18/12 o requerimento RF-9179351 (20h, 08/2026) foi do padrão para o Comex
 *     e entraram duas saídas manuais no Comex (0:40 em 07/2026 e 1:10 em 08/2026); o Comex
 *     passa a bater mês a mês com o legado e o padrão zera em 11/2026.
 *   6ª: lote 2 do acerto (as 7 de divergência alta, acerto_legado_reajustes_lote2.sql);
 *     SUZANO divergente e aprovada (requerimento de 7h de 10/2026 foi do padrão para o
 *     Comex+Fiscal na carga de 21/12); SUPERGASBRAS sem efeito depois do baseline de 2025.
 *   7ª: lote 3 do acerto (as 8 que passaram a acertar depois da correção do cadastro,
 *     acerto_legado_reajustes_lote3.sql); BOEHRINGER, CBMM, SOUZA CRUZ e VYLOR sem efeito;
 *     TK ELEVADORES e UMICORE divergentes e aprovadas: o repasse do banco por solução foi
 *     corrigido em 22/12 (TK 70% entre períodos; UMICORE 50%, era 15%), como no legado.
 *   8ª: lote 4 do acerto (as 15 que só diferem em 06/2026, acerto_legado_reajustes_lote4.sql);
 *     9 sem efeito; VALFILM divergente e aprovada: o chamado 9655466 passou a Banco=N
 *     (Melhoria ou Desenv Legal Standard) em 18/12 — 02:30 em 10/2026 e 01:00 em 11/2026,
 *     que as saídas do acerto devolvem.
 *   9ª: lote 5 do acerto (SHINAGAWA, depois do cadastro corrigido para trimestral e repasse
 *     50%, acerto_legado_reajustes_lote5.sql); divergente e aprovada: com o período trimestral
 *     o repasse de 07/2026 (08:53) passa do padrão para o Comex+Fiscal em 08/2026, como no legado.
 */
const DIVERGENTES_APROVADAS: string[] = [];

/** Só estas empresas são calculadas (vazio: todas as do acerto) */
const SOMENTE: string[] = [];

const LOTE = 1000;

async function main() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('Defina SUPABASE_SERVICE_ROLE_KEY neste terminal.');
  const cliente = createClient(urlDoProjeto(), chave, { auth: { persistSession: false } });
  const db = cliente as unknown as ClienteSupabase;

  // 1. Reajustes do acerto
  const doAcerto: Linha[] = [];
  for (let de = 0; ; de += LOTE) {
    const lote = await consultar(
      cliente
        .from('bancos_horas_reajustes')
        .select('id, mes, ano, bancos_horas!inner(empresa_id)')
        .like('justificativa', `${PREFIXO_JUSTIFICATIVA}%`)
        .order('id')
        .range(de, de + LOTE - 1),
      'reajustes do acerto'
    );
    doAcerto.push(...lote);
    if (lote.length < LOTE) break;
  }
  if (doAcerto.length === 0) {
    throw new Error('Nenhum reajuste do acerto: rode antes saida/acerto_legado_reajustes.sql.');
  }

  const ids = new Set(doAcerto.map((r) => r.id as string));
  const primeiroMes = new Map<string, MesAno>();
  for (const r of doAcerto) {
    const empresaId = r.bancos_horas.empresa_id as string;
    const mes = { mes: r.mes, ano: r.ano };
    const atual = primeiroMes.get(empresaId);
    if (!atual || indice(mes) < indice(atual)) primeiroMes.set(empresaId, mes);
  }
  console.log(`Reajustes do acerto: ${ids.size}; empresas: ${primeiroMes.size}`);

  // 2. Meses fechados de cada empresa a partir do primeiro reajuste
  const empresas = await consultar(
    cliente
      .from('empresas')
      .select('id, nome_abreviado')
      .in('id', [...primeiroMes.keys()]),
    'empresas'
  );
  const nomes = new Map(empresas.map((e) => [e.id as string, e.nome_abreviado as string]));
  const aRefazer: { id: string; nome: string; meses: MesARefazer[] }[] = [];
  for (const [empresaId, desde] of primeiroMes) {
    const bancos = await consultar(
      cliente.from('bancos_horas').select('id').eq('empresa_id', empresaId),
      'bancos da empresa'
    );
    const fechamentos = (
      await consultar(
        cliente
          .from('bancos_horas_fechamentos')
          .select('id, banco_id, mes, ano, motivo')
          .in(
            'banco_id',
            bancos.map((b) => b.id)
          )
          .eq('vigente', true),
        'fechamentos vigentes'
      )
    ).filter((f) => indice(f as MesAno) >= indice(desde));
    if (fechamentos.length === 0) continue;
    if (SOMENTE.length > 0 && !SOMENTE.includes(nomes.get(empresaId) ?? '')) continue;
    aRefazer.push({
      id: empresaId,
      nome: nomes.get(empresaId) ?? empresaId,
      meses: mesesARefazer(fechamentos as Parameters<typeof mesesARefazer>[0]),
    });
  }
  aRefazer.sort((a, b) => a.nome.localeCompare(b.nome));
  console.log(`Empresas com mês fechado a partir do primeiro reajuste: ${aRefazer.length}`);

  // 3. Cálculo, uma empresa por vez (repositório novo por empresa: o cache não passa adiante)
  const avaliacoesCalculadas: AvaliacaoEmpresa[] = [];
  for (const [n, e] of aRefazer.entries()) {
    const deps = {
      motor: comCache(criarRepositorioSupabase(db)),
      legado: criarRepositorioSombra(db),
    };
    const r = await avaliarEmpresa(deps, e, e.meses, { semReajustes: ids });
    avaliacoesCalculadas.push(r);
    console.log(`[${n + 1}/${aRefazer.length}] ${e.nome}: ${r.situacao}`);
  }

  // 4. Divergentes aprovadas
  const aprovadas = incluirDivergentes(avaliacoesCalculadas, DIVERGENTES_APROVADAS);
  if (aprovadas.naoEncontradas.length > 0) {
    throw new Error(
      `Não são divergentes nesta rodada: ${aprovadas.naoEncontradas.join(', ')}. Confira antes de gerar o SQL.`
    );
  }
  const avaliacoes = aprovadas.avaliacoes;

  // 5. Saída
  mkdirSync(PASTA_SAIDA, { recursive: true });
  const sql = resolve(PASTA_SAIDA, 'acerto_legado_recalculo.sql');
  const csv = resolve(PASTA_SAIDA, 'acerto_legado_recalculo_relatorio.csv');
  writeFileSync(
    sql,
    gerarSql(avaliacoes, {
      motivo: MOTIVO,
      titulo: 'Recálculo dos fechamentos depois do acerto com o legado',
      script: 'executar-acerto-recalculo.ts',
    }),
    'utf8'
  );
  writeFileSync(csv, '\uFEFF' + gerarRelatorio(avaliacoes), 'utf8');

  const contagem = new Map<string, number>();
  for (const a of avaliacoes) contagem.set(a.situacao, (contagem.get(a.situacao) ?? 0) + 1);
  console.log('Resumo:', Object.fromEntries(contagem));
  console.log(`SQL: ${sql}`);
  console.log(`Relatório: ${csv}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
