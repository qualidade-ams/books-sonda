/**
 * Requerimentos exibidos nas abas do book (Requerimentos em Andamento e
 * Requerimentos Compensados): consulta, formatação e paginação das tabelas.
 */

import { supabase } from '@/integrations/supabase/client';
import { buscarParametrosLegado } from './empresaParametrosLegado';
import type { RequerimentoDescontadoData, RequerimentoEmDesenvolvimentoData } from '@/types/books';

/** Status que contam como requerimento faturado no mês (mesma regra dos Requerimentos Descontados do Consumo) */
const STATUS_FATURADOS = ['enviado_faturamento', 'faturado', 'concluido'];

/** Linhas por página nas abas de requerimentos (tela e PDF) */
export const REQUERIMENTOS_POR_PAGINA = 11;

export function paginarRequerimentosBook<T>(lista: T[]): T[][] {
  const paginas: T[][] = [];
  for (let i = 0; i < lista.length; i += REQUERIMENTOS_POR_PAGINA) {
    paginas.push(lista.slice(i, i + REQUERIMENTOS_POR_PAGINA));
  }
  return paginas;
}

/** Converte horas do requerimento (decimal ou "HH:MM") em minutos */
function paraMinutos(valor: string | number | null | undefined): number {
  if (!valor) return 0;
  if (typeof valor === 'string' && valor.includes(':')) {
    const [h, m] = valor.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }
  return Math.round((Number(valor) || 0) * 60);
}

function formatarMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "2026-06-11" → "11/06/2026" (parse manual para evitar o problema de timezone de +1 dia) */
function formatarData(data: string | null | undefined): string {
  if (!data) return '--';
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}

/** Contrato cujo consumo é contado em tickets (mesma regra do BookConsumo e do histórico do book) */
export function contratoEmTickets(tipoContrato: string | null | undefined): boolean {
  const tipo = (tipoContrato || '').toLowerCase();
  return tipo === 'tickets' || tipo === 'ticket' || tipo === 'ambos';
}

export function formatarRequerimentoParaBook(
  req: Record<string, any>,
  opcoes: { nomeCliente: string; ticketExterno: string; status: string; emTickets?: boolean }
): RequerimentoEmDesenvolvimentoData {
  const minutosFuncional = paraMinutos(req.horas_funcional);
  const minutosTecnico = paraMinutos(req.horas_tecnico);

  return {
    ...(opcoes.emTickets ? { tickets: Number(req.quantidade_tickets) || 0 } : {}),
    id: req.id,
    numero_chamado: req.chamado || '--',
    ticket_externo: opcoes.ticketExterno,
    cliente: opcoes.nomeCliente,
    modulo: req.modulo || '--',
    descricao: req.descricao || '',
    tipo_cobranca: req.tipo_cobranca || '--',
    horas_funcional: formatarMinutos(minutosFuncional),
    horas_tecnica: formatarMinutos(minutosTecnico),
    total_horas: formatarMinutos(minutosFuncional + minutosTecnico),
    data_envio: formatarData(req.data_envio),
    status: opcoes.status,
    valor_total:
      (Number(req.valor_total_funcional) || 0) + (Number(req.valor_total_tecnico) || 0) ||
      undefined,
    periodo_cobranca: req.mes_cobranca || undefined,
  };
}

/**
 * Requerimento do modal "Requerimentos de <mês>" do Consumo (clique num mês do gráfico).
 * As horas seguem como o modal sempre exibiu; tickets é a quantidade lançada no requerimento.
 */
export function formatarRequerimentoDoMesConsumo(
  req: Record<string, any>,
  mesCobranca: string
): RequerimentoDescontadoData {
  const temAsDuasHoras = Boolean(req.horas_funcional && req.horas_tecnico);
  const temOsDoisValores = Boolean(req.valor_total_funcional && req.valor_total_tecnico);

  return {
    id: req.id,
    numero_chamado: req.chamado || '--',
    cliente: req.cliente_id || '--',
    modulo: req.modulo || '--',
    tipo_cobranca: req.tipo_cobranca || '--',
    horas_funcional: req.horas_funcional?.toString() || '--',
    horas_tecnica: req.horas_tecnico?.toString() || '--',
    total_horas: temAsDuasHoras
      ? ((Number(req.horas_funcional) || 0) + (Number(req.horas_tecnico) || 0)).toString()
      : '--',
    tickets: Number(req.quantidade_tickets) || 0,
    data_envio: req.data_envio_faturamento || null,
    data_aprovacao: req.data_aprovacao || null,
    valor_total: temOsDoisValores
      ? (Number(req.valor_total_funcional) || 0) + (Number(req.valor_total_tecnico) || 0)
      : 0,
    periodo_cobranca: req.mes_cobranca || mesCobranca,
  };
}

/** Ticket externo (Aranda) de cada chamado, pelo número sem o prefixo "RF-" */
async function buscarTicketsExternos(chamados: string[]): Promise<Record<string, string>> {
  const numeros = chamados.map((chamado) => (chamado || '').replace('RF-', '')).filter(Boolean);
  if (numeros.length === 0) return {};

  const { data } = await supabase
    .from('apontamentos_tickets_aranda')
    .select('nro_solicitacao, ticket_externo')
    .in('nro_solicitacao', numeros);

  const mapa: Record<string, string> = {};
  (data || []).forEach((t) => {
    if (t.nro_solicitacao && t.ticket_externo) {
      mapa[t.nro_solicitacao] = t.ticket_externo.trim();
    }
  });
  return mapa;
}

/**
 * Requerimentos de Banco de Horas faturados com mês de cobrança igual ao mês do book.
 * Lança o erro da consulta (quem chama decide o fallback).
 */
export async function buscarRequerimentosFaturadosParaBook(
  empresaId: string,
  mes: number,
  ano: number
): Promise<RequerimentoEmDesenvolvimentoData[]> {
  const mesCobranca = `${String(mes).padStart(2, '0')}/${ano}`;

  const { data: requerimentos, error } = await supabase
    .from('requerimentos')
    .select('*')
    .eq('cliente_id', empresaId)
    .eq('mes_cobranca', mesCobranca)
    .eq('tipo_cobranca', 'Banco de Horas')
    .in('status', STATUS_FATURADOS)
    .order('chamado', { ascending: true });

  if (error) throw error;
  return formatarLinhas(empresaId, requerimentos || [], 'Faturado');
}

/**
 * Grava no book o que as abas de requerimentos buscariam em tempo real.
 * A rota do PDF roda sem login e o RLS de `requerimentos` bloqueia anon, então
 * sem isso a aba aparece na tela mas some do PDF. Segue a mesma regra dos hooks:
 * - Compensados: snapshot ausente (book gerado antes da aba existir);
 * - Em Andamento: snapshot vazio ou ausente.
 */
export async function garantirSnapshotRequerimentosBook(bookId: string): Promise<void> {
  const { data: book, error } = await (supabase as any)
    .from('books')
    .select(
      'empresa_id, mes, ano, dados_requerimentos_faturados, dados_requerimentos_em_desenvolvimento'
    )
    .eq('id', bookId)
    .single();

  if (error) throw error;

  const atualizacao: Record<string, RequerimentoEmDesenvolvimentoData[]> = {};

  if (!Array.isArray(book.dados_requerimentos_faturados)) {
    atualizacao.dados_requerimentos_faturados = await buscarRequerimentosFaturadosParaBook(
      book.empresa_id,
      book.mes,
      book.ano
    );
  }

  const emAndamento = book.dados_requerimentos_em_desenvolvimento;
  if (!Array.isArray(emAndamento) || emAndamento.length === 0) {
    const tempoReal = await buscarRequerimentosEmDesenvolvimentoParaBook(
      book.empresa_id,
      book.mes,
      book.ano
    );
    if (tempoReal.length > 0) atualizacao.dados_requerimentos_em_desenvolvimento = tempoReal;
  }

  if (Object.keys(atualizacao).length === 0) return;

  const { error: updateError } = await (supabase as any)
    .from('books')
    .update(atualizacao)
    .eq('id', bookId);

  if (updateError) throw updateError;
}

/**
 * Requerimentos de Banco de Horas lançados (ainda não enviados para faturamento)
 * com data de envio até o fim do mês do book. Mesma regra do snapshot gravado
 * pelo booksDataCollectorService; usado quando o snapshot do book está vazio.
 * Lança o erro da consulta (quem chama decide o fallback).
 */
export async function buscarRequerimentosEmDesenvolvimentoParaBook(
  empresaId: string,
  mes: number,
  ano: number
): Promise<RequerimentoEmDesenvolvimentoData[]> {
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const dataFimISO = `${ano}-${String(mes).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;

  const { data: requerimentos, error } = await supabase
    .from('requerimentos')
    .select('*')
    .eq('cliente_id', empresaId)
    .eq('tipo_cobranca', 'Banco de Horas')
    .eq('status', 'lancado')
    .lte('data_envio', dataFimISO)
    .order('chamado', { ascending: true });

  if (error) throw error;

  // Não exibir requerimentos com data de envio em mês posterior ao do book
  const doMes = (requerimentos || []).filter((req) => {
    if (!req.data_envio) return true;
    const [anoEnvio, mesEnvio] = req.data_envio.split('-').map(Number);
    return anoEnvio < ano || (anoEnvio === ano && mesEnvio <= mes);
  });

  return formatarLinhas(empresaId, doMes, 'Em desenvolvimento');
}

/** Formata as linhas com ticket externo e nome abreviado da empresa */
async function formatarLinhas(
  empresaId: string,
  requerimentos: Record<string, any>[],
  status: string
): Promise<RequerimentoEmDesenvolvimentoData[]> {
  if (requerimentos.length === 0) return [];

  const ticketsExternos = await buscarTicketsExternos(requerimentos.map((req) => req.chamado));

  // Nome de `empresas`; tipo de contrato do banco antigo (Fase 7, P1)
  const [{ data: empresa }, { tipo_contrato }] = await Promise.all([
    supabase.from('empresas').select('nome_abreviado').eq('id', empresaId).single(),
    // Como antes: falha ao ler o contrato cai no padrão, sem derrubar o Book
    buscarParametrosLegado(empresaId, 'tipo_contrato').catch(() => ({}) as Record<string, any>),
  ]);
  const nomeCliente = empresa?.nome_abreviado || '--';
  const emTickets = contratoEmTickets(tipo_contrato);

  return requerimentos.map((req) =>
    formatarRequerimentoParaBook(req, {
      nomeCliente,
      ticketExterno: ticketsExternos[(req.chamado || '').replace('RF-', '')] || '',
      status,
      emTickets,
    })
  );
}
