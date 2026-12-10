// Caixa de edição aberta com dois cliques no processo da árvore: código, nome, pasta e dono.
// O rascunho que nunca foi publicado também pode virar pasta (ex.: processo criado no lugar de pasta).
import { useState } from 'react';
import { FolderInput, Loader2 } from 'lucide-react';
import { Button } from '@/components/ds/Button';
import { Rotulo } from '@/components/ds/Formulario';
import { Select } from '@/components/ds/Select';
import { campo } from '@/components/ds/estilos';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { GrupoArvore, Processo } from '@/types/fluxosProcessos';
import { todasAsPastas } from './ArvoreProcessos';

export interface EdicaoProcesso {
  codigo: string;
  nome: string;
  grupoId: string;
  donoCargoId: string;
}

interface EditarProcessoDialogProps {
  /** Nulo: caixa fechada */
  processo: Processo | null;
  grupos: GrupoArvore[];
  cargos: { id: string; nome: string }[];
  /** Para avisar código repetido antes de ir ao banco */
  processos: Processo[];
  /** Falso no publicado: nome e dono só mudam pela "Nova versão" (código e pasta mudam sempre) */
  podeEditarDados: boolean;
  salvando: boolean;
  onFechar: () => void;
  onSalvar: (edicao: EdicaoProcesso) => void;
  /** Só para o rascunho que nunca foi publicado */
  onTransformarEmPasta?: () => void;
}

const desabilitado = 'disabled:bg-ds-bg-subtle disabled:text-ds-fg-secondary';

export function EditarProcessoDialog({
  processo,
  grupos,
  cargos,
  processos,
  podeEditarDados,
  salvando,
  onFechar,
  onSalvar,
  onTransformarEmPasta,
}: EditarProcessoDialogProps) {
  // Valores lidos uma vez: a tela monta a caixa de novo (key) a cada processo aberto
  const [valores, setValores] = useState<EdicaoProcesso>(() => ({
    codigo: processo?.codigo ?? '',
    nome: processo?.nome ?? '',
    grupoId: processo?.grupoId ?? '',
    donoCargoId: processo?.donoCargoId ?? '',
  }));
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [confirmarPasta, setConfirmarPasta] = useState(false);

  const codigo = valores.codigo.trim();
  const nome = valores.nome.trim();
  const vazio = !codigo || !nome;
  const repetido = codigo
    ? processos.find(
        (p) => p.id !== processo?.id && p.codigo.trim().toLowerCase() === codigo.toLowerCase()
      )
    : undefined;

  const salvar = () => {
    setTentouSalvar(true);
    if (vazio || repetido) return;
    onSalvar({ ...valores, codigo, nome });
  };

  const alterar = (campos: Partial<EdicaoProcesso>) => setValores((v) => ({ ...v, ...campos }));

  return (
    <Dialog open={!!processo} onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent
        data-ds="v2"
        className="border-ds-border bg-ds-bg-raised font-ds-sans text-ds-fg shadow-[var(--ds-shadow-lg)] sm:max-w-lg sm:rounded-xl"
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-medium text-ds-fg">Editar processo</DialogTitle>
          <DialogDescription className="text-sm text-ds-fg-secondary">
            {podeEditarDados
              ? 'Código, nome, pasta e dono do processo.'
              : 'Processo publicado: aqui mudam o código e a pasta. Para mudar nome ou dono, crie uma nova versão.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div>
              <Rotulo obrigatorio htmlFor="editar-codigo">
                Código
              </Rotulo>
              <input
                id="editar-codigo"
                value={valores.codigo}
                onChange={(e) => alterar({ codigo: e.target.value })}
                aria-invalid={tentouSalvar && (!codigo || !!repetido)}
                className={cn(
                  campo,
                  desabilitado,
                  tentouSalvar && (!codigo || repetido) && 'border-ds-danger-fg'
                )}
              />
            </div>
            <div className="col-span-2">
              <Rotulo obrigatorio htmlFor="editar-nome">
                Nome
              </Rotulo>
              <input
                id="editar-nome"
                value={valores.nome}
                disabled={!podeEditarDados}
                onChange={(e) => alterar({ nome: e.target.value })}
                aria-invalid={tentouSalvar && !nome}
                className={cn(campo, desabilitado, tentouSalvar && !nome && 'border-ds-danger-fg')}
              />
            </div>
          </div>
          {tentouSalvar && vazio && (
            <p className="text-xs text-ds-danger-fg">Informe o código e o nome do processo.</p>
          )}
          {tentouSalvar && !vazio && repetido && (
            <p className="text-xs text-ds-danger-fg">
              Já existe um processo com o código &quot;{repetido.codigo.trim()}&quot;. Use outro
              código.
            </p>
          )}
          <div>
            <Rotulo htmlFor="editar-grupo">Grupo</Rotulo>
            <Select
              id="editar-grupo"
              value={valores.grupoId}
              onChange={(e) => alterar({ grupoId: e.target.value })}
            >
              {todasAsPastas(grupos).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nome}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Rotulo htmlFor="editar-dono">Dono do processo</Rotulo>
            <Select
              id="editar-dono"
              value={valores.donoCargoId}
              disabled={!podeEditarDados}
              onChange={(e) => alterar({ donoCargoId: e.target.value })}
            >
              <option value="">Selecione o cargo (opcional)</option>
              {cargos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Select>
          </div>

          {confirmarPasta && (
            <div className="space-y-3 rounded-lg border border-ds-border bg-ds-bg-subtle p-3 text-sm">
              <p className="text-ds-fg">
                O processo vira uma pasta com o nome &quot;
                {[codigo, nome].filter(Boolean).join(' ')}
                &quot;, no mesmo lugar. O fluxo deste rascunho será excluído.
              </p>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setConfirmarPasta(false)}>Cancelar</Button>
                <Button variante="primario" onClick={onTransformarEmPasta}>
                  Sim, transformar
                </Button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {onTransformarEmPasta && !confirmarPasta ? (
            <Button onClick={() => setConfirmarPasta(true)}>
              <FolderInput /> Transformar em pasta
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button onClick={onFechar}>Cancelar</Button>
            <Button variante="primario" disabled={salvando} onClick={salvar}>
              {salvando && <Loader2 className="animate-spin" />}
              Salvar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
