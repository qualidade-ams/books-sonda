// Link público de uma pasta principal: copiar, abrir, código para incorporar (iframe),
// desativar/reativar e trocar por um novo (quem edita a tela).
import { useEffect, useId, useState } from 'react';
import { Code2, Copy, ExternalLink, Link2Off, Loader2, Power, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ds/Button';
import { Callout } from '@/components/ds/Callout';
import { Rotulo } from '@/components/ds/Formulario';
import { campo } from '@/components/ds/estilos';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import type { AcaoLinkPublico, LinkPublicoPasta } from '@/types/fluxosProcessos';
import { urlLinkPublico } from './utils';

const codigoIframe = (url: string, titulo: string) =>
  `<iframe src="${url}" title="${titulo.replace(/"/g, '&quot;')}" width="100%" height="800" style="border:0"></iframe>`;

interface LinkPublicoDialogProps {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  nomePasta: string;
  link: LinkPublicoPasta | undefined;
  podeEditar: boolean;
  alterando: boolean;
  onAlterar: (acao: AcaoLinkPublico) => Promise<unknown>;
}

export function LinkPublicoDialog({
  aberto,
  onOpenChange,
  nomePasta,
  link,
  podeEditar,
  alterando,
  onAlterar,
}: LinkPublicoDialogProps) {
  const { toast } = useToast();
  const idCampo = useId();
  const [confirmarNovo, setConfirmarNovo] = useState(false);

  useEffect(() => {
    if (!aberto) setConfirmarNovo(false);
  }, [aberto]);

  const url = link ? urlLinkPublico(link.token) : '';

  const copiar = async (texto: string, aviso: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast({ title: aviso });
    } catch {
      toast({ title: 'Não foi possível copiar', variant: 'destructive' });
    }
  };

  const alterar = async (acao: AcaoLinkPublico) => {
    try {
      await onAlterar(acao);
      setConfirmarNovo(false);
    } catch {
      // o hook já avisa
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent
        data-ds="v2"
        className="border-ds-border bg-ds-bg-raised font-ds-sans text-ds-fg shadow-[var(--ds-shadow-lg)] sm:max-w-xl sm:rounded-xl"
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-medium text-ds-fg">
            Link público · {nomePasta}
          </DialogTitle>
          <DialogDescription className="text-sm text-ds-fg-secondary">
            Quem abre vê, sem login, os processos publicados desta pasta na última versão. Rascunhos
            e revisões não aparecem.
          </DialogDescription>
        </DialogHeader>

        {!link ? (
          <p className="text-sm text-ds-fg-muted">Esta pasta ainda não tem link público.</p>
        ) : (
          <div className="space-y-4">
            {!link.ativo && (
              <Callout tom="warning" titulo="Link desativado">
                Quem tentar abrir vê o aviso de link indisponível.
              </Callout>
            )}
            <div>
              <Rotulo htmlFor={idCampo}>Link público</Rotulo>
              <input
                id={idCampo}
                readOnly
                value={url}
                onFocus={(e) => e.currentTarget.select()}
                className={cn(campo, 'font-mono text-xs', !link.ativo && 'opacity-60')}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variante="primario"
                disabled={!link.ativo}
                onClick={() => copiar(url, 'Link copiado')}
              >
                <Copy /> Copiar link
              </Button>
              <Button
                disabled={!link.ativo}
                onClick={() => copiar(codigoIframe(url, nomePasta), 'Código copiado')}
              >
                <Code2 /> Copiar código para incorporar
              </Button>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium text-ds-fg-accent hover:bg-ds-bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus [&_svg]:size-4"
              >
                <ExternalLink aria-hidden /> Abrir
              </a>
            </div>

            {podeEditar && (
              <div className="space-y-3 border-t border-ds-border pt-4">
                {confirmarNovo ? (
                  <Callout tom="warning" titulo="Gerar novo link?">
                    <p>
                      O link atual para de abrir, inclusive onde já foi incorporado. Será preciso
                      enviar o novo link.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Button
                        variante="perigo"
                        tamanho="sm"
                        disabled={alterando}
                        onClick={() => alterar('regenerar')}
                      >
                        {alterando ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                        Confirmar novo link
                      </Button>
                      <Button tamanho="sm" onClick={() => setConfirmarNovo(false)}>
                        Cancelar
                      </Button>
                    </div>
                  </Callout>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {link.ativo ? (
                      <Button
                        variante="fantasma"
                        disabled={alterando}
                        onClick={() => alterar('desativar')}
                      >
                        <Link2Off /> Desativar link
                      </Button>
                    ) : (
                      <Button
                        variante="fantasma"
                        disabled={alterando}
                        onClick={() => alterar('ativar')}
                      >
                        <Power /> Reativar link
                      </Button>
                    )}
                    <Button
                      variante="fantasma"
                      disabled={alterando}
                      onClick={() => setConfirmarNovo(true)}
                    >
                      <RefreshCw /> Gerar novo link
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
