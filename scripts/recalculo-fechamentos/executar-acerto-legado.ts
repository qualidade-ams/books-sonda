/**
 * Levantamento do acerto do banco novo com o que o legado enviou ao cliente (regras em
 * acertoLegado.ts). Só lê o banco e não gera gravação: o SQL dos reajustes vem depois da
 * autorização do levantamento.
 *
 *   $env:SUPABASE_SERVICE_ROLE_KEY = '<chave service role>'   # PowerShell, só neste terminal
 *   npx vite-node scripts/recalculo-fechamentos/executar-acerto-legado.ts
 *
 * Empresas: as do modelo novo (multiplo) com Book fechado no legado. O Banco padrão fica fora
 * quando a empresa tem outro banco no mês. Empresa com mês acima de LIMITE fica de fora.
 * Saída (fora do git): scripts/recalculo-fechamentos/saida/
 *   acerto_legado_resumo.csv     uma linha por empresa
 *   acerto_legado_meses.csv      os meses com diferença, reajuste proposto e o que sobra
 *   acerto_legado_reajustes.json os reajustes propostos (para gerar o SQL depois)
 */

import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { criarRepositorioSombra } from '@/services/bancosHoras/repositorioSombra';
import {
  criarRepositorioSupabase,
  type ClienteSupabase,
} from '@/services/bancosHoras/repositorioSupabase';
import {
  chaveMes,
  levantarEmpresa,
  mesesAcimaDoLimite,
  type LevantamentoEmpresa,
} from './acertoLegado';
import { consultar, PASTA_SAIDA, urlDoProjeto } from './comum';

/**
 * Divergência alta: a empresa com algum mês acima disto fica de fora (inteira, porque o saldo
 * encadeia) até ser analisada. 22/12/2026: SONDA e CPFL não têm esse consumo no legado.
 */
const LIMITE = { minutos: 100 * 60, tickets: 50 };

/**
 * Divergência alta já analisada (22/12/2026): entram no acerto mesmo acima do LIMITE. Apontamentos
 * com mais de 24h (o legado lê o texto HH:MM, que perde os dias) e, na SUPERGASBRAS, o código
 * Alocação, que o legado não contava. O usuário autorizou os reajustes.
 */
const ANALISADAS = ['ABBOTT', 'ANGLO', 'CPFL ENERGIA', 'SHELL', 'SONDA', 'SUPERGASBRAS', 'SUZANO'];
const acimaDoLimite = (r: LevantamentoEmpresa) =>
  ANALISADAS.includes(r.empresa.nome) ? [] : mesesAcimaDoLimite(r, LIMITE);

/** Empresa com mais de um banco por solução: banco que recebe o acerto (nome → banco) */
const BANCO_ESCOLHIDO: Record<string, string> = {
  // 21/12/2026: os reajustes do legado da MOSAIC foram para o GALLERY
  'MOSAIC FERTILIZANTES': '6777ffa0-fbe2-4ad5-852c-e43f92d4facb',
};

const hhmm = (min: number) => {
  const a = Math.abs(Math.round(min));
  const texto = `${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
  return min < 0 ? `-${texto}` : texto;
};
const mesTexto = (m: { mes: number; ano: number }) => `${String(m.mes).padStart(2, '0')}/${m.ano}`;
const csv = (linhas: (string | number)[][]) =>
  '\uFEFF' +
  linhas
    .map((l) =>
      l.map((c) => (/[;"\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(';')
    )
    .join('\r\n');

async function main() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('Defina SUPABASE_SERVICE_ROLE_KEY neste terminal.');
  const cliente = createClient(urlDoProjeto(), chave, { auth: { persistSession: false } });
  const db = cliente as unknown as ClienteSupabase;

  // 1. Empresas do modelo novo com Book fechado no legado
  const empresas = (
    await consultar(
      cliente
        .from('empresas')
        .select('id, nome_abreviado')
        .eq('modelo_calculo', 'multiplo')
        .order('nome_abreviado'),
      'empresas'
    )
  ).map((e) => ({ id: e.id as string, nome: e.nome_abreviado as string }));

  const resultados: LevantamentoEmpresa[] = [];
  const erros: { nome: string; erro: string }[] = [];
  for (const [n, empresa] of empresas.entries()) {
    try {
      const bancos = await consultar(
        cliente.from('bancos_horas').select('id').eq('empresa_id', empresa.id),
        'bancos'
      );
      if (bancos.length === 0) continue;
      const fechados = await consultar(
        cliente
          .from('bancos_horas_fechamentos')
          .select('mes, ano')
          .in(
            'banco_id',
            bancos.map((b) => b.id)
          )
          .eq('vigente', true),
        'fechamentos do novo'
      );
      const r = await levantarEmpresa(
        { motor: criarRepositorioSupabase(db), legado: criarRepositorioSombra(db) },
        empresa,
        {
          bancoEscolhido: BANCO_ESCOLHIDO[empresa.nome],
          fechadosNoNovo: new Set(fechados.map((f) => chaveMes(f as { mes: number; ano: number }))),
        }
      );
      if (r.meses.length === 0) continue;
      resultados.push(r);
      const comAcerto = r.meses.filter((m) => m.acerto.horas || m.acerto.tickets).length;
      console.log(
        `[${n + 1}/${empresas.length}] ${empresa.nome}: ${comAcerto} mês(es) com diferença`
      );
    } catch (e) {
      erros.push({ nome: empresa.nome, erro: (e as Error).message });
      console.log(`[${n + 1}/${empresas.length}] ${empresa.nome}: ERRO ${(e as Error).message}`);
    }
  }

  // 2. Relatórios
  const resumo: (string | number)[][] = [
    [
      'empresa',
      'meses_legado',
      'meses_com_diferenca',
      'reajustes_entrada_horas',
      'reajustes_saida_horas',
      'reajustes_entrada_tickets',
      'reajustes_saida_tickets',
      'meses_sem_banco_no_novo',
      'meses_banco_a_decidir',
      'meses_fechados_no_novo_com_diferenca',
      'meses_que_ainda_nao_batem',
      'situacao',
    ],
  ];
  const meses: (string | number)[][] = [
    [
      'empresa',
      'mes',
      'banco_do_reajuste',
      'fechado_no_novo',
      'consumo_total_legado',
      'consumo_total_novo',
      'reajuste_horas',
      'tickets_legado',
      'tickets_novo',
      'reajuste_tickets',
      'saldo_legado',
      'saldo_novo_com_reajustes',
      'repasse_legado',
      'repasse_novo_com_reajustes',
      'observacao',
    ],
  ];
  const total = (u: { consumo: number; requerimentos: number; reajustes: number }) =>
    u.consumo + u.requerimentos - u.reajustes;

  for (const r of resultados) {
    const acima = acimaDoLimite(r);
    const soma = (tipo: 'entrada' | 'saida', campo: 'minutos' | 'tickets') =>
      r.reajustes.filter((x) => x.tipo === tipo).reduce((s, x) => s + x[campo], 0);
    const difere = r.meses.filter((m) => m.acerto.horas || m.acerto.tickets);
    const naoBatem = r.meses.filter((m) => m.residual.length > 0);
    const semBanco = r.meses.filter((m) => m.semBanco);
    const aDecidir = r.meses.filter((m) => !m.semBanco && !m.bancoId);
    const situacao =
      acima.length > 0
        ? `fora: divergência alta em ${acima.map((m) => mesTexto(m.mes)).join(', ')}`
        : aDecidir.length > 0
          ? 'escolher banco'
          : naoBatem.length > 0
            ? 'reajustes não bastam'
            : difere.length > 0
              ? 'reajustes acertam'
              : 'igual';
    resumo.push([
      r.empresa.nome,
      r.meses.length,
      difere.length,
      hhmm(soma('entrada', 'minutos')),
      hhmm(soma('saida', 'minutos')),
      soma('entrada', 'tickets'),
      soma('saida', 'tickets'),
      semBanco.length,
      aDecidir.length,
      difere.filter((m) => m.fechadoNoNovo).length,
      naoBatem.length,
      situacao,
    ]);

    for (const m of r.meses) {
      if (!m.acerto.horas && !m.acerto.tickets && m.residual.length === 0 && !m.semBanco) continue;
      const res = (u: 'horas' | 'tickets', medida: 'saldo' | 'repasse') =>
        m.residual.find((x) => x.unidade === u && x.medida === medida);
      const saldo = res('horas', 'saldo');
      const repasse = res('horas', 'repasse');
      const obs = [
        m.semBanco ? 'sem banco no novo neste mês' : '',
        !m.semBanco && !m.bancoId ? 'mais de um banco por solução: escolher o banco' : '',
        m.residual.length > 0 ? 'saldo/repasse ainda diferente depois dos reajustes' : '',
        m.residual.some((x) => x.unidade === 'tickets') ? 'diferença em tickets' : '',
      ]
        .filter(Boolean)
        .join('; ');
      meses.push([
        r.empresa.nome,
        mesTexto(m.mes),
        m.bancoNome ?? '',
        m.fechadoNoNovo ? 'sim' : 'não',
        hhmm(total(m.legado.horas)),
        hhmm(total(m.novo.horas)),
        m.acerto.horas
          ? `${m.acerto.horas > 0 ? 'entrada' : 'saída'} ${hhmm(Math.abs(m.acerto.horas))}`
          : '',
        m.unidades.includes('tickets') ? total(m.legado.tickets) : '',
        m.unidades.includes('tickets') ? total(m.novo.tickets) : '',
        m.acerto.tickets
          ? `${m.acerto.tickets > 0 ? 'entrada' : 'saída'} ${Math.abs(m.acerto.tickets)}`
          : '',
        saldo ? hhmm(saldo.legado) : '',
        saldo ? hhmm(saldo.novo) : '',
        repasse ? hhmm(repasse.legado) : '',
        repasse ? hhmm(repasse.novo) : '',
        obs,
      ]);
    }
  }
  for (const e of erros)
    resumo.push([e.nome, '', '', '', '', '', '', '', '', '', '', `erro: ${e.erro}`]);

  mkdirSync(PASTA_SAIDA, { recursive: true });
  const arquivos = {
    resumo: resolve(PASTA_SAIDA, 'acerto_legado_resumo.csv'),
    meses: resolve(PASTA_SAIDA, 'acerto_legado_meses.csv'),
    reajustes: resolve(PASTA_SAIDA, 'acerto_legado_reajustes.json'),
  };
  // O JSON (base do SQL) vai primeiro; um CSV aberto no Excel (EBUSY) só gera aviso
  const gravar = (caminho: string, conteudo: string) => {
    try {
      writeFileSync(caminho, conteudo, 'utf8');
    } catch (e) {
      console.error(
        `NÃO GRAVADO (feche o arquivo e rode de novo): ${caminho} — ${e.code ?? e.message}`
      );
    }
  };
  gravar(
    arquivos.reajustes,
    JSON.stringify(
      resultados
        .filter((r) => acimaDoLimite(r).length === 0)
        .map((r) => ({ empresa: r.empresa, reajustes: r.reajustes })),
      null,
      1
    )
  );
  gravar(arquivos.resumo, csv(resumo));
  gravar(arquivos.meses, csv(meses));

  const contagem = new Map<string, number>();
  for (const linha of resumo.slice(1)) {
    const fim = String(linha.at(-1));
    const s = fim.startsWith('erro')
      ? 'erro'
      : fim.startsWith('fora')
        ? 'fora (divergência alta)'
        : fim;
    contagem.set(s, (contagem.get(s) ?? 0) + 1);
  }
  console.log('Resumo:', Object.fromEntries(contagem));
  for (const [nome, caminho] of Object.entries(arquivos)) console.log(`${nome}: ${caminho}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
