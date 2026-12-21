/**
 * Gera o SQL do recálculo dos fechamentos depois da carga retroativa de Produto/Módulo
 * (regras em recalculo.ts). Só lê o banco; quem grava é o SQL, rodado à mão no SQL Editor.
 *
 *   $env:SUPABASE_SERVICE_ROLE_KEY = '<chave service role>'   # PowerShell, só neste terminal
 *   export SUPABASE_SERVICE_ROLE_KEY='<chave service role>'    # bash
 *   npx vite-node scripts/recalculo-fechamentos/executar.ts
 *
 * A URL vem de SUPABASE_URL ou, sem ela, do VITE_SUPABASE_URL do .env / .env.local.
 * Saída (fora do git): scripts/recalculo-fechamentos/saida/
 *   recalculo_fechamentos.sql            a gravação, para revisar e rodar
 *   recalculo_fechamentos_relatorio.csv  o que muda em cada empresa, e quem ficou de fora
 */

import { createClient } from '@supabase/supabase-js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const MOTIVO_CARGA = 'Carga retroativa de produto/módulo (planilha de 21/12/2026)';
/**
 * Divergentes que o usuário aprovou incluir, com o recálculo completo (a carga e o que mudou desde
 * o fechamento):
 *   21/12/2026, 1ª gravação (feita): ABBVIE, AMCOR, DIA BRASIL, SAINT GOBAIN, STEMAC,
 *     NOVO NORDISK SP e FORJAS TAURUS — só a divisão do saldo entre os bancos mudou.
 *   21/12/2026, 2ª gravação: BRFOODS e EXXONMOBIL — valem o cadastro atual do banco (baseline do
 *     Comex da BRFOODS; tickets no Fiscal da EXXONMOBIL).
 * Ficam de fora SUZANO e VALFILM (retroativos pendentes) e KLABIN (sem efeito da carga).
 */
const DIVERGENTES_APROVADAS = ['BRFOODS', 'EXXONMOBIL'];

const PASTA_SAIDA = resolve(process.cwd(), 'scripts', 'recalculo-fechamentos', 'saida');

type Linha = Record<string, any>;

function urlDoProjeto(): string {
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL;
  for (const arquivo of ['.env.local', '.env']) {
    const caminho = resolve(process.cwd(), arquivo);
    if (!existsSync(caminho)) continue;
    const linha = readFileSync(caminho, 'utf8')
      .split(/\r?\n/)
      .find((l) => l.startsWith('VITE_SUPABASE_URL='));
    if (linha)
      return linha
        .slice('VITE_SUPABASE_URL='.length)
        .trim()
        .replace(/^["']|["']$/g, '');
  }
  throw new Error('Defina SUPABASE_URL (ou VITE_SUPABASE_URL no .env).');
}

async function consultar(
  promessa: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  oQue: string
) {
  const { data, error } = await promessa;
  if (error) throw new Error(`Falha ao ler ${oQue}: ${error.message}`);
  return (data ?? []) as Linha[];
}

const indice = (m: MesAno) => m.ano * 12 + (m.mes - 1);

async function main() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('Defina SUPABASE_SERVICE_ROLE_KEY neste terminal.');
  const cliente = createClient(urlDoProjeto(), chave, { auth: { persistSession: false } });
  const db = cliente as unknown as ClienteSupabase;

  // 1. Requerimentos da carga e o primeiro mês de cada empresa
  const daCarga = await consultar(
    cliente.from('requerimentos_bancos').select('requerimento_id').eq('motivo', MOTIVO_CARGA),
    'requerimentos da carga'
  );
  const cargaIds = new Set(daCarga.map((r) => r.requerimento_id as string));
  const primeiroMes = new Map<string, MesAno>();
  const ids = [...cargaIds];
  for (let i = 0; i < ids.length; i += 100) {
    const lote = await consultar(
      cliente
        .from('requerimentos')
        .select('id, cliente_id, mes_cobranca')
        .in('id', ids.slice(i, i + 100)),
      'requerimentos'
    );
    for (const r of lote) {
      const m = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec(r.mes_cobranca ?? '');
      if (!m) continue;
      const mes = { mes: Number(m[1]), ano: Number(m[2]) };
      const atual = primeiroMes.get(r.cliente_id);
      if (!atual || indice(mes) < indice(atual)) primeiroMes.set(r.cliente_id, mes);
    }
  }
  console.log(`Requerimentos da carga: ${cargaIds.size}; empresas: ${primeiroMes.size}`);

  // 2. Meses fechados de cada empresa a partir do primeiro mês da carga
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
    if (bancos.length === 0) continue;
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

    const porMes = new Map<number, MesARefazer>();
    for (const f of fechamentos) {
      const i = indice(f as MesAno);
      const m = porMes.get(i) ?? {
        mes: { mes: f.mes, ano: f.ano },
        transicao: false,
        vigentes: [],
      };
      m.vigentes.push(f.id);
      if (f.motivo === 'transicao') m.transicao = true;
      porMes.set(i, m);
    }
    aRefazer.push({
      id: empresaId,
      nome: nomes.get(empresaId) ?? empresaId,
      meses: [...porMes.values()],
    });
  }
  aRefazer.sort((a, b) => a.nome.localeCompare(b.nome));
  console.log(`Empresas com mês fechado a partir da carga: ${aRefazer.length}`);

  // 3. Cálculo, uma empresa por vez (repositório novo por empresa: o cache não passa adiante)
  const avaliacoesCalculadas: AvaliacaoEmpresa[] = [];
  for (const [n, e] of aRefazer.entries()) {
    const deps = {
      motor: comCache(criarRepositorioSupabase(db)),
      legado: criarRepositorioSombra(db),
    };
    const r = await avaliarEmpresa(deps, e, e.meses, cargaIds);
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
  const sql = resolve(PASTA_SAIDA, 'recalculo_fechamentos.sql');
  const csv = resolve(PASTA_SAIDA, 'recalculo_fechamentos_relatorio.csv');
  writeFileSync(sql, gerarSql(avaliacoes), 'utf8');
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
