// Edição do Book e do tipo de cobrança da empresa (Fase 6, Modelagem_Fase6.md, seção 4 e P4).
// Sem AMS em nenhuma solução não há Book (RE-14); fora de Qualidade não há personalização.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Callout } from '@/components/ds/Callout';
import { Select } from '@/components/ds/Select';
import {
  Ajuda,
  CampoNumero,
  CampoTexto,
  Escolha,
  Interruptor,
  Rotulo,
  Secao,
  TelaEdicao,
} from '@/components/ds/Formulario';
import type {
  BookEmpresa,
  DadosEmpresaInput,
  EmpresaDetalhe,
  TipoCobranca,
} from '@/types/empresas';

const COBRANCAS: TipoCobranca[] = ['banco_horas', 'ticket', 'outros'];
const TIPOS_BOOK: BookEmpresa['tipoBook'][] = ['nao_tem_book', 'qualidade', 'outros'];
const LINK = /^https?:\/\/\S+$/;

const numero = (v: string) => (v.trim() === '' ? null : Number(v));

export function EdicaoBook({
  empresa,
  templates,
  consolidadoras,
  onFechar,
  onSalvar,
}: {
  empresa: Pick<EmpresaDetalhe, 'id' | 'nomeAbreviado' | 'tipoCobranca' | 'solucoes' | 'book'>;
  templates: { valor: string; rotulo: string }[];
  /** Empresas ativas que podem consolidar (a própria fica de fora) */
  consolidadoras: { id: string; nomeAbreviado: string }[];
  onFechar: () => void;
  /** O erro já é avisado pelo hook: aqui a tela só continua aberta */
  onSalvar: (dados: DadosEmpresaInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const b = (chave: string) => t(`empresasCadastro.book.${chave}`);
  const e = (chave: string) => t(`empresasCadastro.edicaoBook.${chave}`);
  const temAms = empresa.solucoes.some((s) => s.temAms);

  const [cobranca, setCobranca] = useState<TipoCobranca>(empresa.tipoCobranca);
  const [book, setBook] = useState<BookEmpresa>(empresa.book);
  const [meta, setMeta] = useState(String(empresa.book.metaSlaPercentual ?? ''));
  const [minimo, setMinimo] = useState(String(empresa.book.quantidadeMinimaChamadosSla ?? ''));
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const mudar = (m: Partial<BookEmpresa>) => setBook((x) => ({ ...x, ...m }));

  const temBook = book.tipoBook !== 'nao_tem_book';
  const qualidade = book.tipoBook === 'qualidade';
  const erros = {
    template: temBook && !book.templatePadrao ? e('templateVazio') : null,
    sharepoint:
      temBook && !LINK.test((book.linkSharepoint ?? '').trim()) ? e('sharepointInvalido') : null,
    meta: meta !== '' && (Number(meta) < 0 || Number(meta) > 100) ? e('metaInvalida') : null,
  };
  const valido = Object.values(erros).every((x) => !x);
  const erro = (k: keyof typeof erros) => (tentou ? erros[k] : null);

  const salvar = async () => {
    setTentou(true);
    if (!valido) return;
    setSalvando(true);
    try {
      // Sem Book, template e SharePoint ficam vazios; fora de Qualidade, sem personalização
      await onSalvar({
        tipoCobranca: cobranca,
        tipoBook: book.tipoBook,
        templatePadrao: temBook ? book.templatePadrao : null,
        linkSharepoint: temBook ? (book.linkSharepoint ?? '').trim() : null,
        bookPersonalizado: qualidade && book.bookPersonalizado,
        bookAnexo: qualidade && book.bookAnexo,
        consolidadoraId: qualidade ? (book.consolidadora?.id ?? null) : null,
        metaSlaPercentual: numero(meta),
        quantidadeMinimaChamadosSla: numero(minimo),
      });
    } catch {
      // O hook já avisou; a tela continua aberta para corrigir
    } finally {
      setSalvando(false);
    }
  };

  return (
    <TelaEdicao
      voltarPara={empresa.nomeAbreviado}
      titulo={e('titulo')}
      podeSalvar={!salvando && (!tentou || valido)}
      onFechar={onFechar}
      onSalvar={temAms ? salvar : undefined}
    >
      {!temAms ? (
        <div className="px-4 py-5 md:px-6">
          <Callout tom="info">{e('semAms')}</Callout>
        </div>
      ) : (
        <>
          <Secao titulo={e('secaoCobranca')}>
            <div>
              <Rotulo>{b('tipoCobranca')}</Rotulo>
              <Escolha<TipoCobranca>
                rotulo={b('tipoCobranca')}
                opcoes={COBRANCAS.map((valor) => ({ valor, rotulo: b(`cobranca.${valor}`) }))}
                valor={cobranca}
                onChange={setCobranca}
              />
              <Ajuda>{e('cobrancaAjuda')}</Ajuda>
            </div>
          </Secao>

          <Secao titulo={b('titulo')}>
            <div>
              <Rotulo>{b('tipoBook')}</Rotulo>
              <Escolha<BookEmpresa['tipoBook']>
                rotulo={b('tipoBook')}
                opcoes={TIPOS_BOOK.map((valor) => ({ valor, rotulo: b(`tipo.${valor}`) }))}
                valor={book.tipoBook}
                onChange={(tipoBook) => mudar({ tipoBook })}
              />
            </div>
            {temBook && (
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Rotulo obrigatorio>{b('templatePadrao')}</Rotulo>
                  <Select
                    value={book.templatePadrao ?? ''}
                    aria-label={b('templatePadrao')}
                    onChange={(ev) => mudar({ templatePadrao: ev.target.value || null })}
                  >
                    <option value="">{e('escolha')}</option>
                    {templates.map((x) => (
                      <option key={x.valor} value={x.valor}>
                        {x.rotulo}
                      </option>
                    ))}
                  </Select>
                  {erro('template') && (
                    <p className="mt-1.5 text-xs text-ds-danger-fg">{erro('template')}</p>
                  )}
                </div>
                <CampoTexto
                  id="link-sharepoint"
                  rotulo={b('linkSharepoint')}
                  obrigatorio
                  tipo="url"
                  valor={book.linkSharepoint ?? ''}
                  onChange={(v) => mudar({ linkSharepoint: v })}
                  erro={erro('sharepoint')}
                />
              </div>
            )}
            {qualidade && (
              <div className="space-y-4 rounded-lg border border-ds-border p-4">
                <Interruptor
                  rotulo={b('personalizado')}
                  descricao={e('personalizadoDescricao')}
                  ligado={book.bookPersonalizado}
                  onChange={(v) => mudar({ bookPersonalizado: v })}
                />
                <Interruptor
                  rotulo={b('anexo')}
                  descricao={e('anexoDescricao')}
                  ligado={book.bookAnexo}
                  onChange={(v) => mudar({ bookAnexo: v })}
                />
                <div>
                  <Rotulo>{b('consolidadora')}</Rotulo>
                  <Select
                    value={book.consolidadora?.id ?? ''}
                    aria-label={b('consolidadora')}
                    onChange={(ev) => {
                      const c = consolidadoras.find((x) => x.id === ev.target.value);
                      mudar({
                        consolidadora: c ? { id: c.id, nomeAbreviado: c.nomeAbreviado } : null,
                      });
                    }}
                  >
                    <option value="">{e('nenhuma')}</option>
                    {consolidadoras
                      .filter((x) => x.id !== empresa.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.nomeAbreviado}
                        </option>
                      ))}
                  </Select>
                  <Ajuda>{e('consolidadoraAjuda')}</Ajuda>
                </div>
              </div>
            )}
          </Secao>

          <Secao titulo={e('secaoSla')}>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Rotulo htmlFor="meta-sla">{e('metaSla')}</Rotulo>
                <CampoNumero
                  id="meta-sla"
                  valor={meta}
                  onChange={setMeta}
                  min={0}
                  max={100}
                  invalido={!!erro('meta')}
                />
                {erro('meta') && <p className="mt-1.5 text-xs text-ds-danger-fg">{erro('meta')}</p>}
              </div>
              <div>
                <Rotulo htmlFor="minimo-sla">{e('minimoSla')}</Rotulo>
                <CampoNumero id="minimo-sla" valor={minimo} onChange={setMinimo} min={0} />
              </div>
            </div>
          </Secao>
        </>
      )}
    </TelaEdicao>
  );
}
