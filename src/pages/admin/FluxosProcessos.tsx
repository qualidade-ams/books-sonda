// Fluxos de Processos: desenho BPMN, mapa mental, matriz RACI, procedimento e versões de cada processo.
import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CopyPlus,
  Download,
  FileText,
  Image,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Send,
  Sheet,
  Undo2,
  Workflow,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import AdminLayout from '@/components/admin/LayoutAdmin';
import {
  ArvoreProcessos,
  caminhoDoGrupo,
  gruposFolha,
} from '@/components/admin/fluxosProcessos/ArvoreProcessos';
import { EditorFluxo } from '@/components/admin/fluxosProcessos/EditorFluxo';
import {
  baixarDataUrl,
  documentoProcedimento,
  nomeArquivoProcesso,
  planilhaMatrizRaci,
} from '@/components/admin/fluxosProcessos/exportacao';
import { gerarMapaMental, MapaMental } from '@/components/admin/fluxosProcessos/MapaMental';
import { MatrizRaci } from '@/components/admin/fluxosProcessos/MatrizRaci';
import { Procedimento } from '@/components/admin/fluxosProcessos/Procedimento';
import { BADGE_STATUS, formatarData, nomeCargo } from '@/components/admin/fluxosProcessos/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAtualizarAoAbrir } from '@/hooks/useAtualizarAoAbrir';
import {
  CHAVE_FLUXOS_PROCESSOS,
  useDetalheProcesso,
  useFluxosProcessos,
} from '@/hooks/useFluxosProcessos';
import { usePermissions } from '@/hooks/usePermissions';
import { useRascunhoProcesso } from '@/hooks/useRascunhoProcesso';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import type { AcaoStatusProcesso, NoMapa, StatusProcesso } from '@/types/fluxosProcessos';

const FOCO = 'focus:ring-sonda-blue focus:border-sonda-blue';
const CLASSE_ABA =
  'data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm text-gray-500 font-medium';
const NOVO_VAZIO = { codigo: '', nome: '', grupoId: '', donoCargoId: '' };

function CardEstatistica({
  titulo,
  valor,
  icone: Icone,
  cor,
}: {
  titulo: string;
  valor: number;
  icone: typeof Workflow;
  cor: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className={cn('text-xs lg:text-sm font-medium', cor)}>
          <div className="flex items-center gap-2">
            <Icone className="h-4 w-4" />
            {titulo}
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <div
          className={cn(
            'text-xl lg:text-2xl font-bold',
            cor === 'text-gray-600 dark:text-gray-400' ? 'text-gray-900 dark:text-white' : cor
          )}
        >
          {valor}
        </div>
      </CardContent>
    </Card>
  );
}

/** Espera alguns quadros até o editor (aba Fluxo) registrar a captura */
async function aguardarCaptura(ref: { current: (() => Promise<string>) | null }) {
  for (let i = 0; i < 30 && !ref.current; i++) {
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
  return ref.current;
}

export default function FluxosProcessos() {
  useAtualizarAoAbrir(CHAVE_FLUXOS_PROCESSOS);
  const { toast } = useToast();
  const { hasPermission } = usePermissions();
  const podeEditar = hasPermission('fluxos_processos', 'edit');

  const {
    grupos,
    cargos,
    processos,
    isLoading,
    error,
    recarregar,
    criar,
    isCriando,
    salvar,
    isSalvando,
    mudarStatus,
    isMudandoStatus,
    enviarAnexo,
    abrirAnexo,
  } = useFluxosProcessos();

  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [aba, setAba] = useState('fluxo');
  const [busca, setBusca] = useState('');
  const [novoAberto, setNovoAberto] = useState(false);
  const [novo, setNovo] = useState(NOVO_VAZIO);
  const [tentouCriar, setTentouCriar] = useState(false);
  const [trocarPara, setTrocarPara] = useState<string | null>(null);
  const [mapaGerado, setMapaGerado] = useState<NoMapa | null>(null);
  const [exportando, setExportando] = useState(false);
  const capturaRef = useRef<(() => Promise<string>) | null>(null);

  const processoDoBanco = processos.find((p) => p.id === selecionadoId);
  const {
    detalhe,
    isLoading: carregandoDetalhe,
    error: erroDetalhe,
  } = useDetalheProcesso(processoDoBanco ? selecionadoId : null);
  const rascunho = useRascunhoProcesso(processoDoBanco, detalhe);
  const processo = rascunho.processo;
  const fluxo = rascunho.fluxo;
  const somenteLeitura = !podeEditar || processo?.status === 'publicado';

  // Primeiro processo da lista ao abrir a tela
  useEffect(() => {
    if (!selecionadoId && processos.length) setSelecionadoId(processos[0].id);
  }, [processos, selecionadoId]);

  // Mapa mental gerado do fluxo enquanto não houver um salvo (não conta como alteração)
  useEffect(() => {
    setMapaGerado(null);
  }, [selecionadoId]);
  useEffect(() => {
    if (aba === 'mapa' && processo && !rascunho.mapaMental && !mapaGerado) {
      setMapaGerado(gerarMapaMental(processo, fluxo, cargos));
    }
  }, [aba, processo, rascunho.mapaMental, mapaGerado, fluxo, cargos]);
  const mapaExibido = rascunho.mapaMental ?? mapaGerado;

  // Aviso do navegador ao sair com alteração não salva
  useEffect(() => {
    if (!rascunho.alterado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [rascunho.alterado]);

  const selecionar = (id: string) => {
    if (id === selecionadoId) return;
    if (rascunho.alterado) setTrocarPara(id);
    else setSelecionadoId(id);
  };

  const salvarAlteracoes = async () => {
    if (!processo) return;
    try {
      const novoAtualizadoEm = await salvar(processo.id, rascunho.paraGravar());
      rascunho.marcarSalvo(novoAtualizadoEm);
    } catch {
      // O hook já avisou
    }
  };

  const executarAcao = async (acao: AcaoStatusProcesso) => {
    if (!processo) return;
    try {
      await mudarStatus(processo.id, acao);
    } catch {
      // O hook já avisou
    }
  };

  const exportar = async (formato: 'png' | 'pdf' | 'xlsx') => {
    if (!processo) return;
    setExportando(true);
    try {
      if (formato === 'png') {
        if (aba !== 'fluxo') setAba('fluxo');
        const capturar = await aguardarCaptura(capturaRef);
        if (!capturar) throw new Error('Abra a aba Fluxo e tente de novo.');
        baixarDataUrl(await capturar(), nomeArquivoProcesso(processo, 'Fluxo', 'png'));
      } else if (formato === 'pdf') {
        documentoProcedimento(processo, fluxo, cargos).save(
          nomeArquivoProcesso(processo, 'Procedimento', 'pdf')
        );
      } else {
        XLSX.writeFile(
          planilhaMatrizRaci(processo, fluxo, cargos),
          nomeArquivoProcesso(processo, 'RACI', 'xlsx')
        );
      }
    } catch (e) {
      toast({
        title: 'Erro ao exportar',
        description: e instanceof Error ? e.message : 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setExportando(false);
    }
  };

  const abrirNovo = () => {
    const folhas = gruposFolha(grupos);
    setNovo({
      ...NOVO_VAZIO,
      grupoId: processoDoBanco?.grupoId ?? folhas[0]?.id ?? '',
    });
    setTentouCriar(false);
    setNovoAberto(true);
  };

  const criarProcesso = async () => {
    setTentouCriar(true);
    if (!novo.nome.trim() || !novo.codigo.trim() || !novo.grupoId) return;
    try {
      const id = await criar(novo);
      setNovoAberto(false);
      setSelecionadoId(id);
      setAba('fluxo');
    } catch {
      // O hook já avisou
    }
  };

  const contar = (s: StatusProcesso) => processos.filter((p) => p.status === s).length;
  const ocupado = isSalvando || isMudandoStatus;

  const botoesStatus = () => {
    if (!processo || !podeEditar) return null;
    const bloqueado = ocupado || rascunho.alterado;
    const dica = rascunho.alterado ? 'Salve as alterações antes de mudar o status' : undefined;
    if (processo.status === 'rascunho') {
      return (
        <Button
          size="sm"
          className="bg-sonda-blue hover:bg-sonda-dark-blue"
          disabled={bloqueado}
          title={dica}
          onClick={() => executarAcao('enviar_revisao')}
        >
          <Send className="h-4 w-4 mr-2" />
          Enviar para revisão
        </Button>
      );
    }
    if (processo.status === 'em_revisao') {
      return (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={bloqueado}
            title={dica}
            onClick={() => executarAcao('devolver')}
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            Devolver
          </Button>
          <Button
            size="sm"
            className="bg-sonda-blue hover:bg-sonda-dark-blue"
            disabled={bloqueado}
            title={dica}
            onClick={() => executarAcao('publicar')}
          >
            <CheckCircle2 className="h-4 w-4 mr-2" />
            Aprovar e publicar
          </Button>
        </>
      );
    }
    return (
      <Button
        size="sm"
        className="bg-sonda-blue hover:bg-sonda-dark-blue"
        disabled={ocupado}
        onClick={() => executarAcao('nova_versao')}
      >
        <CopyPlus className="h-4 w-4 mr-2" />
        Nova versão
      </Button>
    );
  };

  const painelProcesso = () => {
    if (erroDetalhe) {
      return (
        <Card>
          <CardContent>
            <EmptyState
              icon={<AlertTriangle className="h-12 w-12 text-red-500" />}
              title="Erro ao carregar o processo"
              description={erroDetalhe.message}
              action={
                <Button variant="outline" onClick={recarregar}>
                  Tentar novamente
                </Button>
              }
            />
          </CardContent>
        </Card>
      );
    }

    if (!processo || carregandoDetalhe) {
      if (!selecionadoId) {
        return (
          <Card>
            <CardContent>
              <EmptyState
                icon={<Workflow className="h-12 w-12 text-gray-400" />}
                title="Selecione um processo"
                description="Escolha um processo na árvore ao lado para ver o fluxo e a documentação."
              />
            </CardContent>
          </Card>
        );
      }
      return (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-[560px] w-full" />
          </CardContent>
        </Card>
      );
    }

    return (
      <Card className="min-w-0">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-1 text-xs text-gray-500">
            {(caminhoDoGrupo(grupos, processo.grupoId) ?? []).map((nome, i) => (
              <span key={`${i}-${nome}`} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3" />}
                {nome}
              </span>
            ))}
          </div>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-semibold text-gray-900 dark:text-white">
                  {[processo.codigo, processo.nome].filter(Boolean).join(' ')}
                </h2>
                <Badge className={BADGE_STATUS[processo.status].classe}>
                  {BADGE_STATUS[processo.status].rotulo}
                </Badge>
                <Badge variant="outline">v{processo.versao}</Badge>
                {rascunho.alterado && (
                  <Badge className="bg-orange-100 text-orange-800">Alterações não salvas</Badge>
                )}
              </div>
              <p className="text-sm text-gray-500">
                Dono:{' '}
                <span className="font-medium text-gray-700">
                  {nomeCargo(cargos, processo.donoCargoId)}
                </span>{' '}
                · Atualizado em {formatarData(processo.atualizadoEm)}
                {processo.atualizadoPor && <> por {processo.atualizadoPor}</>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {podeEditar && rascunho.alterado && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={ocupado}
                    onClick={rascunho.descartar}
                  >
                    <Undo2 className="h-4 w-4 mr-2" />
                    Descartar
                  </Button>
                  <Button
                    size="sm"
                    className="bg-sonda-blue hover:bg-sonda-dark-blue"
                    disabled={ocupado}
                    onClick={salvarAlteracoes}
                  >
                    {isSalvando ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4 mr-2" />
                    )}
                    Salvar
                  </Button>
                </>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={exportando}>
                    {exportando ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4 mr-2" />
                    )}
                    Exportar
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={fluxo.nodes.length === 0}
                    onClick={() => exportar('png')}
                  >
                    <Image className="h-4 w-4 mr-2" />
                    Diagrama (PNG)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportar('pdf')}>
                    <FileText className="h-4 w-4 mr-2" />
                    Procedimento (PDF)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportar('xlsx')}>
                    <Sheet className="h-4 w-4 mr-2" />
                    Matriz RACI (Excel)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {botoesStatus()}
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <Tabs value={aba} onValueChange={setAba} className="w-full">
            <TabsList className="bg-gray-100 p-1 rounded-lg">
              <TabsTrigger value="fluxo" className={CLASSE_ABA}>
                Fluxo
              </TabsTrigger>
              <TabsTrigger value="mapa" className={CLASSE_ABA}>
                Mapa mental
              </TabsTrigger>
              <TabsTrigger value="raci" className={CLASSE_ABA}>
                Matriz RACI
              </TabsTrigger>
              <TabsTrigger value="procedimento" className={CLASSE_ABA}>
                Procedimento
              </TabsTrigger>
              <TabsTrigger value="versoes" className={CLASSE_ABA}>
                Versões
              </TabsTrigger>
            </TabsList>

            <TabsContent value="fluxo" className="mt-4">
              <EditorFluxo
                processo={processo}
                processos={processos}
                cargos={cargos}
                fluxo={fluxo}
                somenteLeitura={somenteLeitura}
                onFluxoChange={rascunho.alterarFluxo}
                onAlterarProcesso={rascunho.alterarDados}
                onAbrirProcesso={selecionar}
                onEnviarAnexo={(arquivo) => enviarAnexo(processo.id, arquivo)}
                onAbrirAnexo={(anexo) => anexo.caminho && abrirAnexo(anexo.caminho)}
                capturaRef={capturaRef}
              />
            </TabsContent>

            <TabsContent value="mapa" className="mt-4">
              {mapaExibido ? (
                <MapaMental
                  key={processo.id}
                  arvore={mapaExibido}
                  somenteLeitura={somenteLeitura}
                  onChange={rascunho.alterarMapa}
                  onRegerar={() => rascunho.alterarMapa(gerarMapaMental(processo, fluxo, cargos))}
                />
              ) : (
                <Skeleton className="h-[680px] w-full" />
              )}
            </TabsContent>

            <TabsContent value="raci" className="mt-4">
              <MatrizRaci
                fluxo={fluxo}
                cargos={cargos}
                donoCargoId={processo.donoCargoId}
                somenteLeitura={somenteLeitura}
                onAlterar={(noId, cargoId, papel) =>
                  rascunho.alterarFluxo((f) => ({
                    ...f,
                    nodes: f.nodes.map((n) => {
                      if (n.id !== noId || !n.data.doc) return n;
                      const raci = { ...n.data.doc.raci };
                      if (papel) raci[cargoId] = papel;
                      else delete raci[cargoId];
                      return { ...n, data: { ...n.data, doc: { ...n.data.doc, raci } } };
                    }),
                  }))
                }
              />
            </TabsContent>

            <TabsContent value="procedimento" className="mt-4">
              <Procedimento processo={processo} fluxo={fluxo} cargos={cargos} />
            </TabsContent>

            <TabsContent value="versoes" className="mt-4">
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50">
                      <TableHead className="font-semibold text-gray-700">Versão</TableHead>
                      <TableHead className="font-semibold text-gray-700 text-center">
                        Status
                      </TableHead>
                      <TableHead className="font-semibold text-gray-700">Autor</TableHead>
                      <TableHead className="font-semibold text-gray-700">Data</TableHead>
                      <TableHead className="font-semibold text-gray-700">Observação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...(detalhe?.versoes ?? [])].reverse().map((v) => (
                      <TableRow key={v.versao} className="hover:bg-gray-50">
                        <TableCell>
                          <span className="font-mono text-sm font-semibold">v{v.versao}</span>
                          {v.versao === processo.versao && (
                            <Badge className="ml-2 bg-blue-100 text-blue-800 text-xs">Atual</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge className={cn(BADGE_STATUS[v.status].classe, 'text-xs')}>
                            {BADGE_STATUS[v.status].rotulo}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">{v.autor}</TableCell>
                        <TableCell className="text-sm">{formatarData(v.data)}</TableCell>
                        <TableCell className="text-sm text-gray-600">{v.observacao}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    );
  };

  const conteudo = () => {
    if (isLoading) {
      return (
        <div className="grid grid-cols-1 xl:grid-cols-[300px_minmax(0,1fr)] gap-4">
          <Card>
            <CardContent className="space-y-3 pt-6">
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} className="h-4" style={{ width: `${60 + ((i * 13) % 40)}%` }} />
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-4 pt-6">
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-[560px] w-full" />
            </CardContent>
          </Card>
        </div>
      );
    }

    if (error) {
      return (
        <Card>
          <CardContent>
            <EmptyState
              icon={<AlertTriangle className="h-12 w-12 text-red-500" />}
              title="Erro ao carregar os processos"
              description="Não foi possível buscar os fluxos de processos. Tente novamente."
              action={
                <Button variant="outline" onClick={recarregar}>
                  Tentar novamente
                </Button>
              }
            />
          </CardContent>
        </Card>
      );
    }

    if (processos.length === 0) {
      return (
        <Card>
          <CardContent>
            <EmptyState
              icon={<Workflow className="h-12 w-12 text-gray-400" />}
              title="Nenhum processo mapeado"
              description="Cadastre o primeiro processo para começar a desenhar o fluxo e documentar as responsabilidades."
              action={
                podeEditar && gruposFolha(grupos).length > 0 ? (
                  <Button className="bg-sonda-blue hover:bg-sonda-dark-blue" onClick={abrirNovo}>
                    <Workflow className="h-4 w-4 mr-2" />
                    Novo Processo
                  </Button>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      );
    }

    return (
      <div className="grid grid-cols-1 xl:grid-cols-[300px_minmax(0,1fr)] gap-4">
        <Card className="h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-sonda-blue">Processos</CardTitle>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar processo"
                className={cn('pl-9', FOCO)}
              />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <ScrollArea className="h-[720px] pr-2">
              <ArvoreProcessos
                grupos={grupos}
                processos={processos}
                selecionadoId={selecionadoId}
                busca={busca}
                onSelecionar={selecionar}
              />
            </ScrollArea>
          </CardContent>
        </Card>

        {painelProcesso()}
      </div>
    );
  };

  return (
    <AdminLayout>
      <div className="min-h-screen bg-bg-secondary">
        <div className="px-6 py-6 space-y-8">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
                Fluxos de Processos
              </h1>
              <p className="text-muted-foreground mt-1">
                Desenhe, documente e versione os processos com as responsabilidades de cada cargo
              </p>
            </div>
            {podeEditar && (
              <Button
                size="sm"
                className="bg-sonda-blue hover:bg-sonda-dark-blue"
                onClick={abrirNovo}
                disabled={isLoading || !!error || gruposFolha(grupos).length === 0}
              >
                <Workflow className="h-4 w-4 mr-2" />
                Novo Processo
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
            <CardEstatistica
              titulo="Processos mapeados"
              valor={processos.length}
              icone={Workflow}
              cor="text-gray-600 dark:text-gray-400"
            />
            <CardEstatistica
              titulo="Publicados"
              valor={contar('publicado')}
              icone={CheckCircle2}
              cor="text-green-600"
            />
            <CardEstatistica
              titulo="Em revisão"
              valor={contar('em_revisao')}
              icone={Send}
              cor="text-orange-600"
            />
            <CardEstatistica
              titulo="Rascunhos"
              valor={contar('rascunho')}
              icone={FileText}
              cor="text-sonda-blue"
            />
          </div>

          {conteudo()}
        </div>
      </div>

      <AlertDialog open={!!trocarPara} onOpenChange={(aberto) => !aberto && setTrocarPara(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar alterações?</AlertDialogTitle>
            <AlertDialogDescription>
              Há alterações não salvas neste processo. Se abrir outro processo agora, elas serão
              perdidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => {
                rascunho.descartar();
                setSelecionadoId(trocarPara);
                setTrocarPara(null);
              }}
            >
              Descartar e abrir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={novoAberto} onOpenChange={setNovoAberto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Novo processo</DialogTitle>
            <DialogDescription>O processo é criado como rascunho na versão 0.1.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Código *</Label>
                <Input
                  value={novo.codigo}
                  onChange={(e) => setNovo((n) => ({ ...n, codigo: e.target.value }))}
                  placeholder="2.10"
                  className={
                    tentouCriar && !novo.codigo.trim()
                      ? 'border-red-500 focus:ring-red-500 focus:border-red-500'
                      : FOCO
                  }
                />
              </div>
              <div className="col-span-2 space-y-2">
                <Label>Nome *</Label>
                <Input
                  value={novo.nome}
                  onChange={(e) => setNovo((n) => ({ ...n, nome: e.target.value }))}
                  placeholder="Nome do processo"
                  className={
                    tentouCriar && !novo.nome.trim()
                      ? 'border-red-500 focus:ring-red-500 focus:border-red-500'
                      : FOCO
                  }
                />
              </div>
            </div>
            {tentouCriar && (!novo.nome.trim() || !novo.codigo.trim()) && (
              <p className="text-sm text-red-500">Informe o código e o nome do processo.</p>
            )}
            <div className="space-y-2">
              <Label>Grupo</Label>
              <Select
                value={novo.grupoId}
                onValueChange={(grupoId) => setNovo((n) => ({ ...n, grupoId }))}
              >
                <SelectTrigger className={FOCO}>
                  <SelectValue placeholder="Selecione o grupo" />
                </SelectTrigger>
                <SelectContent>
                  {gruposFolha(grupos).map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Dono do processo</Label>
              <Select
                value={novo.donoCargoId}
                onValueChange={(donoCargoId) => setNovo((n) => ({ ...n, donoCargoId }))}
              >
                <SelectTrigger className={FOCO}>
                  <SelectValue placeholder="Selecione o cargo (opcional)" />
                </SelectTrigger>
                <SelectContent>
                  {cargos.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNovoAberto(false)}>
              Cancelar
            </Button>
            <Button
              className="bg-sonda-blue hover:bg-sonda-dark-blue"
              disabled={isCriando}
              onClick={criarProcesso}
            >
              {isCriando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Criar processo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
