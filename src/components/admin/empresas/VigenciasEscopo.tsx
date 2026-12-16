// Vigência de cada produto/módulo no escopo do banco: os períodos (sem início = desde o início do
// banco), encerrar o que está em aberto (último mês coberto e motivo; encerrar um módulo de
// produto inteiro divide o produto nos módulos que sobram) e abrir uma vigência nova depois do
// fim. Depois do último mês, o consumo vai para o próximo banco que cobre o item ou o padrão.
// Mês fechado não muda: o banco recusa.
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Square } from 'lucide-react';
import { Button } from '@/components/ds/Button';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';
import { Rotulo } from '@/components/ds/Formulario';
import { Select } from '@/components/ds/Select';
import { campo } from '@/components/ds/estilos';
import { deMes, mesTexto, paraMes } from '@/utils/bancosTela';
import type {
  BancoCadastro,
  EncerrarEscopoInput,
  NovaVigenciaEscopoInput,
  VigenciaEscopoCadastro,
} from '@/types/bancosHorasCadastro';
import type { Catalogo } from '@/types/catalogo';

/** Dia 1 do mês seguinte ("2025-12-01" → "2026-01-01") */
function mesSeguinte(data: string): string {
  const ano = Number(data.slice(0, 4));
  const mes = Number(data.slice(5, 7));
  return mes === 12 ? `${ano + 1}-01-01` : `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
}

const PRODUTO_INTEIRO = '';

export function VigenciasEscopo({
  banco,
  catalogo,
  onEncerrar,
  onNovaVigencia,
}: {
  banco: Pick<BancoCadastro, 'id' | 'inicioVigencia' | 'vigenciasEscopo'>;
  catalogo: Catalogo;
  onEncerrar: (input: EncerrarEscopoInput) => Promise<void>;
  onNovaVigencia: (input: NovaVigenciaEscopoInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const e = (chave: string, valores?: Record<string, unknown>) =>
    t(`empresasCadastro.edicaoBanco.${chave}`, valores);
  const id = useId();
  const [encerrando, setEncerrando] = useState<VigenciaEscopoCadastro | null>(null);
  const [reabrindo, setReabrindo] = useState<VigenciaEscopoCadastro | null>(null);
  const [form, setForm] = useState({ qual: PRODUTO_INTEIRO, mes: '' });
  const [processando, setProcessando] = useState(false);

  const nomeProduto = (produtoId: string) =>
    catalogo.produtos.find((p) => p.id === produtoId)?.nome ?? produtoId;
  const modulo = (moduloId: string) => catalogo.modulos.find((m) => m.id === moduloId);
  const nomeItem = (v: VigenciaEscopoCadastro) =>
    `${nomeProduto(v.produtoId)} · ${v.moduloId ? (modulo(v.moduloId)?.nome ?? v.moduloId) : e('todosModulos')}`;
  const modulosAtivos = (produtoId: string) =>
    catalogo.modulos
      .filter((m) => m.produtoId === produtoId && m.ativo)
      .sort((a, b) => a.ordem - b.ordem);
  const inicioDe = (v: VigenciaEscopoCadastro) => v.inicio ?? banco.inicioVigencia;

  const lista = [...banco.vigenciasEscopo].sort(
    (a, b) =>
      nomeProduto(a.produtoId).localeCompare(nomeProduto(b.produtoId)) ||
      (a.moduloId === null ? -1 : 0) - (b.moduloId === null ? -1 : 0) ||
      (modulo(a.moduloId ?? '')?.ordem ?? 0) - (modulo(b.moduloId ?? '')?.ordem ?? 0) ||
      inicioDe(a).localeCompare(inicioDe(b))
  );
  const abertos = banco.vigenciasEscopo.filter((v) => v.fim === null);
  // Reabre só o último período do item, e só se nada do item está em aberto no banco
  const reabre = (v: VigenciaEscopoCadastro) =>
    v.fim !== null &&
    !banco.vigenciasEscopo.some(
      (o) =>
        o.produtoId === v.produtoId && o.moduloId === v.moduloId && o.fim !== null && o.fim > v.fim!
    ) &&
    !abertos.some(
      (o) =>
        o.produtoId === v.produtoId &&
        (v.moduloId === null || o.moduloId === null || o.moduloId === v.moduloId)
    );

  const abrirEncerrar = (v: VigenciaEscopoCadastro) => {
    setForm({ qual: PRODUTO_INTEIRO, mes: '' });
    setEncerrando(v);
  };
  const abrirReabrir = (v: VigenciaEscopoCadastro) => {
    setForm({ qual: PRODUTO_INTEIRO, mes: '' });
    setReabrindo(v);
  };

  const executar = async (acao: () => Promise<void>, fechar: () => void) => {
    setProcessando(true);
    try {
      await acao();
      fechar();
    } finally {
      setProcessando(false);
    }
  };

  const minimoEncerrar = encerrando ? paraMes(inicioDe(encerrando)) : '';
  const minimoReabrir = reabrindo?.fim ? paraMes(mesSeguinte(reabrindo.fim)) : '';
  const opcoesModulo =
    encerrando && encerrando.moduloId === null ? modulosAtivos(encerrando.produtoId) : [];

  return (
    <div>
      <Rotulo>{e('vigenciasEscopo')}</Rotulo>
      <ol
        aria-label={e('vigenciasEscopo')}
        className="divide-y divide-ds-border rounded-lg border border-ds-border"
      >
        {lista.map((v) => (
          <li key={v.id} className="flex items-start justify-between gap-2 px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm">
                <span className="font-medium">{nomeItem(v)}</span>
                <span className="text-ds-fg-muted">
                  {' · '}
                  {v.fim
                    ? e('ate', { inicio: mesTexto(inicioDe(v)), fim: mesTexto(v.fim) })
                    : e('emDiante', { inicio: mesTexto(inicioDe(v)) })}
                </span>
              </p>
              {v.fim && v.motivo && <p className="mt-0.5 text-xs text-ds-fg-muted">{v.motivo}</p>}
            </div>
            {v.fim === null ? (
              <Button
                tamanho="sm"
                variante="fantasma"
                aria-label={e('encerrarItem', { item: nomeItem(v) })}
                onClick={() => abrirEncerrar(v)}
              >
                <Square /> {e('encerrar')}
              </Button>
            ) : (
              reabre(v) && (
                <Button
                  tamanho="sm"
                  variante="fantasma"
                  aria-label={e('reabrirItem', { item: nomeItem(v) })}
                  onClick={() => abrirReabrir(v)}
                >
                  <Plus /> {e('novaVigenciaItem')}
                </Button>
              )
            )}
          </li>
        ))}
      </ol>

      {encerrando && (
        <ConfirmDialog
          aberto
          onOpenChange={(aberto) => !aberto && setEncerrando(null)}
          titulo={e('encerrarTitulo', { item: nomeItem(encerrando) })}
          descricao={e('encerrarDescricao')}
          consequencias={[e('escopoMesFechado')]}
          rotuloConfirmar={e('encerrar')}
          confirmarDesabilitado={!form.mes || form.mes < minimoEncerrar}
          processando={processando}
          justificativa={{
            rotulo: e('motivoEncerrar'),
            placeholder: e('motivoEncerrarPlaceholder'),
          }}
          onConfirmar={(motivo) =>
            executar(
              () =>
                onEncerrar({
                  bancoId: banco.id,
                  produtoId: encerrando.produtoId,
                  moduloId: encerrando.moduloId ?? (form.qual || null),
                  ultimoMes: deMes(form.mes)!,
                  motivo: motivo ?? '',
                }),
              () => setEncerrando(null)
            )
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {opcoesModulo.length > 0 && (
              <div>
                <Rotulo htmlFor={`${id}-qual`}>{e('encerrarQual')}</Rotulo>
                <Select
                  id={`${id}-qual`}
                  value={form.qual}
                  onChange={(ev) => setForm((f) => ({ ...f, qual: ev.target.value }))}
                  className="w-full"
                >
                  <option value={PRODUTO_INTEIRO}>{e('produtoInteiro')}</option>
                  {opcoesModulo.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div>
              <Rotulo obrigatorio htmlFor={`${id}-ultimo`}>
                {e('ultimoMes')}
              </Rotulo>
              <input
                id={`${id}-ultimo`}
                type="month"
                value={form.mes}
                min={minimoEncerrar}
                onChange={(ev) => setForm((f) => ({ ...f, mes: ev.target.value }))}
                className={campo}
              />
            </div>
          </div>
        </ConfirmDialog>
      )}

      {reabrindo && (
        <ConfirmDialog
          aberto
          onOpenChange={(aberto) => !aberto && setReabrindo(null)}
          titulo={e('reabrirTitulo', { item: nomeItem(reabrindo) })}
          descricao={e('reabrirDescricao', { fim: mesTexto(reabrindo.fim) })}
          consequencias={[e('escopoMesFechado')]}
          rotuloConfirmar={e('registrar')}
          confirmarDesabilitado={!form.mes || form.mes < minimoReabrir}
          processando={processando}
          onConfirmar={() =>
            executar(
              () =>
                onNovaVigencia({
                  bancoId: banco.id,
                  produtoId: reabrindo.produtoId,
                  moduloId: reabrindo.moduloId,
                  desde: deMes(form.mes)!,
                }),
              () => setReabrindo(null)
            )
          }
        >
          <div>
            <Rotulo obrigatorio htmlFor={`${id}-desde`}>
              {e('aPartirDe')}
            </Rotulo>
            <input
              id={`${id}-desde`}
              type="month"
              value={form.mes}
              min={minimoReabrir}
              onChange={(ev) => setForm((f) => ({ ...f, mes: ev.target.value }))}
              className={campo}
            />
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
