// Painel lateral do editor: documenta o processo (nada selecionado), a etapa ou a conexão selecionada.
import { useId, useState, type ReactNode } from 'react';
import { ExternalLink, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ds/Button';
import { Rotulo } from '@/components/ds/Formulario';
import { Select } from '@/components/ds/Select';
import { areaTexto, campo } from '@/components/ds/estilos';
import { cn } from '@/lib/utils';
import type {
  ArestaFluxo,
  CargoProcesso,
  DadosNo,
  DocumentacaoEtapa,
  NoFluxo,
  Processo,
  TipoNo,
} from '@/types/fluxosProcessos';
import { ROTULO_TIPO } from './utils';

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-bold uppercase tracking-[0.06em] text-ds-fg-secondary">
        {titulo}
      </h4>
      {children}
    </div>
  );
}

/** Campo com rótulo ligado ao controle (o id vem do useId) */
function Campo({ rotulo, children }: { rotulo: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <Rotulo htmlFor={id}>{rotulo}</Rotulo>
      {children(id)}
    </div>
  );
}

function ListaEditavel({
  itens,
  onChange,
  placeholder,
  disabled,
}: {
  itens: string[];
  onChange: (itens: string[]) => void;
  placeholder: string;
  disabled: boolean;
}) {
  const [novo, setNovo] = useState('');
  const adicionar = () => {
    const valor = novo.trim();
    if (!valor || itens.includes(valor)) return;
    onChange([...itens, valor]);
    setNovo('');
  };

  return (
    <div className="space-y-2">
      {itens.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {itens.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full border border-ds-border bg-ds-bg-subtle px-2.5 py-0.5 text-xs text-ds-fg-secondary"
            >
              {item}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange(itens.filter((i) => i !== item))}
                  aria-label={`Remover ${item}`}
                  className="rounded-full text-ds-fg-muted hover:text-ds-danger-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {!disabled && (
        <input
          value={novo}
          onChange={(e) => setNovo(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), adicionar())}
          onBlur={adicionar}
          placeholder={placeholder}
          aria-label={placeholder}
          className={campo}
        />
      )}
    </div>
  );
}

interface PainelPropriedadesProps {
  processo: Processo;
  processos: Processo[];
  cargos: CargoProcesso[];
  noSelecionado?: NoFluxo;
  arestaSelecionada?: ArestaFluxo;
  somenteLeitura: boolean;
  onAlterarNo: (id: string, dados: Partial<DadosNo>) => void;
  onAlterarDoc: (id: string, doc: Partial<DocumentacaoEtapa>) => void;
  onAlterarAresta: (id: string, rotulo: string) => void;
  onExcluirSelecionado: () => void;
  onAlterarProcesso: (campos: Partial<Processo>) => void;
  onAbrirProcesso: (id: string) => void;
}

export function PainelPropriedades(props: PainelPropriedadesProps) {
  const { noSelecionado, arestaSelecionada, somenteLeitura } = props;

  if (arestaSelecionada) {
    return (
      <div className="space-y-6 p-4">
        <Cabecalho
          titulo="Conexão"
          onExcluir={somenteLeitura ? undefined : props.onExcluirSelecionado}
        />
        <div className="space-y-2">
          <Campo rotulo="Rótulo da conexão">
            {(id) => (
              <input
                id={id}
                value={String(arestaSelecionada.label ?? '')}
                disabled={somenteLeitura}
                onChange={(e) => props.onAlterarAresta(arestaSelecionada.id, e.target.value)}
                placeholder="Ex.: Sim, Não, Aprovado"
                className={campo}
              />
            )}
          </Campo>
          {!somenteLeitura && (
            <div className="flex gap-2">
              {['Sim', 'Não'].map((r) => (
                <Button
                  key={r}
                  tamanho="sm"
                  onClick={() => props.onAlterarAresta(arestaSelecionada.id, r)}
                >
                  {r}
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (noSelecionado) return <PainelEtapa {...props} no={noSelecionado} />;

  return <PainelProcesso {...props} />;
}

function Cabecalho({
  titulo,
  subtitulo,
  onExcluir,
}: {
  titulo: string;
  subtitulo?: string;
  onExcluir?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <h3 className="font-ds-title text-lg font-semibold tracking-tight text-ds-fg">{titulo}</h3>
        {subtitulo && <p className="text-xs text-ds-fg-muted">{subtitulo}</p>}
      </div>
      {onExcluir && (
        <Button
          tamanho="sm"
          className="w-8 px-0 text-ds-danger-fg"
          title="Excluir (Delete)"
          aria-label="Excluir (Delete)"
          onClick={onExcluir}
        >
          <Trash2 />
        </Button>
      )}
    </div>
  );
}

function PainelEtapa({
  no,
  processos,
  processo,
  cargos,
  somenteLeitura,
  onAlterarNo,
  onAlterarDoc,
  onExcluirSelecionado,
  onAbrirProcesso,
}: PainelPropriedadesProps & { no: NoFluxo }) {
  const tipo = no.type as TipoNo;
  const doc = no.data.doc;
  const ehDecisao = tipo === 'decisao' || tipo === 'inclusivo';

  return (
    <div className="space-y-6 p-4">
      <Cabecalho
        titulo={ROTULO_TIPO[tipo]}
        subtitulo="Etapa selecionada"
        onExcluir={somenteLeitura ? undefined : onExcluirSelecionado}
      />

      {tipo === 'raia' ? (
        <div className="space-y-2">
          <Campo rotulo="Cargo da raia">
            {(id) => (
              <Select
                id={id}
                className="w-full"
                value={no.data.cargoId ?? ''}
                disabled={somenteLeitura}
                onChange={(e) =>
                  onAlterarNo(no.id, {
                    cargoId: e.target.value,
                    rotulo: cargos.find((c) => c.id === e.target.value)?.nome,
                  })
                }
              >
                <option value="">Selecione o cargo</option>
                {cargos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
          <p className="text-xs text-ds-fg-muted">
            Arraste as bordas da raia para redimensioná-la.
          </p>
        </div>
      ) : (
        <Campo rotulo={ehDecisao ? 'Pergunta da decisão' : 'Nome'}>
          {(id) => (
            <textarea
              id={id}
              rows={2}
              value={no.data.rotulo}
              disabled={somenteLeitura}
              onChange={(e) => onAlterarNo(no.id, { rotulo: e.target.value })}
              className={cn(
                areaTexto,
                'resize-none disabled:bg-ds-bg-subtle disabled:text-ds-fg-secondary'
              )}
            />
          )}
        </Campo>
      )}

      {tipo === 'link' && (
        <div className="space-y-2">
          <Campo rotulo="Processo vinculado">
            {(id) => (
              <Select
                id={id}
                className="w-full"
                value={no.data.processoVinculadoId ?? ''}
                disabled={somenteLeitura}
                onChange={(e) => onAlterarNo(no.id, { processoVinculadoId: e.target.value })}
              >
                <option value="">Selecione o processo</option>
                {processos
                  .filter((p) => p.id !== processo.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {[p.codigo, p.nome].filter(Boolean).join(' ')}
                    </option>
                  ))}
              </Select>
            )}
          </Campo>
          {no.data.processoVinculadoId && (
            <Button
              variante="fantasma"
              className="w-full"
              onClick={() => onAbrirProcesso(no.data.processoVinculadoId!)}
            >
              <ExternalLink />
              Abrir processo vinculado
            </Button>
          )}
        </div>
      )}

      {doc && tipo !== 'raia' && (
        <Campo rotulo={ehDecisao ? 'Critério de decisão' : 'Descrição'}>
          {(id) => (
            <textarea
              id={id}
              rows={4}
              value={doc.descricao}
              disabled={somenteLeitura}
              onChange={(e) => onAlterarDoc(no.id, { descricao: e.target.value })}
              placeholder={
                tipo === 'tarefa' ? 'Como a etapa deve ser executada…' : 'Detalhes adicionais…'
              }
              className={cn(areaTexto, 'disabled:bg-ds-bg-subtle disabled:text-ds-fg-secondary')}
            />
          )}
        </Campo>
      )}
    </div>
  );
}

function PainelProcesso({
  processo,
  cargos,
  somenteLeitura,
  onAlterarProcesso,
}: PainelPropriedadesProps) {
  return (
    <div className="space-y-6 p-4">
      <div>
        <h3 className="font-ds-title text-lg font-semibold tracking-tight text-ds-fg">
          Documentação do processo
        </h3>
        <p className="text-xs text-ds-fg-muted">
          Selecione uma etapa no diagrama para documentá-la.
        </p>
      </div>

      {/* Publicado só muda pela "Nova versão" (o código é único entre os processos) */}
      <div className="grid grid-cols-3 gap-3">
        <Campo rotulo="Código">
          {(id) => (
            <input
              id={id}
              value={processo.codigo}
              disabled={somenteLeitura}
              onChange={(e) => onAlterarProcesso({ codigo: e.target.value })}
              className={cn(campo, 'disabled:bg-ds-bg-subtle disabled:text-ds-fg-secondary')}
            />
          )}
        </Campo>
        <div className="col-span-2">
          <Campo rotulo="Nome">
            {(id) => (
              <input
                id={id}
                value={processo.nome}
                disabled={somenteLeitura}
                onChange={(e) => onAlterarProcesso({ nome: e.target.value })}
                className={cn(campo, 'disabled:bg-ds-bg-subtle disabled:text-ds-fg-secondary')}
              />
            )}
          </Campo>
        </div>
      </div>

      <Campo rotulo="Dono do processo">
        {(id) => (
          <Select
            id={id}
            className="w-full"
            value={processo.donoCargoId ?? ''}
            disabled={somenteLeitura}
            onChange={(e) => onAlterarProcesso({ donoCargoId: e.target.value })}
          >
            <option value="">Selecione o cargo</option>
            {cargos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Select>
        )}
      </Campo>

      {(
        [
          ['objetivo', 'Objetivo', 'Para que o processo existe…'],
          ['escopo', 'Escopo', 'O que está dentro e fora do processo…'],
          ['gatilho', 'Gatilho (quando começa)', 'Evento que inicia o processo…'],
        ] as const
      ).map(([chave, rotulo, placeholder]) => (
        <Campo key={chave} rotulo={rotulo}>
          {(id) => (
            <textarea
              id={id}
              rows={3}
              value={processo[chave]}
              disabled={somenteLeitura}
              onChange={(e) => onAlterarProcesso({ [chave]: e.target.value })}
              placeholder={placeholder}
              className={cn(areaTexto, 'disabled:bg-ds-bg-subtle disabled:text-ds-fg-secondary')}
            />
          )}
        </Campo>
      ))}

      <Secao titulo="Regras de negócio">
        <ListaEditavel
          itens={processo.regras}
          disabled={somenteLeitura}
          placeholder="Adicionar regra e Enter"
          onChange={(regras) => onAlterarProcesso({ regras })}
        />
      </Secao>
      <Secao titulo="Indicadores">
        <ListaEditavel
          itens={processo.indicadores}
          disabled={somenteLeitura}
          placeholder="Adicionar indicador e Enter"
          onChange={(indicadores) => onAlterarProcesso({ indicadores })}
        />
      </Secao>
    </div>
  );
}
