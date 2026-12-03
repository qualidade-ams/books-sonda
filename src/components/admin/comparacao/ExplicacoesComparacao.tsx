// Explicações do detalhe da Comparação Legado x Novo: de onde vem a diferença de saldo do mês,
// o detalhe do motivo de um item (acima de 24 h, duração alterada) e a nota das tarefas
// alteradas no Aranda depois do fechamento do legado.
import { useTranslation } from 'react-i18next';
import { HoursValue } from '@/components/ds/HoursValue';
import { formatarHoras } from '@/components/ds/horas';
import { formatarDataHora } from '@/hooks/useUltimaAlteracao';
import { rotuloMesLocal } from '@/utils/controleTela';
import { plural } from '@/utils/plural';
import { duracaoAlteradaDoMes, explicacaoDoSaldo, type LinhaSaldo } from '@/utils/comparacaoTela';
import type { DiferencaItem, MesComparacao } from '@/types/comparacao';

const MAX_CHAMADOS = 5;
const h = (minutos: number | null | undefined) => formatarHoras(minutos);

function useTextos() {
  const { t, i18n } = useTranslation();
  const a = (chave: string, valores?: Record<string, unknown>) =>
    t(`comparacaoBancosHoras.${chave}`, valores);
  return { t, a, idioma: i18n.language };
}

/** Por que o saldo do mês difere do legado, parte por parte (só horas, empresa de 1 banco) */
export function ComposicaoSaldo({
  mes,
  anterior,
}: {
  mes: MesComparacao;
  /** O mês comparado antes deste (só vale se for o imediatamente anterior) */
  anterior: MesComparacao | null;
}) {
  const { t, a, idioma } = useTextos();
  if (mes.legado.horas.saldo === mes.novo.horas.saldo) return null;
  const explicacao = explicacaoDoSaldo(mes, anterior);
  const rotulo = (m: { mes: number; ano: number }) => rotuloMesLocal(m, idioma);

  const chamados = (l: LinhaSaldo) => {
    const lista = l.chamados ?? [];
    const nomes = lista
      .slice(0, MAX_CHAMADOS)
      .map((c) =>
        c.tarefas.length > 0
          ? a('composicao.chamadoComTarefas', { chamado: c.chamado, tarefas: c.tarefas.join(', ') })
          : a('composicao.chamado', { chamado: c.chamado })
      );
    if (lista.length > MAX_CHAMADOS)
      nomes.push(
        plural(t, 'comparacaoBancosHoras.composicao.maisChamados', lista.length - MAX_CHAMADOS)
      );
    return nomes.join('; ');
  };

  const texto = (l: LinhaSaldo) => {
    const base = {
      valor: h(l.valor),
      legado: h(l.legado),
      novo: h(l.novo),
      recebido: h(l.recebido),
      repassado: h(l.repassado),
      mes: l.mesAnterior ? rotulo(l.mesAnterior) : '',
    };
    switch (l.parte) {
      case 'herdado':
        return l.percentual
          ? a('composicao.partes.herdadoPercentual', {
              ...base,
              percentual: l.percentual,
              saldoAnterior: h(l.saldoAnterior),
            })
          : a('composicao.partes.herdado', base);
      case 'legado_sem_repasse':
        return l.foraDeOrdem
          ? a('composicao.partes.legadoForaDeOrdem', {
              ...base,
              mesAtual: rotulo(mes.mes),
              fechadoEm: formatarDataHora(l.foraDeOrdem.fechadoEm, idioma),
              anteriorFechadoEm: formatarDataHora(l.foraDeOrdem.anteriorFechadoEm, idioma),
            })
          : a('composicao.partes.legado_sem_repasse', base);
      case 'consumo':
        return l.chamados && l.chamados.length > 0
          ? a('composicao.partes.consumoChamados', { ...base, chamados: chamados(l) })
          : a('composicao.partes.consumo', base);
      default:
        return a(`composicao.partes.${l.parte}`, base);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-ds-border bg-ds-bg-subtle px-4 py-3">
      <h4 className="text-[13px] font-semibold text-ds-fg">{a('composicao.titulo')}</h4>
      {!explicacao ? (
        <p className="text-[13px] text-ds-fg-secondary">{a('composicao.recalcular')}</p>
      ) : (
        <>
          <p className="text-[13px] text-ds-fg-secondary">
            {a('composicao.resumo', {
              legado: h(explicacao.legado),
              novo: h(explicacao.novo),
              diferenca: formatarHoras(explicacao.diferenca, { sinal: 'sempre' }),
            })}
          </p>
          <ul className="space-y-1.5">
            {explicacao.linhas.map((l) => (
              <li key={l.parte} className="flex gap-3 text-[13px] text-ds-fg-secondary">
                <HoursValue
                  minutos={l.valor}
                  sinal="sempre"
                  cor="saldo"
                  className="w-16 shrink-0 text-right font-semibold"
                />
                <span>{texto(l)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Detalhe do motivo de um item: o que o legado contou e por quê */
export function DetalheDoMotivo({ item }: { item: DiferencaItem }) {
  const { t, a, idioma } = useTextos();
  if (item.motivo === 'acima_24h' && item.minutosNovo !== null) {
    const dias = Math.floor(item.minutosNovo / 1440);
    return (
      <span className="text-xs text-ds-fg-muted">
        {a('detalhe.acima24h', {
          novo: h(item.minutosNovo),
          dias: plural(t, 'comparacaoBancosHoras.detalhe.dias', dias),
          resto: h(item.minutosNovo % 1440),
          legado: h(item.minutosLegado),
          perdido: h(item.minutosNovo - (item.minutosLegado ?? 0)),
        })}
      </span>
    );
  }
  if (item.motivo === 'duracao_alterada' && item.alteradoEm)
    return (
      <span className="text-xs text-ds-fg-muted">
        {a('detalhe.alteradaEm', { data: formatarDataHora(item.alteradoEm, idioma) })}
      </span>
    );
  return null;
}

/** Quanto o novo conta a mais (ou a menos) nas tarefas alteradas depois do fechamento */
export function NotaDuracaoAlterada({ mes }: { mes: MesComparacao }) {
  const { a, idioma } = useTextos();
  const alterada = duracaoAlteradaDoMes(mes);
  if (!alterada || alterada.minutos === 0) return null;
  const chamados = alterada.chamados
    .map((c) =>
      c.alteradoEm
        ? a('detalhe.chamadoAlteradoEm', {
            chamado: c.chamado,
            data: formatarDataHora(c.alteradoEm, idioma),
          })
        : c.chamado
    )
    .join('; ');
  return (
    <p className="text-sm text-ds-fg-secondary">
      {a(alterada.minutos > 0 ? 'detalhe.duracaoAlterada.mais' : 'detalhe.duracaoAlterada.menos', {
        minutos: h(Math.abs(alterada.minutos)),
        data: formatarDataHora(mes.fechamentoLegadoEm, idioma),
        chamados,
      })}
    </p>
  );
}
