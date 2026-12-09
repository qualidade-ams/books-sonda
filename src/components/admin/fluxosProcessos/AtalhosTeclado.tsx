// Lista de atalhos do diagrama (botão "?" no canto e tecla ?). Em só leitura, só navegação.
import { Fragment } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Atalho = { teclas: string[][]; acao: string };

const COMUNS: Atalho[] = [
  { teclas: [['Duplo clique no fundo']], acao: 'Aproximar' },
  { teclas: [['Esc']], acao: 'Sair da tela cheia' },
  { teclas: [['?']], acao: 'Mostrar esta lista' },
];

// Só leitura: arrastar o fundo já move o diagrama e um clique abre as propriedades
const NAVEGACAO_LEITURA: Atalho[] = [
  { teclas: [['Roda do mouse']], acao: 'Aproximar ou afastar' },
  { teclas: [['Arrastar o fundo']], acao: 'Mover o diagrama' },
  { teclas: [['Clique no elemento']], acao: 'Abrir as propriedades' },
  ...COMUNS,
];

const NAVEGACAO_EDICAO: Atalho[] = [
  { teclas: [['Roda do mouse']], acao: 'Aproximar ou afastar' },
  { teclas: [['Espaço', 'arrastar']], acao: 'Mover o diagrama' },
  { teclas: [['Botão direito', 'arrastar']], acao: 'Mover o diagrama' },
  { teclas: [['Duplo clique no elemento']], acao: 'Abrir as propriedades' },
  ...COMUNS,
];

const EDICAO: Atalho[] = [
  { teclas: [['V']], acao: 'Ferramenta de seleção' },
  { teclas: [['H']], acao: 'Ferramenta mão (arrastar move o diagrama)' },
  { teclas: [['Arrastar no fundo']], acao: 'Selecionar vários (com a ferramenta de seleção)' },
  { teclas: [['Ctrl', 'clique']], acao: 'Somar à seleção' },
  { teclas: [['Ctrl', 'Z']], acao: 'Desfazer' },
  {
    teclas: [
      ['Ctrl', 'Y'],
      ['Ctrl', 'Shift', 'Z'],
    ],
    acao: 'Refazer',
  },
  { teclas: [['Delete'], ['Backspace']], acao: 'Excluir o selecionado' },
];

function Tecla({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-ds-border bg-ds-bg-subtle px-1.5 py-0.5 font-ds-sans text-xs font-medium text-ds-fg">
      {children}
    </kbd>
  );
}

function Grupo({ titulo, atalhos }: { titulo: string; atalhos: Atalho[] }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-ds-fg-muted">{titulo}</h3>
      <dl className="divide-y divide-ds-border rounded-lg border border-ds-border">
        {atalhos.map(({ teclas, acao }) => (
          <div
            key={acao + teclas.flat().join()}
            className="flex items-center justify-between gap-4 px-3 py-2"
          >
            <dt className="text-sm text-ds-fg-secondary">{acao}</dt>
            <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1 text-xs text-ds-fg-muted">
              {teclas.map((combinacao, i) => (
                <Fragment key={combinacao.join('+')}>
                  {i > 0 && <span>ou</span>}
                  {combinacao.map((t, j) => (
                    <Fragment key={t}>
                      {j > 0 && <span>+</span>}
                      <Tecla>{t}</Tecla>
                    </Fragment>
                  ))}
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function AtalhosTeclado({
  aberto,
  onOpenChange,
  edicao,
}: {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  edicao: boolean;
}) {
  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent
        data-ds="v2"
        className="max-h-[90vh] overflow-y-auto border-ds-border bg-ds-bg-raised font-ds-sans text-ds-fg shadow-[var(--ds-shadow-lg)] sm:max-w-lg sm:rounded-xl"
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-medium text-ds-fg">Atalhos de teclado</DialogTitle>
          <DialogDescription className="text-sm text-ds-fg-secondary">
            {edicao
              ? 'Para navegar pelo diagrama e editar mais rápido. No Mac, use ⌘ no lugar de Ctrl.'
              : 'Para navegar pelo diagrama mais rápido.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Grupo titulo="Navegação" atalhos={edicao ? NAVEGACAO_EDICAO : NAVEGACAO_LEITURA} />
          {edicao && <Grupo titulo="Edição" atalhos={EDICAO} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
