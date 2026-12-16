/**
 * Cadastro dos bancos de horas na tela Empresas (Modelagem_Fase3.md, seção 4).
 * Datas no formato do banco (AAAA-MM-DD, sempre dia 1 nas vigências).
 */

import type { Autoria } from '@/types/catalogo';

export type TipoContrato = 'horas' | 'tickets' | 'ambos';

export interface EscopoBancoCadastro {
  produtoId: string;
  /** Nulo = produto inteiro, inclusive módulos criados depois */
  moduloId: string | null;
}

/**
 * Um período de um item do escopo (decisão de 16/12/2026). O escopo em aberto (fim nulo) é o
 * que a árvore marca; os encerrados ficam no histórico.
 */
export interface VigenciaEscopoCadastro extends EscopoBancoCadastro {
  id: string;
  /** Dia 1 do primeiro mês; nulo = desde o início do banco */
  inicio: string | null;
  /** Dia 1 do último mês coberto; nulo = em aberto */
  fim: string | null;
  /** Por que foi encerrado */
  motivo: string | null;
}

/**
 * Encerra o produto (moduloId nulo: todos os itens dele) ou o módulo. Módulo de produto marcado
 * inteiro divide o produto nos módulos que sobram, a partir do mês seguinte.
 */
export interface EncerrarEscopoInput {
  bancoId: string;
  produtoId: string;
  moduloId: string | null;
  /** Dia 1 do último mês coberto */
  ultimoMes: string;
  motivo: string;
}

/** Período novo do produto/módulo no banco, a partir do mês escolhido (dia 1) */
export interface NovaVigenciaEscopoInput {
  bancoId: string;
  produtoId: string;
  moduloId: string | null;
  desde: string;
}

export interface FiltroIc {
  operador: 'contem' | 'igual';
  valor: string;
}

export interface VigenciaBaselineCadastro extends Autoria {
  id: string;
  dataInicio: string;
  /** Nulo = vigente */
  dataFim: string | null;
  baselineMinutos: number | null;
  baselineTickets: number | null;
  /** mensal: todo mês · anual: só no mês de início, todo ano */
  credito: 'mensal' | 'anual';
  motivo: string | null;
}

export interface VigenciaRepasseCadastro extends Autoria {
  id: string;
  dataInicio: string;
  dataFim: string | null;
  percentualMensal: number;
  percentualDentroPeriodo: number | null;
  percentualEntrePeriodos: number | null;
  motivo: string | null;
}

/** Campos editáveis de um banco */
export interface ParametrosBanco {
  nome: string;
  descricao: string | null;
  padrao: boolean;
  tipoContrato: TipoContrato;
  periodoApuracao: number;
  inicioVigencia: string;
  /** Último mês em que o banco vale; nulo = tempo indeterminado */
  fimVigencia: string | null;
  /** 1 a 28 */
  diaInicioApuracao: number;
  /** 0 = último dia do mês */
  diaFimApuracao: number;
  taxaProduto: 'GALLERY' | 'OUTROS';
  taxaTipoHora: 'excedente' | 'normal';
  repasseEspecial: 'nenhum' | 'por_periodo';
  duracaoPeriodoMeses: number | null;
  periodosAteZerar: number | null;
  consomeOutrosBancos: boolean;
  filtroIc: FiltroIc | null;
  /** O escopo em aberto */
  escopo: EscopoBancoCadastro[];
}

export interface BancoCadastro extends Autoria, ParametrosBanco {
  id: string;
  empresaId: string;
  ordem: number;
  ativo: boolean;
  visivelCliente: boolean;
  /** Banco padrão da carga que ainda acompanha o legado; editar desliga */
  espelhaLegado: boolean;
  /** Todos os períodos do escopo, em aberto e encerrados */
  vigenciasEscopo: VigenciaEscopoCadastro[];
  baselines: VigenciaBaselineCadastro[];
  repasses: VigenciaRepasseCadastro[];
}

export interface ValoresBaseline {
  baselineMinutos: number | null;
  baselineTickets: number | null;
  credito: 'mensal' | 'anual';
}

export interface ValoresRepasse {
  percentualMensal: number;
  percentualDentroPeriodo: number | null;
  percentualEntrePeriodos: number | null;
}

export interface NovoBancoInput extends ParametrosBanco {
  empresaId: string;
  baseline: ValoresBaseline;
  repasse: ValoresRepasse;
}

export type NovaVigenciaInput =
  | { bancoId: string; tipo: 'baseline'; desde: string; valores: ValoresBaseline; motivo: string }
  | { bancoId: string; tipo: 'repasse'; desde: string; valores: ValoresRepasse; motivo: string };

/**
 * Correção de uma vigência existente. desde: dia 1 do primeiro mês; ate: dia 1 do último
 * mês, nulo = em aberto (só a última). A vizinha acompanha a fronteira no banco.
 */
export type EditarVigenciaInput =
  | {
      vigenciaId: string;
      tipo: 'baseline';
      desde: string;
      ate: string | null;
      valores: ValoresBaseline;
      motivo: string;
    }
  | {
      vigenciaId: string;
      tipo: 'repasse';
      desde: string;
      ate: string | null;
      valores: ValoresRepasse;
      motivo: string;
    };

/**
 * Exclusão de uma vigência: os meses dela passam para a anterior (se for a primeira,
 * para a seguinte). A última que sobrou não sai.
 */
export interface ExcluirVigenciaInput {
  vigenciaId: string;
  tipo: 'baseline' | 'repasse';
  motivo: string;
}
