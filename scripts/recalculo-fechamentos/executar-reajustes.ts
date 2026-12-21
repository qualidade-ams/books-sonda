/**
 * Gera o SQL do recálculo dos fechamentos depois de mover os reajustes do legado do Banco
 * padrão para o banco por solução (migration 20261221000002, 21/12/2026). Rode DEPOIS de
 * aplicar a migration. Só lê o banco; quem grava é o SQL, rodado à mão no SQL Editor.
 *
 *   $env:SUPABASE_SERVICE_ROLE_KEY = '<chave service role>'   # PowerShell, só neste terminal
 *   npx vite-node scripts/recalculo-fechamentos/executar-reajustes.ts
 *
 * Antes da migration todos os reajustes de origem carga_legado estavam no Banco padrão
 * (conferido em produção em 21/12/2026). Então o cenário "antes" é: todo carga_legado que
 * hoje está fora do padrão volta para o padrão da empresa. A empresa entra no SQL só se,
 * nesse cenário, o cálculo bate com o que está gravado (regras em recalculo.ts).
 *
 * Saída (fora do git): scripts/recalculo-fechamentos/saida/
 *   recalculo_reajustes.sql            a gravação, para revisar e rodar
 *   recalculo_reajustes_relatorio.csv  o que muda em cada empresa, e quem ficou de fora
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
import {
  avaliarEmpresa,
  incluirDivergentes,
  gerarRelatorio,
  gerarSql,
  type AvaliacaoEmpresa,
  type MesARefazer,
} from './recalculo';
import { consultar, indice, mesesARefazer, PASTA_SAIDA, urlDoProjeto, type Linha } from './comum';

const MOTIVO =
  'Recálculo dos fechamentos após mover os reajustes do legado para o banco por solução (21/12/2026)';

/** Divergentes que o usuário aprovar incluir (o recálculo completo leva também o que mudou) */
const DIVERGENTES_APROVADAS: string[] = [];

const LOTE = 1000;

async function main() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('Defina SUPABASE_SERVICE_ROLE_KEY neste terminal.');
  const cliente = createClient(urlDoProjeto(), chave, { auth: { persistSession: false } });
  const db = cliente as unknown as ClienteSupabase;

  // 1. Reajustes do legado fora do Banco padrão (os que a migration moveu)
  const movidos: Linha[] = [];
  for (let de = 0; ; de += LOTE) {
    const lote = await consultar(
      cliente
        .from('bancos_horas_reajustes')
        .select('id, mes, ano, bancos_horas!inner(empresa_id, padrao)')
        .eq('origem', 'carga_legado')
        .eq('bancos_horas.padrao', false)
        .order('id')
        .range(de, de + LOTE - 1),
      'reajustes do legado'
    );
    movidos.push(...lote);
    if (lote.length < LOTE) break;
  }
  if (movidos.length === 0) {
    throw new Error(
      'Nenhum reajuste do legado fora do Banco padrão: aplique antes a migration 20261221000002.'
    );
  }

  // 2. Banco padrão de cada empresa: onde os reajustes estavam
  const empresaIds = [...new Set(movidos.map((r) => r.bancos_horas.empresa_id as string))];
  const padroes = new Map<string, string>();
  for (let i = 0; i < empresaIds.length; i += 100) {
    const lote = await consultar(
      cliente
        .from('bancos_horas')
        .select('id, empresa_id')
        .eq('padrao', true)
        .in('empresa_id', empresaIds.slice(i, i + 100)),
      'bancos padrão'
    );
    for (const b of lote) padroes.set(b.empresa_id, b.id);
  }

  const antes = new Map<string, Map<string, string>>();
  const primeiroMes = new Map<string, MesAno>();
  for (const r of movidos) {
    const empresaId = r.bancos_horas.empresa_id as string;
    const padrao = padroes.get(empresaId);
    if (!padrao) throw new Error(`Empresa ${empresaId} sem Banco padrão: confira antes de seguir.`);
    const doBanco = antes.get(empresaId) ?? new Map<string, string>();
    doBanco.set(r.id, padrao);
    antes.set(empresaId, doBanco);
    const mes = { mes: r.mes, ano: r.ano };
    const atual = primeiroMes.get(empresaId);
    if (!atual || indice(mes) < indice(atual)) primeiroMes.set(empresaId, mes);
  }
  console.log(`Reajustes movidos: ${movidos.length}; empresas: ${empresaIds.length}`);

  // 3. Meses fechados de cada empresa a partir do primeiro reajuste movido
  const empresas = await consultar(
    cliente.from('empresas').select('id, nome_abreviado').in('id', empresaIds),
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
    aRefazer.push({
      id: empresaId,
      nome: nomes.get(empresaId) ?? empresaId,
      meses: mesesARefazer(fechamentos as Parameters<typeof mesesARefazer>[0]),
    });
  }
  aRefazer.sort((a, b) => a.nome.localeCompare(b.nome));
  console.log(`Empresas com mês fechado a partir do primeiro reajuste: ${aRefazer.length}`);

  // 4. Cálculo, uma empresa por vez (repositório novo por empresa: o cache não passa adiante)
  const avaliacoesCalculadas: AvaliacaoEmpresa[] = [];
  for (const [n, e] of aRefazer.entries()) {
    const deps = {
      motor: comCache(criarRepositorioSupabase(db)),
      legado: criarRepositorioSombra(db),
    };
    const r = await avaliarEmpresa(deps, e, e.meses, { reajustesNoBanco: antes.get(e.id) });
    avaliacoesCalculadas.push(r);
    console.log(`[${n + 1}/${aRefazer.length}] ${e.nome}: ${r.situacao}`);
  }

  // 5. Divergentes aprovadas
  const aprovadas = incluirDivergentes(avaliacoesCalculadas, DIVERGENTES_APROVADAS);
  if (aprovadas.naoEncontradas.length > 0) {
    throw new Error(
      `Não são divergentes nesta rodada: ${aprovadas.naoEncontradas.join(', ')}. Confira antes de gerar o SQL.`
    );
  }
  const avaliacoes = aprovadas.avaliacoes;

  // 6. Saída
  mkdirSync(PASTA_SAIDA, { recursive: true });
  const sql = resolve(PASTA_SAIDA, 'recalculo_reajustes.sql');
  const csv = resolve(PASTA_SAIDA, 'recalculo_reajustes_relatorio.csv');
  writeFileSync(
    sql,
    gerarSql(avaliacoes, {
      motivo: MOTIVO,
      titulo: 'Recálculo dos fechamentos depois de mover os reajustes do legado',
      script: 'executar-reajustes.ts',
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
