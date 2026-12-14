// Histórico das soluções contratadas (decisão de 14/12/2026): cada contratação é um período.
// Cancelar é desmarcar o produto na tela atual; aqui se corrigem o início e, no período já
// cancelado, a data e o motivo do cancelamento.
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil } from 'lucide-react';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { Rotulo, Secao, TelaEdicao } from '@/components/ds/Formulario';
import { campo } from '@/components/ds/estilos';
import { formatarDia } from '@/hooks/useUltimaAlteracao';
import type { EmpresaDetalhe, PeriodoSolucao, PeriodoSolucaoInput } from '@/types/empresas';

const LIMITE_MOTIVO = 200;

interface Formulario {
  periodo: PeriodoSolucao;
  inicio: string;
  cancelamento: string;
  motivo: string;
}

export function HistoricoSolucoes({
  empresa,
  podeEditar,
  onFechar,
  onSalvar,
}: {
  empresa: Pick<EmpresaDetalhe, 'nomeAbreviado' | 'periodosSolucoes'>;
  podeEditar: boolean;
  onFechar: () => void;
  /** Sem tratar o erro aqui: o aviso vem do hook e o diálogo continua aberto */
  onSalvar: (original: PeriodoSolucao, alteracao: PeriodoSolucaoInput) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const h = (chave: string, valores?: Record<string, unknown>) =>
    t(`empresasCadastro.historicoSolucoes.${chave}`, valores);
  const dia = (d: string) => formatarDia(d, i18n.language);
  const id = useId();
  const [form, setForm] = useState<Formulario | null>(null);
  const [salvando, setSalvando] = useState(false);

  const aberto = form && !form.periodo.dataCancelamento;
  const valido =
    !!form?.inicio && (aberto || (!!form.cancelamento && form.cancelamento >= form.inicio));

  const salvar = async () => {
    if (!form) return;
    setSalvando(true);
    try {
      await onSalvar(form.periodo, {
        dataInicio: form.inicio,
        dataCancelamento: aberto ? null : form.cancelamento,
        motivo: aberto ? null : form.motivo.trim() || null,
      });
      setForm(null);
    } catch {
      // O hook já avisou; o diálogo fica aberto para corrigir
    } finally {
      setSalvando(false);
    }
  };

  return (
    <TelaEdicao
      voltarPara={empresa.nomeAbreviado}
      titulo={h('titulo')}
      subtitulo={h('subtitulo')}
      onFechar={onFechar}
    >
      <Secao titulo={t('empresasCadastro.identidade.solucoes')}>
        {empresa.periodosSolucoes.length ? (
          <div className="overflow-x-auto rounded-lg border border-ds-border">
            <table className="w-full text-sm">
              <thead className="bg-ds-bg-subtle text-left text-xs text-ds-fg-secondary">
                <tr>
                  <th className="px-3 py-2 font-medium">{h('solucao')}</th>
                  <th className="px-3 py-2 font-medium">{h('inicio')}</th>
                  <th className="px-3 py-2 font-medium">{h('cancelamento')}</th>
                  <th className="px-3 py-2 font-medium">{h('motivo')}</th>
                  {podeEditar && (
                    <th className="w-10 px-3 py-2">
                      <span className="sr-only">{h('acoes')}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-ds-border">
                {empresa.periodosSolucoes.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-medium">{p.codigo}</td>
                    <td className="px-3 py-2 tabular-nums">{dia(p.dataInicio)}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {p.dataCancelamento ? (
                        dia(p.dataCancelamento)
                      ) : (
                        <span className="rounded-full bg-ds-accent-subtle px-1.5 text-[11px] font-medium text-ds-fg-accent">
                          {h('contratada')}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-ds-fg-secondary">{p.motivoCancelamento ?? ''}</td>
                    {podeEditar && (
                      <td className="px-3 py-1 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              periodo: p,
                              inicio: p.dataInicio,
                              cancelamento: p.dataCancelamento ?? '',
                              motivo: p.motivoCancelamento ?? '',
                            })
                          }
                          aria-label={h('editar', {
                            solucao: p.codigo,
                            inicio: dia(p.dataInicio),
                          })}
                          className="grid h-8 w-8 place-items-center rounded text-ds-fg-accent hover:bg-ds-bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-ds-fg-muted">{h('vazio')}</p>
        )}
      </Secao>

      <ConfirmDialog
        aberto={!!form}
        onOpenChange={(v) => !v && !salvando && setForm(null)}
        titulo={h('editarTitulo', { solucao: form?.periodo.codigo ?? '' })}
        descricao={aberto ? h('cancelarNaTelaAtual') : h('editarDescricao')}
        rotuloConfirmar={t('ds.formulario.salvar')}
        confirmarDesabilitado={!valido}
        processando={salvando}
        onConfirmar={salvar}
      >
        {form && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Rotulo htmlFor={`${id}-inicio`}>{h('inicio')}</Rotulo>
                <input
                  id={`${id}-inicio`}
                  type="date"
                  value={form.inicio}
                  onChange={(e) => setForm({ ...form, inicio: e.target.value })}
                  className={campo}
                />
              </div>
              {!aberto && (
                <div>
                  <Rotulo htmlFor={`${id}-cancelamento`}>{h('cancelamento')}</Rotulo>
                  <input
                    id={`${id}-cancelamento`}
                    type="date"
                    value={form.cancelamento}
                    min={form.inicio || undefined}
                    onChange={(e) => setForm({ ...form, cancelamento: e.target.value })}
                    className={campo}
                  />
                </div>
              )}
            </div>
            {!aberto && (
              <div>
                <Rotulo htmlFor={`${id}-motivo`}>{h('motivo')}</Rotulo>
                <textarea
                  id={`${id}-motivo`}
                  rows={3}
                  maxLength={LIMITE_MOTIVO}
                  value={form.motivo}
                  onChange={(e) => setForm({ ...form, motivo: e.target.value })}
                  placeholder={h('motivoPlaceholder')}
                  className="w-full rounded-lg border border-ds-border-strong bg-ds-bg-surface px-3 py-2 text-base text-ds-fg placeholder:text-ds-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus md:text-sm"
                />
                <p className="mt-1 text-right text-xs tabular-nums text-ds-fg-muted">
                  {form.motivo.length}/{LIMITE_MOTIVO}
                </p>
              </div>
            )}
          </div>
        )}
      </ConfirmDialog>
    </TelaEdicao>
  );
}
