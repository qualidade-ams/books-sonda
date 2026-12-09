// Procedimento documentado: leitura sequencial do processo gerada a partir do fluxo e da documentação.
import { GitBranch, ListOrdered } from 'lucide-react';
import { EmptyState } from '@/components/ds/EmptyState';
import { StatusBadge } from '@/components/ds/StatusBadge';
import type { CargoProcesso, FluxoProcesso, NoFluxo, Processo } from '@/types/fluxosProcessos';
import { cargosComPapel, ehDecisao, nomeCargo, ordenarEtapas } from './utils';

/** Bloco das telas novas: superfície com borda e a sombra leve */
const bloco =
  'rounded-xl border border-ds-border bg-ds-bg-surface shadow-[0_8px_24px_-12px_rgba(0,0,0,0.2)]';

function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ds-fg-secondary">
        {rotulo}
      </dt>
      <dd className="mt-1 text-sm text-ds-fg">
        {valor || <span className="text-ds-fg-muted">Não informado</span>}
      </dd>
    </div>
  );
}

function Lista({ rotulo, itens }: { rotulo: string; itens: string[] }) {
  if (!itens.length) return null;
  return (
    <div>
      <p className="text-xs font-medium text-ds-fg-muted">{rotulo}</p>
      <div className="mt-1 flex flex-wrap gap-1">
        {itens.map((i) => (
          <StatusBadge key={i}>{i}</StatusBadge>
        ))}
      </div>
    </div>
  );
}

function Etapa({
  etapa,
  numero,
  cargos,
}: {
  etapa: NoFluxo;
  numero: number;
  cargos: CargoProcesso[];
}) {
  const doc = etapa.data.doc;

  if (ehDecisao(etapa)) {
    return (
      <div className="flex gap-3 rounded-lg border border-ds-warning-border bg-ds-warning-bg px-4 py-3">
        <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-ds-warning-fg" aria-hidden />
        <div>
          <p className="text-sm font-medium text-ds-fg">Decisão: {etapa.data.rotulo}</p>
          {doc?.descricao && <p className="mt-1 text-sm text-ds-fg-secondary">{doc.descricao}</p>}
        </div>
      </div>
    );
  }

  const papeis = (papel: 'R' | 'A' | 'C' | 'I') =>
    cargosComPapel(etapa, papel)
      .map((c) => nomeCargo(cargos, c))
      .join(', ') || '—';

  return (
    <div className={`${bloco} p-4`}>
      <div className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ds-accent text-sm font-semibold tabular-nums text-ds-fg-on-accent">
          {numero}
        </span>
        <div className="flex-1 space-y-3">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <h4 className="text-base font-medium text-ds-fg">{etapa.data.rotulo}</h4>
            {doc?.prazo && <StatusBadge tom="info">Prazo: {doc.prazo}</StatusBadge>}
          </div>
          {doc?.descricao && <p className="text-sm text-ds-fg-secondary">{doc.descricao}</p>}
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ['Responsável', 'R'],
                ['Aprovador', 'A'],
                ['Consultado', 'C'],
                ['Informado', 'I'],
              ] as const
            ).map(([rotulo, papel]) => (
              <div key={papel}>
                <dt className="text-xs text-ds-fg-muted">{rotulo}</dt>
                <dd className="font-medium text-ds-fg">{papeis(papel)}</dd>
              </div>
            ))}
          </dl>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Lista rotulo="Entradas" itens={doc?.entradas ?? []} />
            <Lista rotulo="Saídas" itens={doc?.saidas ?? []} />
            <Lista rotulo="Sistemas" itens={doc?.sistemas ?? []} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function Procedimento({
  processo,
  fluxo,
  cargos,
}: {
  processo: Processo;
  fluxo: FluxoProcesso;
  cargos: CargoProcesso[];
}) {
  const etapas = ordenarEtapas(fluxo.nodes, fluxo.edges);
  let numero = 0;

  return (
    <div className="space-y-6">
      <dl className={`${bloco} grid grid-cols-1 gap-4 p-4 md:grid-cols-2 md:p-5`}>
        <Campo rotulo="Objetivo" valor={processo.objetivo} />
        <Campo rotulo="Escopo" valor={processo.escopo} />
        <Campo rotulo="Gatilho" valor={processo.gatilho} />
        <Campo rotulo="Dono do processo" valor={nomeCargo(cargos, processo.donoCargoId)} />
        {processo.regras.length > 0 && (
          <div className="md:col-span-2">
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ds-fg-secondary">
              Regras de negócio
            </dt>
            <dd>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ds-fg">
                {processo.regras.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>

      <div className="space-y-3">
        <h3 className="font-ds-title text-lg font-semibold tracking-tight text-ds-fg">Etapas</h3>
        {etapas.length === 0 ? (
          <div className={bloco}>
            <EmptyState
              icone={<ListOrdered />}
              titulo="Sem etapas documentadas"
              descricao="Desenhe o fluxo na aba Fluxo para gerar o procedimento."
            />
          </div>
        ) : (
          etapas.map((etapa) => (
            <Etapa
              key={etapa.id}
              etapa={etapa}
              cargos={cargos}
              numero={etapa.type === 'tarefa' ? ++numero : numero}
            />
          ))
        )}
      </div>
    </div>
  );
}
