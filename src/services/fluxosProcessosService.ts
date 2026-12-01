/**
 * Fluxos de Processos: árvore de grupos, cargos, processos (dados, fluxo BPMN e mapa mental),
 * versões e anexos das etapas. O status só muda por processo_mudar_status; a gravação dos dados
 * confere o updated_at lido, para não sobrescrever o que outra pessoa salvou.
 */

import { supabase } from '@/integrations/supabase/client';
import { dadosProcessoSchema, novoProcessoSchema } from '@/schemas/fluxosProcessosSchemas';
import type {
  AcaoStatusProcesso,
  AnexoEtapa,
  CargoProcesso,
  DetalheProcesso,
  EstruturaProcessos,
  FluxoProcesso,
  GrupoArvore,
  NovoProcessoInput,
  Processo,
  SalvarProcessoInput,
  StatusProcesso,
  VersaoProcesso,
} from '@/types/fluxosProcessos';

type Cliente = typeof supabase;

const BUCKET_ANEXOS = 'processos-anexos';
const VALIDADE_LINK_ANEXO_S = 60;
const FLUXO_VAZIO: FluxoProcesso = { nodes: [], edges: [] };

const COLUNAS_PROCESSO =
  'id, grupo_id, codigo, nome, ordem, dono_cargo_id, status, versao, objetivo, escopo, gatilho, indicadores, regras, updated_at, updated_by';

const falha = (acao: string, erro: { message: string }) =>
  new Error(`Falha ao ${acao}: ${erro.message}`);

interface LinhaGrupo {
  id: string;
  pai_id: string | null;
  nome: string;
  ordem: number;
}

interface LinhaProcesso {
  id: string;
  grupo_id: string;
  codigo: string | null;
  nome: string;
  dono_cargo_id: string | null;
  status: StatusProcesso;
  versao: string;
  objetivo: string;
  escopo: string;
  gatilho: string;
  indicadores: string[];
  regras: string[];
  updated_at: string;
  updated_by: string | null;
}

function montarArvore(linhas: LinhaGrupo[]): GrupoArvore[] {
  const ordenadas = [...linhas].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
  const filhosDe = (pai: string | null): GrupoArvore[] =>
    ordenadas
      .filter((g) => (g.pai_id ?? null) === pai)
      .map((g) => ({ id: g.id, nome: g.nome, filhos: filhosDe(g.id) }));
  return filhosDe(null);
}

/** "Manual do processo.pdf" → "Manual_do_processo.pdf" (chave aceita pelo Storage) */
function nomeSeguro(nome: string): string {
  return (
    nome
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/_+/g, '_') || 'anexo'
  );
}

export class FluxosProcessosService {
  constructor(private readonly cliente: Cliente = supabase) {}

  /** Nome de cada usuário (profiles); sem acesso ou sem nome, o id fica de fora */
  private async nomesDosUsuarios(ids: (string | null)[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter(Boolean))] as string[];
    if (!unicos.length) return new Map();
    const { data, error } = await this.cliente
      .from('profiles')
      .select('id, full_name')
      .in('id', unicos);
    if (error) return new Map();
    return new Map(
      (data ?? []).filter((p) => p.full_name).map((p) => [p.id, p.full_name as string])
    );
  }

  async carregarEstrutura(): Promise<EstruturaProcessos> {
    const [grupos, cargos, processos] = await Promise.all([
      this.cliente.from('processos_grupos').select('id, pai_id, nome, ordem'),
      this.cliente.from('processos_cargos').select('id, nome').order('nome'),
      this.cliente.from('processos').select(COLUNAS_PROCESSO).order('ordem').order('nome'),
    ]);
    if (grupos.error) throw falha('carregar os grupos de processos', grupos.error);
    if (cargos.error) throw falha('carregar os cargos', cargos.error);
    if (processos.error) throw falha('carregar os processos', processos.error);

    const linhas = (processos.data ?? []) as unknown as LinhaProcesso[];
    const nomes = await this.nomesDosUsuarios(linhas.map((p) => p.updated_by));

    return {
      grupos: montarArvore((grupos.data ?? []) as LinhaGrupo[]),
      cargos: (cargos.data ?? []) as CargoProcesso[],
      processos: linhas.map((p): Processo => ({
        id: p.id,
        codigo: p.codigo ?? '',
        nome: p.nome,
        grupoId: p.grupo_id,
        status: p.status,
        versao: p.versao,
        donoCargoId: p.dono_cargo_id ?? '',
        objetivo: p.objetivo ?? '',
        escopo: p.escopo ?? '',
        gatilho: p.gatilho ?? '',
        indicadores: p.indicadores ?? [],
        regras: p.regras ?? [],
        atualizadoEm: p.updated_at,
        atualizadoPor: p.updated_by ? (nomes.get(p.updated_by) ?? null) : null,
      })),
    };
  }

  async carregarDetalhe(processoId: string): Promise<DetalheProcesso> {
    const [processo, versoes] = await Promise.all([
      this.cliente
        .from('processos')
        .select('fluxo, mapa_mental, updated_at')
        .eq('id', processoId)
        .single(),
      this.cliente
        .from('processos_versoes')
        .select('versao, status, observacao, autor_id, data')
        .eq('processo_id', processoId)
        .order('data'),
    ]);
    if (processo.error) throw falha('carregar o processo', processo.error);
    if (versoes.error) throw falha('carregar as versões do processo', versoes.error);

    const linhas = versoes.data ?? [];
    const nomes = await this.nomesDosUsuarios(linhas.map((v) => v.autor_id));

    return {
      fluxo: (processo.data.fluxo as unknown as FluxoProcesso) ?? FLUXO_VAZIO,
      mapaMental: (processo.data.mapa_mental as unknown as DetalheProcesso['mapaMental']) ?? null,
      atualizadoEm: processo.data.updated_at,
      versoes: linhas.map((v): VersaoProcesso => ({
        versao: v.versao,
        status: v.status as StatusProcesso,
        autor: v.autor_id ? (nomes.get(v.autor_id) ?? 'Usuário desconhecido') : 'Sistema',
        data: v.data,
        observacao: v.observacao,
      })),
    };
  }

  /** Cria o processo (rascunho 0.1) e devolve o id */
  async criar(input: NovoProcessoInput): Promise<string> {
    const validado = novoProcessoSchema.safeParse(input);
    if (!validado.success) throw new Error(validado.error.issues[0].message);
    const { codigo, nome, grupoId, donoCargoId } = validado.data;

    const { data, error } = await this.cliente
      .from('processos')
      .insert({ codigo, nome, grupo_id: grupoId, dono_cargo_id: donoCargoId || null })
      .select('id')
      .single();
    if (error) throw falha('criar o processo', error);
    return data.id;
  }

  /** Grava dados, fluxo e mapa; devolve o novo updated_at */
  async salvar(processoId: string, input: SalvarProcessoInput): Promise<string> {
    const validado = dadosProcessoSchema.safeParse(input.dados);
    if (!validado.success) throw new Error(validado.error.issues[0].message);
    const d = validado.data;

    const { data, error } = await this.cliente
      .from('processos')
      .update({
        codigo: d.codigo || null,
        nome: d.nome,
        dono_cargo_id: d.donoCargoId || null,
        objetivo: d.objetivo,
        escopo: d.escopo,
        gatilho: d.gatilho,
        indicadores: d.indicadores,
        regras: d.regras,
        fluxo: input.fluxo as any,
        mapa_mental: input.mapaMental as any,
      })
      .eq('id', processoId)
      .eq('updated_at', input.atualizadoEmEsperado)
      .select('updated_at')
      .maybeSingle();
    if (error) throw falha('salvar o processo', error);
    if (!data) {
      throw new Error(
        'Outra pessoa alterou este processo depois que você o abriu. Recarregue para ver a versão atual.'
      );
    }
    return data.updated_at;
  }

  async mudarStatus(
    processoId: string,
    acao: AcaoStatusProcesso,
    observacao?: string
  ): Promise<void> {
    const { error } = await this.cliente.rpc('processo_mudar_status', {
      p_processo_id: processoId,
      p_acao: acao,
      p_observacao: observacao?.trim() || null,
    });
    if (error) throw falha('mudar o status do processo', error);
  }

  async enviarAnexo(processoId: string, arquivo: File): Promise<AnexoEtapa> {
    const id = crypto.randomUUID();
    const caminho = `${processoId}/${id}/${nomeSeguro(arquivo.name)}`;
    const { error } = await this.cliente.storage.from(BUCKET_ANEXOS).upload(caminho, arquivo, {
      contentType: arquivo.type || undefined,
    });
    if (error) throw falha('enviar o anexo', error);
    return {
      id,
      nome: arquivo.name,
      tamanho: `${Math.max(1, Math.round(arquivo.size / 1024))} KB`,
      caminho,
    };
  }

  /** Link temporário para baixar o anexo */
  async linkDoAnexo(caminho: string): Promise<string> {
    const { data, error } = await this.cliente.storage
      .from(BUCKET_ANEXOS)
      .createSignedUrl(caminho, VALIDADE_LINK_ANEXO_S);
    if (error) throw falha('abrir o anexo', error);
    return data.signedUrl;
  }
}

export const fluxosProcessosService = new FluxosProcessosService();
