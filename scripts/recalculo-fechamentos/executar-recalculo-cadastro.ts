/**
 * Gera o SQL do recálculo dos fechamentos gravados de empresas cujo CADASTRO foi corrigido
 * depois do fechamento (repasse, baseline, vigência...). Só lê o banco; quem grava é o SQL,
 * rodado à mão no SQL Editor.
 *
 *   $env:SUPABASE_SERVICE_ROLE_KEY = '<chave service role>'   # PowerShell, só neste terminal
 *   export SUPABASE_SERVICE_ROLE_KEY='<chave service role>'    # bash
 *   npx vite-node scripts/recalculo-fechamentos/executar-recalculo-cadastro.ts
 *
 * Não há cenário "antes" a reproduzir (o cadastro antigo não existe mais): cada empresa da
 * lista é recalculada com o cadastro atual em todos os meses fechados vigentes, e entra no
 * SQL se o resultado muda o que está gravado. Os meses que não têm fechamento gravado já são
 * calculados na hora pela tela com o cadastro atual.
 *
 * Saída (fora do git): scripts/recalculo-fechamentos/saida/
 *   recalculo_cadastro.sql            a gravação, para revisar e rodar
 *   recalculo_cadastro_relatorio.csv  o que muda em cada mês e banco
 */

import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { comCache } from '@/services/bancosHoras/cache';
import { criarRepositorioSombra } from '@/services/bancosHoras/repositorioSombra';
import {
  criarRepositorioSupabase,
  type ClienteSupabase,
} from '@/services/bancosHoras/repositorioSupabase';
import {
  avaliarEmpresa,
  gerarRelatorio,
  gerarSql,
  incluirDivergentes,
  type AvaliacaoEmpresa,
} from './recalculo';
import { consultar, mesesARefazer, PASTA_SAIDA, urlDoProjeto } from './comum';

/**
 * Empresas (nome abreviado) e o que foi corrigido no cadastro.
 *   23/12/2026: FORJAS TAURUS — repasse do Banco de Horas (Comex) corrigido de 0% para 100%
 *     desde 09/2026 (salvo em 22/12 às 14:58); fechamentos de 10 e 11/2026 gravados com 0%.
 */
const EMPRESAS: Record<string, string> = {
  'FORJAS TAURUS': 'repasse do Banco de Horas (Comex) corrigido de 0% para 100% desde 09/2026',
};

async function main() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('Defina SUPABASE_SERVICE_ROLE_KEY neste terminal.');
  const cliente = createClient(urlDoProjeto(), chave, { auth: { persistSession: false } });
  const db = cliente as unknown as ClienteSupabase;

  const nomes = Object.keys(EMPRESAS);
  const empresas = await consultar(
    cliente.from('empresas').select('id, nome_abreviado').in('nome_abreviado', nomes),
    'empresas'
  );
  const faltando = nomes.filter((n) => !empresas.some((e) => e.nome_abreviado === n));
  if (faltando.length > 0) throw new Error(`Empresa não encontrada: ${faltando.join(', ')}`);

  const avaliacoesCalculadas: AvaliacaoEmpresa[] = [];
  for (const e of empresas) {
    const nome = e.nome_abreviado as string;
    const bancos = await consultar(
      cliente.from('bancos_horas').select('id').eq('empresa_id', e.id),
      'bancos da empresa'
    );
    const fechamentos = await consultar(
      cliente
        .from('bancos_horas_fechamentos')
        .select('id, banco_id, mes, ano, motivo')
        .in(
          'banco_id',
          bancos.map((b) => b.id)
        )
        .eq('vigente', true),
      'fechamentos vigentes'
    );
    if (fechamentos.length === 0) {
      console.log(`${nome}: nenhum fechamento gravado, nada a recalcular`);
      continue;
    }
    const meses = mesesARefazer(fechamentos as Parameters<typeof mesesARefazer>[0]);
    // Repositório novo por empresa: o cache não passa adiante
    const deps = {
      motor: comCache(criarRepositorioSupabase(db)),
      legado: criarRepositorioSombra(db),
    };
    // Cenário "antes" = cadastro atual: o que mudar em relação ao gravado vem do cadastro
    const r = await avaliarEmpresa(deps, { id: e.id as string, nome }, meses, {});
    avaliacoesCalculadas.push(r);
    console.log(
      `${nome}: ${r.situacao} (${meses.map((m) => `${m.mes.mes}/${m.mes.ano}`).join(', ')})`
    );
    if (r.erro) console.log(`  erro: ${r.erro}`);
  }

  // Toda diferença aqui é a correção do cadastro: entram todas as da lista
  const { avaliacoes } = incluirDivergentes(avaliacoesCalculadas, nomes);

  mkdirSync(PASTA_SAIDA, { recursive: true });
  const sql = resolve(PASTA_SAIDA, 'recalculo_cadastro.sql');
  const csv = resolve(PASTA_SAIDA, 'recalculo_cadastro_relatorio.csv');
  const motivo = `Recálculo dos fechamentos após correção do cadastro: ${nomes
    .map((n) => `${n} (${EMPRESAS[n]})`)
    .join('; ')}`;
  writeFileSync(
    sql,
    gerarSql(avaliacoes, {
      motivo,
      titulo: 'Recálculo dos fechamentos depois da correção do cadastro',
      script: 'executar-recalculo-cadastro.ts',
    }),
    'utf8'
  );
  writeFileSync(csv, '\uFEFF' + gerarRelatorio(avaliacoes), 'utf8');

  console.log(`SQL: ${sql}`);
  console.log(`Relatório: ${csv}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
