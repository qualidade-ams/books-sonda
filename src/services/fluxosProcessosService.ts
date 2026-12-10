/**
 * Fluxos de Processos: árvore de grupos, cargos, processos (dados, fluxo BPMN e mapa mental),
 * versões e anexos das etapas. O status só muda por processo_mudar_status; a gravação dos dados
 * confere o updated_at lido, para não sobrescrever o que outra pessoa salvou.
 */

import { supabase } from '@/integrations/supabase/client';
import { dadosProcessoSchema, novoProcessoSchema } from '@/schemas/fluxosProcessosSchemas';
import type {
  AcaoLinkPublico,
  AcaoStatusProcesso,
  AnexoEtapa,
  CargoProcesso,
  DetalheProcesso,
  DetalhePublico,
  EstruturaProcessos,
  EstruturaPublica,
  FluxoProcesso,
  GrupoArvore,
  LinkPublicoPasta,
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

/** O código do processo é único (índice processos_codigo_uq): avisa sem o texto do banco */
const falhaComCodigo = (acao: string, erro: { message: string; code?: string }, codigo: string) =>
  erro.code === '23505' && erro.message.includes('processos_codigo_uq')
    ? new Error(`Já existe um processo com o código "${codigo}". Use outro código.`)
    : falha(acao, erro);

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

interface LinhaProcessoPublico {
  id: string;
  grupo_id: string;
  versao: string;
  publicado_em: string;
  codigo: string | null;
  nome: string;
  dono_cargo_id: string | null;
  objetivo: string;
  escopo: string;
  gatilho: string;
  indicadores: string[];
  regras: string[];
}

interface LinhaLink {
  grupo_id: string;
  token: string;
  ativo: boolean;
}

const paraLink = (l: LinhaLink): LinkPublicoPasta => ({
  grupoId: l.grupo_id,
  token: l.token,
  ativo: l.ativo,
});

function montarArvore(linhas: LinhaGrupo[], raiz: string | null = null): GrupoArvore[] {
  const ordenadas = [...linhas].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
  const filhosDe = (pai: string | null): GrupoArvore[] =>
    ordenadas
      .filter((g) => (g.pai_id ?? null) === pai)
      .map((g) => ({ id: g.id, nome: g.nome, filhos: filhosDe(g.id) }));
  return filhosDe(raiz);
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
    if (error) throw falhaComCodigo('criar o processo', error, codigo);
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
    if (error) throw falhaComCodigo('salvar o processo', error, d.codigo);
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

  /** Leva o processo para outra pasta (no fim dela), em qualquer status: a pasta não faz parte da versão */
  async mover(processoId: string, grupoId: string): Promise<void> {
    const { error } = await this.cliente.rpc('processo_mover', {
      p_processo_id: processoId,
      p_grupo_id: grupoId,
    });
    if (error) throw falha('mover o processo', error);
  }

  /** Ordem dos processos da pasta, na ordem da lista (alfabética ou arrastando um para antes de outro) */
  async reordenar(grupoId: string, ids: string[]): Promise<void> {
    const { error } = await this.cliente.rpc('processos_reordenar', {
      p_grupo_id: grupoId,
      p_ids: ids,
    });
    if (error) throw falha('ordenar os processos', error);
  }

  async renomearPasta(grupoId: string, nome: string): Promise<void> {
    const limpo = nome.trim();
    if (!limpo) throw new Error('Informe o nome da pasta.');
    const { error } = await this.cliente
      .from('processos_grupos')
      .update({ nome: limpo })
      .eq('id', grupoId);
    if (error) throw falha('renomear a pasta', error);
  }

  /** Código em qualquer status, sem nova versão (o retrato publicado acompanha); vazio = sem código */
  async alterarCodigo(processoId: string, codigo: string): Promise<void> {
    const limpo = codigo.trim();
    const { error } = await this.cliente.rpc('processo_alterar_codigo', {
      p_processo_id: processoId,
      p_codigo: limpo,
    });
    if (error) throw falhaComCodigo('alterar o código', error, limpo);
  }

  /** Ordem das pastas irmãs, na ordem da lista */
  async reordenarPastas(ids: string[]): Promise<void> {
    const resultados = await Promise.all(
      ids.map((id, ordem) => this.cliente.from('processos_grupos').update({ ordem }).eq('id', id))
    );
    const erro = resultados.find((r) => r.error)?.error;
    if (erro) throw falha('ordenar as pastas', erro);
  }

  /** Nova pasta no fim das irmãs (paiId nulo = topo da árvore) */
  async criarPasta(paiId: string | null, nome: string): Promise<string> {
    const limpo = nome.trim();
    if (!limpo) throw new Error('Informe o nome da pasta.');
    const irmas = this.cliente.from('processos_grupos').select('ordem');
    const { data: ultima, error: erroOrdem } = await (
      paiId ? irmas.eq('pai_id', paiId) : irmas.is('pai_id', null)
    )
      .order('ordem', { ascending: false })
      .limit(1);
    if (erroOrdem) throw falha('criar a pasta', erroOrdem);
    const { data, error } = await this.cliente
      .from('processos_grupos')
      .insert({ pai_id: paiId, nome: limpo, ordem: (ultima?.[0]?.ordem ?? -1) + 1 })
      .select('id')
      .single();
    if (error) throw falha('criar a pasta', error);
    return data.id;
  }

  /**
   * Rascunho que nunca foi publicado vira pasta no mesmo lugar, com o código e o nome dele.
   * O processo (e o fluxo do rascunho) é excluído; se a exclusão não acontece, a pasta é desfeita.
   */
  async transformarEmPasta(processoId: string): Promise<string> {
    const { data: p, error } = await this.cliente
      .from('processos')
      .select('grupo_id, codigo, nome, status, versao')
      .eq('id', processoId)
      .single();
    if (error) throw falha('transformar em pasta', error);
    if (p.status !== 'rascunho' || !String(p.versao).startsWith('0.')) {
      throw new Error('Só o rascunho que nunca foi publicado pode virar pasta.');
    }
    const pastaId = await this.criarPasta(p.grupo_id, [p.codigo, p.nome].filter(Boolean).join(' '));
    const { data: excluidos, error: erroExcluir } = await this.cliente
      .from('processos')
      .delete()
      .eq('id', processoId)
      .select('id');
    if (erroExcluir || !excluidos?.length) {
      await this.cliente.from('processos_grupos').delete().eq('id', pastaId);
      throw falha(
        'transformar em pasta',
        erroExcluir ?? { message: 'o processo não pôde ser excluído.' }
      );
    }
    return pastaId;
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

  /** Pasta do link público (sem login); nulo se o link não existe ou foi desativado */
  async carregarPublico(token: string): Promise<EstruturaPublica | null> {
    const { data, error } = await this.cliente.rpc('processos_publico', { p_token: token });
    if (error) throw falha('carregar os processos', error);
    if (!data) return null;
    const d = data as unknown as {
      raiz: EstruturaPublica['raiz'];
      grupos: LinhaGrupo[];
      cargos: CargoProcesso[];
      processos: LinhaProcessoPublico[];
    };
    return {
      raiz: d.raiz,
      grupos: montarArvore(d.grupos ?? [], d.raiz.id),
      cargos: d.cargos ?? [],
      processos: (d.processos ?? []).map((p): Processo => ({
        id: p.id,
        codigo: p.codigo ?? '',
        nome: p.nome,
        grupoId: p.grupo_id,
        status: 'publicado',
        versao: p.versao,
        donoCargoId: p.dono_cargo_id ?? '',
        objetivo: p.objetivo ?? '',
        escopo: p.escopo ?? '',
        gatilho: p.gatilho ?? '',
        indicadores: p.indicadores ?? [],
        regras: p.regras ?? [],
        atualizadoEm: p.publicado_em,
        atualizadoPor: null,
      })),
    };
  }

  /** Fluxo e mapa do processo no link público; nulo se não é da pasta ou não está publicado */
  async carregarDetalhePublico(token: string, processoId: string): Promise<DetalhePublico | null> {
    const { data, error } = await this.cliente.rpc('processos_publico_detalhe', {
      p_token: token,
      p_processo_id: processoId,
    });
    if (error) throw falha('carregar o processo', error);
    if (!data) return null;
    const d = data as unknown as {
      versao: string;
      fluxo: FluxoProcesso | null;
      mapa_mental: DetalhePublico['mapaMental'];
    };
    return { versao: d.versao, fluxo: d.fluxo ?? FLUXO_VAZIO, mapaMental: d.mapa_mental ?? null };
  }

  async listarLinksPublicos(): Promise<LinkPublicoPasta[]> {
    const { data, error } = await this.cliente
      .from('processos_links_publicos')
      .select('grupo_id, token, ativo');
    if (error) throw falha('carregar os links públicos', error);
    return ((data ?? []) as LinhaLink[]).map(paraLink);
  }

  /** Desativa, reativa ou troca o link (o antigo para de abrir) */
  async alterarLinkPublico(grupoId: string, acao: AcaoLinkPublico): Promise<LinkPublicoPasta> {
    const { data, error } = await this.cliente.rpc('processos_link_publico_alterar', {
      p_grupo_id: grupoId,
      p_acao: acao,
    });
    if (error) throw falha('alterar o link público', error);
    return paraLink(data as unknown as LinhaLink);
  }
}

export const fluxosProcessosService = new FluxosProcessosService();
