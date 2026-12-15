// Baseline e repasse do banco na edição: o valor vigente, o histórico das vigências, a vigência
// nova, que começa no dia 1 do mês escolhido e fecha a anterior, e a correção de qualquer
// vigência (valores e meses; a vizinha acompanha a fronteira). Tudo pela função do banco, com
// o motivo. A vigência nova antes da mais antiga vai até o mês anterior a ela, e mudar o
// primeiro mês da primeira vigência muda o início do banco (o banco acompanha). Excluir uma
// vigência passa os meses dela para a anterior (ou, se for a primeira, para a seguinte).
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ds/Button';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { CampoHoras, CampoNumero, Escolha, Rotulo } from '@/components/ds/Formulario';
import { campo } from '@/components/ds/estilos';
import { formatarHoras } from '@/components/ds/horas';
import { formatarDataHora } from '@/hooks/useUltimaAlteracao';
import { converterHorasParaMinutos } from '@/utils/horasUtils';
import { deMes, mesTexto, vigente } from '@/utils/bancosTela';
import type {
  BancoCadastro,
  EditarVigenciaInput,
  ExcluirVigenciaInput,
  NovaVigenciaInput,
  VigenciaBaselineCadastro,
  VigenciaRepasseCadastro,
} from '@/types/bancosHorasCadastro';
import { useTextoVigencias } from './textoVigencias';

type TipoVigencia = 'baseline' | 'repasse';
type Vigencia = VigenciaBaselineCadastro | VigenciaRepasseCadastro;

/** Vigência em correção e a posição dela no histórico */
interface Edicao {
  vigencia: Vigencia;
  /** A primeira começa sempre no início do banco */
  primeira: boolean;
  /** A última fica em aberto */
  ultima: boolean;
}

const HORAS = /^\d{1,4}:[0-5]\d$/;

/** Dia 1 do mês anterior ("2026-01-01" → "2025-12-01") */
function mesAnterior(data: string): string {
  const ano = Number(data.slice(0, 4));
  const mes = Number(data.slice(5, 7));
  return mes === 1 ? `${ano - 1}-12-01` : `${ano}-${String(mes - 1).padStart(2, '0')}-01`;
}
const percentualValido = (v: string) => v !== '' && Number(v) >= 0 && Number(v) <= 100;

/** Campos do diálogo: na vigência nova, pré-preenchidos com a vigente; na correção, com ela */
function useFormulario(tipo: TipoVigencia, banco: BancoCadastro, edicao: Edicao | undefined) {
  const base = (edicao?.vigencia ?? vigente(banco.baselines)) as
    VigenciaBaselineCadastro | undefined;
  const rep = (edicao?.vigencia ?? vigente(banco.repasses)) as VigenciaRepasseCadastro | undefined;
  const deBaseline = tipo === 'baseline' || !edicao;
  const deRepasse = tipo === 'repasse' || !edicao;
  return useState({
    mes: edicao ? edicao.vigencia.dataInicio.slice(0, 7) : '',
    ate: edicao?.vigencia.dataFim ? edicao.vigencia.dataFim.slice(0, 7) : '',
    horas: deBaseline && base?.baselineMinutos != null ? formatarHoras(base.baselineMinutos) : '',
    tickets: deBaseline && base?.baselineTickets != null ? String(base.baselineTickets) : '',
    credito: (deBaseline && base?.credito) || ('mensal' as 'mensal' | 'anual'),
    mensal: deRepasse && rep ? String(rep.percentualMensal) : '100',
    dentro:
      deRepasse && rep?.percentualDentroPeriodo != null ? String(rep.percentualDentroPeriodo) : '',
    entre:
      deRepasse && rep?.percentualEntrePeriodos != null ? String(rep.percentualEntrePeriodos) : '',
    tipo,
  });
}

function DialogoVigencia({
  tipo,
  banco,
  rotulo,
  edicao,
  onFechar,
  onNovaVigencia,
  onEditarVigencia,
}: {
  tipo: TipoVigencia;
  banco: BancoCadastro;
  rotulo: string;
  /** Sem ela, vigência nova */
  edicao?: Edicao;
  onFechar: () => void;
  onNovaVigencia: (input: NovaVigenciaInput) => Promise<void>;
  onEditarVigencia?: (input: EditarVigenciaInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const e = (chave: string, valores?: Record<string, unknown>) =>
    t(`empresasCadastro.edicaoBanco.${chave}`, valores);
  const id = useId();
  const [f, setF] = useFormulario(tipo, banco, edicao);
  const [processando, setProcessando] = useState(false);
  const mudar = (mudanca: Partial<typeof f>) => setF((x) => ({ ...x, ...mudanca }));
  const comHoras = banco.tipoContrato !== 'tickets';
  const comTickets = banco.tipoContrato !== 'horas';
  const porPeriodo = banco.repasseEspecial === 'por_periodo';
  const comFim = !!edicao && !edicao.ultima;
  // Vigência nova antes da mais antiga: vai até o mês anterior a ela, e o início do banco acompanha
  const lista: Vigencia[] = tipo === 'baseline' ? banco.baselines : banco.repasses;
  const maisAntiga = lista.map((v) => v.dataInicio).sort()[0];
  const anterior = !edicao && !!f.mes && !!maisAntiga && deMes(f.mes)! < maisAntiga;
  // A primeira vigência e a vigência nova podem começar antes do banco (o banco acompanha)
  const minimo =
    edicao && !edicao.primeira ? banco.inicioVigencia.slice(0, 7) : undefined;

  const mesesValidos = !!f.mes && (!comFim || (!!f.ate && f.ate >= f.mes));
  const valido =
    mesesValidos &&
    (tipo === 'baseline'
      ? (!comHoras || HORAS.test(f.horas)) &&
        (!comTickets || (f.tickets !== '' && Number(f.tickets) >= 0))
      : percentualValido(f.mensal) &&
        (!porPeriodo || (percentualValido(f.dentro) && percentualValido(f.entre))));

  const registrar = async (motivo?: string) => {
    const desde = deMes(f.mes)!;
    const texto = motivo ?? '';
    const valoresBaseline = {
      baselineMinutos: comHoras ? converterHorasParaMinutos(f.horas) : null,
      baselineTickets: comTickets ? Number(f.tickets) : null,
      credito: f.credito,
    };
    const valoresRepasse = {
      percentualMensal: Number(f.mensal),
      percentualDentroPeriodo: porPeriodo ? Number(f.dentro) : null,
      percentualEntrePeriodos: porPeriodo ? Number(f.entre) : null,
    };
    setProcessando(true);
    try {
      if (edicao && onEditarVigencia) {
        const comum = {
          vigenciaId: edicao.vigencia.id,
          desde,
          ate: comFim ? deMes(f.ate) : null,
          motivo: texto,
        };
        await onEditarVigencia(
          tipo === 'baseline'
            ? { ...comum, tipo, valores: valoresBaseline }
            : { ...comum, tipo, valores: valoresRepasse }
        );
      } else {
        const comum = { bancoId: banco.id, desde, motivo: texto };
        await onNovaVigencia(
          tipo === 'baseline'
            ? { ...comum, tipo, valores: valoresBaseline }
            : { ...comum, tipo, valores: valoresRepasse }
        );
      }
      onFechar();
    } finally {
      setProcessando(false);
    }
  };

  return (
    <ConfirmDialog
      aberto
      onOpenChange={(v) => !v && onFechar()}
      titulo={
        edicao
          ? e('editarVigenciaTitulo', { rotulo: rotulo.toLowerCase() })
          : e('novaVigencia', { rotulo: rotulo.toLowerCase() })
      }
      descricao={edicao ? e('editarVigenciaDescricao') : e('novaVigenciaDescricao')}
      rotuloConfirmar={edicao ? e('salvarVigencia') : e('registrar')}
      confirmarDesabilitado={!valido}
      processando={processando}
      justificativa={{ rotulo: e('motivoVigencia'), placeholder: e('motivoVigenciaPlaceholder') }}
      onConfirmar={registrar}
    >
      {edicao && <p className="mb-4 text-xs text-ds-fg-muted">{e('edicaoMesFechado')}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Rotulo obrigatorio htmlFor={`${id}-mes`}>
            {e('aPartirDe')}
          </Rotulo>
          <input
            id={`${id}-mes`}
            type="month"
            value={f.mes}
            min={minimo}
            onChange={(ev) => mudar({ mes: ev.target.value })}
            className={campo}
          />
          {edicao?.primeira && (
            <p className="mt-1 text-xs text-ds-fg-muted">{e('primeiraMoveBanco')}</p>
          )}
          {anterior && (
            <p className="mt-1 text-xs text-ds-fg-muted">
              {e('anteriorAoBanco', {
                fim: mesTexto(mesAnterior(maisAntiga)),
                inicio: mesTexto(deMes(f.mes)),
              })}
            </p>
          )}
        </div>
        {edicao &&
          (comFim ? (
            <div>
              <Rotulo obrigatorio htmlFor={`${id}-ate`}>
                {e('ateMes')}
              </Rotulo>
              <input
                id={`${id}-ate`}
                type="month"
                value={f.ate}
                min={f.mes || undefined}
                onChange={(ev) => mudar({ ate: ev.target.value })}
                className={campo}
              />
            </div>
          ) : (
            <div>
              <Rotulo>{e('ateMes')}</Rotulo>
              <p className="flex h-11 items-center text-sm text-ds-fg-muted md:h-9">
                {e('emAberto')}
              </p>
            </div>
          ))}
        {tipo === 'baseline' ? (
          <>
            {comHoras && (
              <div>
                <Rotulo obrigatorio htmlFor={`${id}-horas`}>
                  {e('baselineHoras')}
                </Rotulo>
                <CampoHoras
                  id={`${id}-horas`}
                  digitosHoras={4}
                  valor={f.horas}
                  onChange={(v) => mudar({ horas: v })}
                />
              </div>
            )}
            {comTickets && (
              <div>
                <Rotulo obrigatorio htmlFor={`${id}-tickets`}>
                  {e('baselineTickets')}
                </Rotulo>
                <CampoNumero
                  id={`${id}-tickets`}
                  min={0}
                  valor={f.tickets}
                  onChange={(v) => mudar({ tickets: v })}
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <Rotulo>{e('credito')}</Rotulo>
              <Escolha
                rotulo={e('credito')}
                opcoes={[
                  { valor: 'mensal', rotulo: e('creditoMensal') },
                  { valor: 'anual', rotulo: e('creditoAnual') },
                ]}
                valor={f.credito}
                onChange={(v) => mudar({ credito: v })}
              />
            </div>
          </>
        ) : (
          <>
            <div>
              <Rotulo obrigatorio htmlFor={`${id}-mensal`}>
                {e('repasseMensal')}
              </Rotulo>
              <CampoNumero
                id={`${id}-mensal`}
                min={0}
                max={100}
                valor={f.mensal}
                onChange={(v) => mudar({ mensal: v })}
              />
            </div>
            {porPeriodo && (
              <>
                <div>
                  <Rotulo obrigatorio htmlFor={`${id}-dentro`}>
                    {e('dentroPeriodo')}
                  </Rotulo>
                  <CampoNumero
                    id={`${id}-dentro`}
                    min={0}
                    max={100}
                    valor={f.dentro}
                    onChange={(v) => mudar({ dentro: v })}
                  />
                </div>
                <div>
                  <Rotulo obrigatorio htmlFor={`${id}-entre`}>
                    {e('entrePeriodos')}
                  </Rotulo>
                  <CampoNumero
                    id={`${id}-entre`}
                    min={0}
                    max={100}
                    valor={f.entre}
                    onChange={(v) => mudar({ entre: v })}
                  />
                </div>
              </>
            )}
          </>
        )}
      </div>
    </ConfirmDialog>
  );
}

export function VigenciaComHistorico({
  tipo,
  banco,
  podeEditar,
  onNovaVigencia,
  onEditarVigencia,
  onExcluirVigencia,
}: {
  tipo: TipoVigencia;
  banco: BancoCadastro;
  podeEditar: boolean;
  onNovaVigencia: (input: NovaVigenciaInput) => Promise<void>;
  /** Sem ela, as vigências não são corrigidas aqui */
  onEditarVigencia?: (input: EditarVigenciaInput) => Promise<void>;
  /** Sem ela, as vigências não são excluídas aqui */
  onExcluirVigencia?: (input: ExcluirVigenciaInput) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const e = (chave: string, valores?: Record<string, unknown>) =>
    t(`empresasCadastro.edicaoBanco.${chave}`, valores);
  const texto = useTextoVigencias(banco);
  const [aberto, setAberto] = useState(false);
  // undefined = fechado; null = vigência nova; Edicao = correção
  const [dialogo, setDialogo] = useState<Edicao | null | undefined>(undefined);
  // Vigência a excluir e a vizinha que recebe os meses dela
  const [exclusao, setExclusao] = useState<{ vigencia: Vigencia; vizinha: Vigencia } | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const rotulo = e(tipo);
  const lista: Vigencia[] = tipo === 'baseline' ? banco.baselines : banco.repasses;
  const historico = [...lista].sort((a, b) => b.dataInicio.localeCompare(a.dataInicio));
  const atual = vigente(lista);
  const valorDe = (v: Vigencia | undefined) =>
    tipo === 'baseline'
      ? texto.baseline(v as VigenciaBaselineCadastro)
      : texto.repasse(v as VigenciaRepasseCadastro);
  const corrige = podeEditar && !!onEditarVigencia;
  // A última que sobrou não sai: o banco precisa de uma vigência de cada tipo
  const exclui = podeEditar && !!onExcluirVigencia && historico.length > 1;
  // historico vai da mais nova para a mais antiga: a anterior está em i + 1
  const vizinhaDe = (i: number) => historico[i + 1] ?? historico[i - 1];

  const excluir = async (motivo?: string) => {
    if (!exclusao || !onExcluirVigencia) return;
    setExcluindo(true);
    try {
      await onExcluirVigencia({ vigenciaId: exclusao.vigencia.id, tipo, motivo: motivo ?? '' });
      setExclusao(null);
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <div>
      <Rotulo>{rotulo}</Rotulo>
      <div className="flex h-11 items-center justify-between gap-3 rounded-lg border border-ds-border bg-ds-bg-subtle px-3 md:h-9">
        <span className="min-w-0 truncate whitespace-nowrap text-sm text-ds-fg">
          <span className="font-medium tabular-nums">{valorDe(atual)}</span>
          {atual && (
            <span className="text-xs text-ds-fg-muted">
              {' '}
              {e('desde', { mes: mesTexto(atual.dataInicio) })}
            </span>
          )}
        </span>
        <Popover open={aberto} onOpenChange={setAberto}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-ds-fg-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
            >
              {e('gerenciar')} <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            data-ds="v2"
            align="end"
            className="w-80 border-ds-border bg-ds-bg-raised p-0 font-ds-sans text-ds-fg"
          >
            <div className="flex items-center justify-between border-b border-ds-border px-4 py-3">
              <p className="text-sm font-medium">
                {e('vigenciasDe', { rotulo: rotulo.toLowerCase() })}
              </p>
              {podeEditar && (
                <Button
                  tamanho="sm"
                  variante="fantasma"
                  onClick={() => {
                    setAberto(false);
                    setDialogo(null);
                  }}
                >
                  <Plus /> {e('nova')}
                </Button>
              )}
            </div>
            <ol
              className="max-h-72 divide-y divide-ds-border overflow-y-auto"
              aria-label={e('vigenciasDe', { rotulo })}
            >
              {historico.map((v, i) => (
                <li key={v.id} className="flex items-start justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm">
                      <span className="font-medium tabular-nums">{valorDe(v)}</span>
                      <span className="text-ds-fg-muted">
                        {' · '}
                        {v.dataFim
                          ? e('ate', { inicio: mesTexto(v.dataInicio), fim: mesTexto(v.dataFim) })
                          : e('emDiante', { inicio: mesTexto(v.dataInicio) })}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-ds-fg-muted">
                      {e('registradaPor', {
                        motivo: v.motivo || e('semMotivo'),
                        quando: formatarDataHora(v.atualizadoEm, i18n.language),
                      })}
                    </p>
                  </div>
                  {corrige && (
                    <button
                      type="button"
                      aria-label={e('editarVigencia', { inicio: mesTexto(v.dataInicio) })}
                      title={e('editarVigencia', { inicio: mesTexto(v.dataInicio) })}
                      onClick={() => {
                        setAberto(false);
                        setDialogo({
                          vigencia: v,
                          primeira: i === historico.length - 1,
                          ultima: i === 0,
                        });
                      }}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ds-fg-muted hover:bg-ds-bg-subtle hover:text-ds-fg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                  {exclui && (
                    <button
                      type="button"
                      aria-label={e('excluirVigencia', { inicio: mesTexto(v.dataInicio) })}
                      title={e('excluirVigencia', { inicio: mesTexto(v.dataInicio) })}
                      onClick={() => {
                        setAberto(false);
                        setExclusao({ vigencia: v, vizinha: vizinhaDe(i) });
                      }}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ds-fg-muted hover:bg-ds-bg-subtle hover:text-ds-danger-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </PopoverContent>
        </Popover>
      </div>
      {dialogo !== undefined && (
        <DialogoVigencia
          key={dialogo?.vigencia.id ?? 'nova'}
          tipo={tipo}
          banco={banco}
          rotulo={rotulo}
          edicao={dialogo ?? undefined}
          onFechar={() => setDialogo(undefined)}
          onNovaVigencia={onNovaVigencia}
          onEditarVigencia={onEditarVigencia}
        />
      )}
      {exclusao && (
        <ConfirmDialog
          aberto
          onOpenChange={(v) => !v && setExclusao(null)}
          tom="perigo"
          titulo={e('excluirVigenciaTitulo', { inicio: mesTexto(exclusao.vigencia.dataInicio) })}
          descricao={
            exclusao.vizinha.dataInicio < exclusao.vigencia.dataInicio
              ? e('excluirParaAnterior', { inicio: mesTexto(exclusao.vizinha.dataInicio) })
              : e('excluirParaSeguinte', { inicio: mesTexto(exclusao.vizinha.dataInicio) })
          }
          consequencias={[e('edicaoMesFechado')]}
          rotuloConfirmar={e('excluir')}
          processando={excluindo}
          justificativa={{ rotulo: e('motivoVigencia'), placeholder: e('motivoVigenciaPlaceholder') }}
          onConfirmar={excluir}
        />
      )}
    </div>
  );
}
