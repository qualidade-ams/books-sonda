/**
 * Serviço V2 para geração de PDFs de Books usando Puppeteer
 *
 * MELHORIAS:
 * - Usa rota dedicada /pdf/book/:id (sem modal)
 * - Layout otimizado para impressão
 * - Viewport fixo grande
 * - Media type screen
 * - Aguarda carregamento completo
 */

import { supabase } from '@/integrations/supabase/client';
import { puppeteerPDFService } from './puppeteerPDFService';
import { garantirSnapshotRequerimentosBook } from './requerimentosBookService';

class BooksPDFServiceV2 {
  /**
   * Gera PDF do book usando rota dedicada de impressão
   */
  async gerarPDF(bookId: string): Promise<Blob> {
    try {
      // A rota de impressão roda sem login: books antigos precisam do snapshot
      // gravado aqui (usuário autenticado) para as abas de requerimentos saírem no PDF
      try {
        await garantirSnapshotRequerimentosBook(bookId);
      } catch (snapshotError) {
        console.error(
          '⚠️ Não foi possível gravar o snapshot de requerimentos:',
          snapshotError instanceof Error ? snapshotError.message : (snapshotError as any)?.message
        );
      }

      // Detectar idioma atual do usuário para passar ao Puppeteer
      const currentLang = localStorage.getItem('books-snd-language') || 'pt-BR';

      // URL da rota dedicada de impressão com idioma como query parameter
      const printUrl = `${window.location.origin}/pdf/book/${bookId}?lang=${encodeURIComponent(currentLang)}`;

      console.log('📄 Gerando PDF da rota:', printUrl);
      console.log('🌐 Idioma enviado para PDF:', currentLang);

      // Token de quem pede: a função do PDF confere e lê com o usuário técnico (Fase 7, P3)
      const { data: sessao } = await supabase.auth.getSession();

      // Gerar PDF via Puppeteer usando a URL dedicada
      const blob = await puppeteerPDFService.gerarPDFDeURL({
        url: printUrl,
        accessToken: sessao?.session?.access_token,
        filename: `book_${bookId}.pdf`,
        options: {
          format: 'A4',
          orientation: 'landscape',
          printBackground: true,
          margin: {
            top: '0mm',
            bottom: '0mm',
            left: '0mm',
            right: '0mm',
          },
        },
      });

      console.log('✅ PDF gerado com sucesso!');
      return blob;
    } catch (error) {
      console.error('❌ Erro ao gerar PDF:', error);
      throw new Error('Não foi possível gerar o PDF do book');
    }
  }

  /**
   * Baixa PDF localmente
   */
  async baixarPDF(bookId: string, nomeArquivo?: string): Promise<void> {
    try {
      const blob = await this.gerarPDF(bookId);
      const filename = nomeArquivo || `book_${bookId}.pdf`;

      puppeteerPDFService.baixarPDF(blob, filename);
    } catch (error) {
      console.error('❌ Erro ao baixar PDF:', error);
      throw error;
    }
  }

  /**
   * Abre PDF em nova aba
   */
  async abrirPDF(bookId: string): Promise<void> {
    try {
      const blob = await this.gerarPDF(bookId);
      puppeteerPDFService.abrirPDFNovaAba(blob);
    } catch (error) {
      console.error('❌ Erro ao abrir PDF:', error);
      throw error;
    }
  }

  /**
   * Abre rota de impressão em nova aba (para debug)
   */
  abrirRotaImpressao(bookId: string): void {
    const currentLang = localStorage.getItem('books-snd-language') || 'pt-BR';
    const printUrl = `${window.location.origin}/pdf/book/${bookId}?lang=${encodeURIComponent(currentLang)}`;
    window.open(printUrl, '_blank');
  }
}

export const booksPDFServiceV2 = new BooksPDFServiceV2();
export default booksPDFServiceV2;
