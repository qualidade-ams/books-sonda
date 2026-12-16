import React, { useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

import {
  Edit,
  Trash2,
  ExternalLink,
  Mail,
  Settings,
  ClipboardPenLine,
  Eye,
  DollarSign,
} from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import ProtectedAction from '@/components/auth/ProtectedAction';
import { useBookTemplates } from '@/hooks/useBookTemplates';

import type { EmpresaClienteCompleta } from '@/types/clientBooks';

interface EmpresasTableProps {
  empresas: EmpresaClienteCompleta[];
  loading: boolean;
  onView?: (empresa: EmpresaClienteCompleta) => void;
  /** Ausentes: tela só de consulta (Fase 6), sem Editar e Excluir */
  onEdit?: (empresa: EmpresaClienteCompleta) => void;
  onDelete?: (empresa: EmpresaClienteCompleta) => void;
  // Props para filtros da aba Parâmetros Book
  onTabChange?: (tab: 'principais' | 'parametros') => void;
  activeTab?: 'principais' | 'parametros';
}

const EmpresasTable: React.FC<EmpresasTableProps> = ({
  empresas,
  loading,
  onView,
  onEdit,
  onDelete,
  onTabChange,
  activeTab: externalActiveTab,
}) => {
  const { getTemplateById, isDefaultTemplate } = useBookTemplates();
  const [internalActiveTab, setInternalActiveTab] = useState<'principais' | 'parametros'>(
    'principais'
  );

  // Usar activeTab externo se fornecido, senão usar interno
  const activeTab = externalActiveTab !== undefined ? externalActiveTab : internalActiveTab;

  // Handler para mudança de aba
  const handleTabChange = (value: string) => {
    const newTab = value as 'principais' | 'parametros';
    setInternalActiveTab(newTab);
    if (onTabChange) {
      onTabChange(newTab);
    }
  };

  // Filtrar empresas com AMS para a aba de parâmetros
  const empresasComAms = empresas.filter((empresa) => empresa.tem_ams === true);

  // Função para formatar baseline (horas ou tickets)
  const formatBaseline = (empresa: EmpresaClienteCompleta): string => {
    const tipoCobranca = empresa.tipo_cobranca;

    // Se for ticket, usar baseline_tickets_mensal
    if (tipoCobranca === 'ticket') {
      const tickets = empresa.baseline_tickets_mensal;
      if (tickets == null) return '-';
      return tickets.toString();
    }

    // Se for banco de horas, usar baseline_horas_mensal
    const baseline = empresa.baseline_horas_mensal;
    if (!baseline) return '-';

    // Formatar como HH:MM (sem segundos)
    const baselineStr = baseline.toString();
    if (baselineStr.includes(':')) {
      const parts = baselineStr.split(':');
      if (parts.length >= 2) {
        return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`; // Retorna apenas HH:MM
      }
      return baselineStr;
    }

    // Converter minutos para HH:MM
    const minutos = parseInt(baselineStr);
    if (isNaN(minutos)) return '-';

    const horas = Math.floor(minutos / 60);
    const mins = minutos % 60;
    return `${horas.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
  };

  // Função para formatar data de vigência como MM/YYYY
  const formatVigenciaMesAno = (dateString: string | null | undefined): string => {
    if (!dateString) return '-';
    try {
      return format(new Date(dateString), 'MM/yyyy', { locale: ptBR });
    } catch {
      return '-';
    }
  };

  const getStatusBadge = (status: string) => {
    const variants = {
      ativo: 'default',
      inativo: 'destructive',
      suspenso: 'outline', // Usar outline como base para customizar
    } as const;

    const labels = {
      ativo: 'Ativo',
      inativo: 'Inativo',
      suspenso: 'Suspenso',
    };

    // Classe customizada para suspenso (bege)
    const customClass =
      status === 'suspenso'
        ? 'bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800'
        : '';

    return (
      <div className="flex justify-center">
        <Badge
          variant={variants[status as keyof typeof variants] || 'default'}
          className={`text-xs px-2 py-1 ${customClass}`}
        >
          {labels[status as keyof typeof labels] || status}
        </Badge>
      </div>
    );
  };

  const getTipoContratoBadge = (tipoContrato: string | null) => {
    // Se não tem tipo_contrato definido, exibir como "Outros" (outline)
    const tipo = tipoContrato || 'outros';

    const variants = {
      horas: 'default',
      tickets: 'secondary',
      ambos: 'outline',
      outros: 'outline',
    } as const;

    const labels = {
      horas: 'Horas',
      tickets: 'Ticket',
      ambos: 'Ambos',
      outros: 'Outros',
    };

    const customClasses = {
      horas: 'bg-sonda-blue text-white border-sonda-blue hover:bg-sonda-dark-blue',
      tickets: 'bg-sonda-blue text-white border-sonda-blue hover:bg-sonda-dark-blue',
      ambos: 'bg-sonda-blue text-white border-sonda-blue hover:bg-sonda-dark-blue',
      outros: 'bg-white text-sonda-blue border-sonda-blue hover:bg-blue-50',
    };

    return (
      <div className="flex justify-center">
        <Badge
          variant={variants[tipo as keyof typeof variants] || 'default'}
          className={`text-xs px-2 py-1 ${customClasses[tipo as keyof typeof customClasses] || ''}`}
        >
          {labels[tipo as keyof typeof labels] || tipo.charAt(0).toUpperCase() + tipo.slice(1)}
        </Badge>
      </div>
    );
  };

  const getTipoCobrancaBadge = (tipoCobranca: string | null) => {
    if (!tipoCobranca) return '-';

    const variants = {
      banco_horas: 'default',
      ticket: 'secondary',
    } as const;

    const labels = {
      banco_horas: 'Banco de Horas',
      ticket: 'Ticket',
    };

    return (
      <div className="flex justify-center">
        <Badge
          variant={variants[tipoCobranca as keyof typeof variants] || 'default'}
          className="text-xs px-2 py-1"
        >
          {labels[tipoCobranca as keyof typeof labels] || tipoCobranca}
        </Badge>
      </div>
    );
  };

  const getAmsBadge = (temAms: boolean) => {
    return (
      <div className="flex justify-center">
        <Badge
          variant={temAms ? 'default' : 'secondary'}
          className={`text-xs px-2 py-1 ${
            temAms
              ? 'bg-primary/10 text-primary border-primary/20 hover:bg-primary/20 dark:bg-primary/20 dark:text-primary-foreground dark:border-primary/30'
              : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700'
          }`}
        >
          {temAms ? 'Sim' : 'Não'}
        </Badge>
      </div>
    );
  };

  const getProdutosBadges = (produtos: any[]) => {
    if (!produtos || produtos.length === 0) return '-';

    const produtoLabels = {
      COMEX: 'Comex',
      FISCAL: 'Fiscal',
      GALLERY: 'Gallery',
    };

    return (
      <div className="flex flex-wrap gap-1">
        {produtos.map((produto, index) => (
          <Badge key={index} variant="outline" className="text-xs text-blue-600 border-blue-600">
            {produtoLabels[produto.produto as keyof typeof produtoLabels] || produto.produto}
          </Badge>
        ))}
      </div>
    );
  };

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(dateString), 'dd/MM/yyyy', { locale: ptBR });
    } catch {
      return '-';
    }
  };

  const getTemplateBadge = (templateId: string, temAms: boolean) => {
    // Se não tem AMS, mostrar badge branco com borda e texto azul
    if (!temAms) {
      return (
        <Badge
          variant="outline"
          className="text-xs bg-white dark:bg-gray-950 border-blue-500 text-blue-600 dark:text-blue-400"
        >
          Não
        </Badge>
      );
    }

    // Se tem AMS, verificar se o template existe
    const template = getTemplateById(templateId);

    if (!template) {
      return (
        <Badge variant="destructive" className="text-xs">
          Template não encontrado
        </Badge>
      );
    }

    // Mapear templates para siglas mais concisas
    const getTemplateDisplayName = (label: string) => {
      if (label.toLowerCase().includes('português') || label.toLowerCase().includes('portugues'))
        return 'PT-BR';
      if (label.toLowerCase().includes('inglês') || label.toLowerCase().includes('ingles'))
        return 'EN';
      if (label.toLowerCase().includes('samarco')) return 'SAMARCO';
      if (label.toLowerCase().includes('novo nordisk')) return 'NOVO NORDISK';
      return label; // Para outros templates, manter o nome original
    };

    return (
      <div className="flex items-center gap-1">
        <Mail className="h-3 w-3" />
        <Badge
          variant={isDefaultTemplate(templateId) ? 'secondary' : 'default'}
          className="text-xs"
        >
          {getTemplateDisplayName(template.label)}
        </Badge>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-gray-500">Carregando empresas...</div>
      </div>
    );
  }

  if (empresas.length === 0) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-gray-500">Nenhuma empresa encontrada</div>
      </div>
    );
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
      <TabsList className="bg-gray-100 p-1 rounded-lg">
        <TabsTrigger
          value="principais"
          className="data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm text-gray-500 font-medium"
        >
          Informações Principais ({empresas.length})
        </TabsTrigger>
        <TabsTrigger
          value="parametros"
          className="data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm text-gray-500 font-medium"
        >
          Parâmetros Book ({empresasComAms.length})
        </TabsTrigger>
      </TabsList>

      {/* Aba: Informações Principais */}
      <TabsContent value="principais" className="mt-4">
        <div className="rounded-md overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[30%] min-w-[200px]">Nome</TableHead>
                <TableHead className="w-[8%] min-w-[70px] text-center">Status</TableHead>
                <TableHead className="w-[8%] min-w-[70px] text-center hidden xl:table-cell">
                  Tem AMS
                </TableHead>
                <TableHead className="w-[15%] min-w-[120px] text-center hidden xl:table-cell">
                  Produtos
                </TableHead>
                <TableHead className="w-[15%] min-w-[140px] text-center hidden 2xl:table-cell">
                  E-mail Gestor
                </TableHead>
                <TableHead className="w-[15%] min-w-[140px] text-center hidden 2xl:table-cell">
                  E-mail Comercial
                </TableHead>
                <TableHead className="w-[10%] min-w-[90px] text-center">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {empresas.map((empresa) => (
                <TableRow key={empresa.id}>
                  <TableCell className="font-medium">
                    <div className="flex flex-col">
                      <div className="flex items-center gap-2">
                        <span className="truncate" title={empresa.nome_abreviado}>
                          {empresa.nome_abreviado}
                        </span>
                        {empresa.em_projeto && (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="flex items-center cursor-help">
                                  <Settings className="h-4 w-4 text-sonda-blue" />
                                </div>
                              </TooltipTrigger>
                              <TooltipContent
                                side="top"
                                className="bg-white border border-gray-200 shadow-lg rounded-md"
                              >
                                <div className="text-sm text-gray-700">Empresa em projeto</div>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                        {empresa.observacao && empresa.observacao.trim() && (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="flex items-center cursor-help">
                                  <ClipboardPenLine className="h-4 w-4 text-sonda-blue hover:text-sonda-dark-blue transition-colors" />
                                </div>
                              </TooltipTrigger>
                              <TooltipContent
                                side="right"
                                className="max-w-xs p-3 bg-white border border-gray-200 shadow-lg rounded-md"
                              >
                                <div className="text-sm text-gray-700 whitespace-pre-wrap">
                                  {empresa.observacao}
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </div>
                      {empresa.nome_completo &&
                        empresa.nome_completo !== empresa.nome_abreviado && (
                          <span
                            className="text-[9px] sm:text-[10px] text-gray-500 truncate"
                            title={empresa.nome_completo}
                          >
                            {empresa.nome_completo}
                          </span>
                        )}
                      {empresa.link_sharepoint && (
                        <a
                          href={empresa.link_sharepoint}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:text-blue-800 text-xs flex items-center gap-1 mt-1"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span className="hidden lg:inline">SharePoint</span>
                          <span className="lg:hidden">SP</span>
                        </a>
                      )}
                      <div className="xl:hidden mt-1">
                        {getProdutosBadges(empresa.produtos || [])}
                      </div>
                      {empresa.email_gestor && (
                        <div className="2xl:hidden mt-1">
                          <a
                            href={`mailto:${empresa.email_gestor}`}
                            className="text-blue-600 hover:text-blue-800 text-xs truncate block"
                            title={empresa.email_gestor}
                          >
                            {empresa.email_gestor}
                          </a>
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex">{getStatusBadge(empresa.status)}</div>
                  </TableCell>
                  <TableCell className="hidden xl:table-cell">
                    {getAmsBadge(empresa.tem_ams || false)}
                  </TableCell>
                  <TableCell className="hidden xl:table-cell">
                    {getProdutosBadges(empresa.produtos || [])}
                  </TableCell>
                  <TableCell className="hidden 2xl:table-cell">
                    {empresa.email_gestor ? (
                      <a
                        href={`mailto:${empresa.email_gestor}`}
                        className="text-blue-600 hover:text-blue-800 text-sm truncate block"
                        title={empresa.email_gestor}
                      >
                        {empresa.email_gestor}
                      </a>
                    ) : (
                      '-'
                    )}
                  </TableCell>
                  <TableCell className="hidden 2xl:table-cell">
                    {(empresa as any).email_comercial ? (
                      <a
                        href={`mailto:${(empresa as any).email_comercial}`}
                        className="text-blue-600 hover:text-blue-800 text-sm truncate block"
                        title={(empresa as any).email_comercial}
                      >
                        {(empresa as any).email_comercial}
                      </a>
                    ) : (
                      '-'
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {onView && (
                        <ProtectedAction screenKey="empresas_clientes" requiredLevel="view">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onView(empresa)}
                            className="h-8 w-8 p-0"
                            title="Visualizar"
                          >
                            <Eye className="h-4 w-4 text-blue-600" />
                          </Button>
                        </ProtectedAction>
                      )}
                      {onEdit && (
                        <ProtectedAction screenKey="empresas_clientes" requiredLevel="edit">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onEdit(empresa)}
                            className="h-8 w-8 p-0"
                            title="Editar"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                        </ProtectedAction>
                      )}
                      {onDelete && (
                        <ProtectedAction screenKey="empresas_clientes" requiredLevel="edit">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onDelete(empresa)}
                            className="h-8 w-8 p-0 text-red-600 hover:text-red-800"
                            title="Excluir"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </ProtectedAction>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TabsContent>

      {/* Aba: Parâmetros Book */}
      <TabsContent value="parametros" className="mt-4">
        {empresasComAms.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <div className="text-gray-500">Nenhuma empresa com AMS encontrada</div>
          </div>
        ) : (
          <div className="rounded-md overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[25%] min-w-[180px]">Nome</TableHead>
                  <TableHead className="w-[12%] min-w-[120px] text-center">
                    Tipo de Contrato
                  </TableHead>
                  <TableHead className="w-[10%] min-w-[100px] text-center">
                    Período Apuração
                  </TableHead>
                  <TableHead className="w-[10%] min-w-[100px] text-center">
                    Início Vigência
                  </TableHead>
                  <TableHead className="w-[12%] min-w-[110px] text-center">
                    % Repasse Mensal
                  </TableHead>
                  <TableHead className="w-[13%] min-w-[130px] text-center">
                    Baseline Mensal
                  </TableHead>
                  <TableHead className="w-[10%] min-w-[90px] text-center">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {empresasComAms.map((empresa) => (
                  <TableRow key={empresa.id}>
                    <TableCell className="font-medium">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="truncate" title={empresa.nome_abreviado}>
                            {empresa.nome_abreviado}
                          </span>
                          {empresa.em_projeto && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div className="flex items-center cursor-help">
                                    <Settings className="h-4 w-4 text-sonda-blue" />
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent
                                  side="top"
                                  className="bg-white border border-gray-200 shadow-lg rounded-md"
                                >
                                  <div className="text-sm text-gray-700">Empresa em projeto</div>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                          {empresa.possui_repasse_especial && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div className="flex items-center cursor-help">
                                    <DollarSign className="h-4 w-4 text-orange-600" />
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent
                                  side="top"
                                  className="bg-white border border-gray-200 shadow-lg rounded-md"
                                >
                                  <div className="text-sm text-gray-700">
                                    Possui Repasse Especial
                                  </div>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                        {empresa.nome_completo &&
                          empresa.nome_completo !== empresa.nome_abreviado && (
                            <span
                              className="text-[9px] sm:text-[10px] text-gray-500 truncate"
                              title={empresa.nome_completo}
                            >
                              {empresa.nome_completo}
                            </span>
                          )}
                        {empresa.link_sharepoint && (
                          <a
                            href={empresa.link_sharepoint}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:text-blue-800 text-xs flex items-center gap-1 mt-1"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span className="hidden lg:inline">SharePoint</span>
                            <span className="lg:hidden">SP</span>
                          </a>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{getTipoContratoBadge(empresa.tipo_contrato)}</TableCell>
                    <TableCell className="text-center">
                      <span className="text-sm">
                        {empresa.periodo_apuracao
                          ? `${empresa.periodo_apuracao} ${empresa.periodo_apuracao === 1 ? 'mês' : 'meses'}`
                          : '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="text-sm">
                        {formatVigenciaMesAno(empresa.inicio_vigencia)}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="text-sm font-medium">
                        {empresa.percentual_repasse_mensal != null
                          ? `${empresa.percentual_repasse_mensal}%`
                          : '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="text-sm font-mono">{formatBaseline(empresa)}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {onView && (
                          <ProtectedAction screenKey="empresas_clientes" requiredLevel="view">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onView(empresa)}
                              className="h-8 w-8 p-0"
                              title="Visualizar"
                            >
                              <Eye className="h-4 w-4 text-blue-600" />
                            </Button>
                          </ProtectedAction>
                        )}
                        {onEdit && (
                          <ProtectedAction screenKey="empresas_clientes" requiredLevel="edit">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onEdit(empresa)}
                              className="h-8 w-8 p-0"
                              title="Editar"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                          </ProtectedAction>
                        )}
                        {onDelete && (
                          <ProtectedAction screenKey="empresas_clientes" requiredLevel="edit">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onDelete(empresa)}
                              className="h-8 w-8 p-0 text-red-600 hover:text-red-800"
                              title="Excluir"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </ProtectedAction>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
};

export default EmpresasTable;
