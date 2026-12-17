import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Download, FileSpreadsheet, FileText, ChevronDown } from 'lucide-react';
import { EmpresaClienteCompleta } from '@/types/clientBooks';
import { exportEmpresasToExcel, exportEmpresasToPDF } from '@/utils/empresasExportUtils';
import { toast } from 'sonner';

interface EmpresaImportExportButtonsProps {
  empresas: EmpresaClienteCompleta[];
}

/**
 * Exportação da tela atual de empresas (só consulta). A importação antiga saiu na Fase 7 (C1,
 * P9): importar é feito na tela nova de Empresas.
 */
export function EmpresaImportExportButtons({ empresas }: EmpresaImportExportButtonsProps) {
  const handleExportExcel = async () => {
    try {
      if (empresas.length === 0) {
        toast.warning('Nenhuma empresa encontrada para exportar');
        return;
      }
      await exportEmpresasToExcel(empresas);
      toast.success('Dados de empresas exportados para Excel com sucesso!');
    } catch (error) {
      toast.error('Erro ao exportar dados de empresas para Excel');
      console.error('Erro na exportação Excel:', (error as Error)?.message);
    }
  };

  const handleExportPDF = async () => {
    try {
      if (empresas.length === 0) {
        toast.warning('Nenhuma empresa encontrada para exportar');
        return;
      }
      await exportEmpresasToPDF(empresas);
      toast.success('Relatório PDF gerado com sucesso!');
    } catch (error) {
      toast.error('Erro ao gerar relatório PDF');
      console.error('Erro na exportação PDF:', (error as Error)?.message);
    }
  };

  return (
    <div className="flex gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm">
            <Download className="h-4 w-4 mr-2" />
            Exportar
            <ChevronDown className="h-4 w-4 ml-2" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={handleExportExcel}>
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Exportar para Excel
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleExportPDF}>
            <FileText className="mr-2 h-4 w-4" />
            Exportar para PDF
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
