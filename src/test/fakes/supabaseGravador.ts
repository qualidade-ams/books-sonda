/**
 * Supabase falso que só grava as consultas: de qual tabela/view e com qual `select`.
 *
 * Serve para conferir a FONTE dos dados (ex.: Fase 7, nenhuma consulta ao cadastro antigo
 * `empresas_clientes`/`empresa_produtos`), coisa que o banco em memória não confere porque
 * ignora as colunas e não monta embutidos. Qualquer método do query builder é aceito e
 * encadeável; ao aguardar, devolve a resposta configurada para a tabela (padrão: lista vazia).
 */

interface Resposta {
  data: any;
  error: { message: string; code?: string } | null;
  count?: number;
}

export interface ConsultaGravada {
  tabela: string;
  select: string | null;
  /** Demais métodos chamados na cadeia (filtros, ordem), na ordem em que vieram */
  chamadas: Array<[string, unknown[]]>;
}

export interface SupabaseGravador {
  from(tabela: string): any;
  rpc(nome: string, args?: Record<string, unknown>): Promise<Resposta>;
  consultas: ConsultaGravada[];
  /** Respostas por tabela; `single`/`maybeSingle` devolvem o primeiro item da lista */
  respostas: Record<string, any>;
}

/** Junta select e tabela num texto só, sem espaços, para conferir o que foi pedido */
export const textoDasConsultas = (g: SupabaseGravador) =>
  g.consultas.map((c) => `${c.tabela}:${(c.select ?? '').replace(/\s+/g, '')}`).join('\n');

export function criarSupabaseGravador(respostas: Record<string, any> = {}): SupabaseGravador {
  const gravador: SupabaseGravador = {
    consultas: [],
    respostas,
    from(tabela: string) {
      const consulta: ConsultaGravada = { tabela, select: null, chamadas: [] };
      gravador.consultas.push(consulta);
      let unico: 'single' | 'maybe' | null = null;
      const resolver = (): Resposta => {
        const dados = gravador.respostas[tabela] ?? [];
        if (unico) {
          const item = Array.isArray(dados) ? (dados[0] ?? null) : dados;
          return {
            data: item,
            error:
              item || unico === 'maybe' ? null : { message: 'não encontrado', code: 'PGRST116' },
          };
        }
        const lista = Array.isArray(dados) ? dados : [dados];
        return { data: lista, error: null, count: lista.length };
      };
      const cadeia: any = new Proxy(
        {},
        {
          get(_alvo, metodo: string) {
            if (metodo === 'then') {
              return (ok: (r: Resposta) => unknown, falha?: (e: unknown) => unknown) =>
                Promise.resolve(resolver()).then(ok, falha);
            }
            return (...args: unknown[]) => {
              if (metodo === 'select' && consulta.select === null) {
                consulta.select = typeof args[0] === 'string' ? args[0] : '*';
              } else {
                consulta.chamadas.push([metodo, args]);
              }
              if (metodo === 'single') unico = 'single';
              if (metodo === 'maybeSingle') unico = 'maybe';
              return cadeia;
            };
          },
        }
      );
      return cadeia;
    },
    async rpc() {
      return { data: null, error: null };
    },
  };
  return gravador;
}
