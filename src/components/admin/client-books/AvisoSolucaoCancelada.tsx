/**
 * Aviso ao desmarcar um produto na tela atual de empresas quando um banco ativo cobre a
 * solução que sai (decisão de 14/12/2026: avisa e deixa seguir). Os bancos continuam como
 * estão; a vigência deles é encerrada na tela Empresas, se for o caso.
 */
import { AlertTriangle } from 'lucide-react';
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
import type { BancoCobrindoSolucao } from '@/types/empresas';

interface Props {
  /** Nulo = fechado */
  bancos: BancoCobrindoSolucao[] | null;
  onResponder: (seguir: boolean) => void;
}

export function AvisoSolucaoCancelada({ bancos, onResponder }: Props) {
  const solucoes = [...new Set((bancos ?? []).map((b) => b.solucao))];
  const plural = solucoes.length > 1;

  return (
    <AlertDialog open={!!bancos} onOpenChange={(aberto) => !aberto && onResponder(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            {plural ? 'Soluções com banco de horas ativo' : 'Solução com banco de horas ativo'}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-gray-700">
              <p>
                {plural ? 'As soluções' : 'A solução'} <strong>{solucoes.join(', ')}</strong>{' '}
                {plural ? 'deixarão' : 'deixará'} de ser contratada{plural ? 's' : ''} e{' '}
                {plural ? 'serão encerradas' : 'será encerrada'} hoje. Estes bancos ativos cobrem
                produtos dela{plural ? 's' : ''}:
              </p>
              <ul className="list-disc space-y-1 pl-5" aria-label="Bancos que cobrem a solução">
                {bancos?.map((b) => (
                  <li key={`${b.banco}|${b.solucao}`}>
                    {b.banco} <span className="text-gray-500">({b.solucao})</span>
                  </li>
                ))}
              </ul>
              <p>
                Os bancos continuam como estão. Se for o caso, encerre a vigência deles na tela
                Empresas.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => onResponder(false)}>Voltar</AlertDialogCancel>
          <AlertDialogAction onClick={() => onResponder(true)}>
            Salvar mesmo assim
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
