// Aba Contatos do detalhe da empresa, só leitura: os contatos continuam sendo mantidos na tela
// Cadastro de Clientes (Fase 6, P5), para onde o atalho leva.
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Star } from 'lucide-react';
import { Card } from '@/components/ds/Card';
import { DataTable, type ColunaTabela } from '@/components/ds/DataTable';
import { StatusBadge } from '@/components/ds/StatusBadge';
import type { Contato } from '@/types/empresas';

const CADASTRO_DE_CLIENTES = '/admin/clientes';

export function AbaContatos({
  contatos,
  podeEditar,
}: {
  contatos: Contato[];
  podeEditar: boolean;
}) {
  const { t } = useTranslation();
  const c = (chave: string) => t(`empresasCadastro.contatos.${chave}`);
  const colunas: ColunaTabela<Contato>[] = [
    {
      id: 'contato',
      cabecalho: c('colunaContato'),
      mobile: 'titulo',
      celula: (x) => (
        <div className="flex items-center gap-2">
          {x.principal && (
            <Star
              className="h-4 w-4 shrink-0 fill-[#00D4E8] text-[#00D4E8]"
              aria-label={c('principal')}
            />
          )}
          <div className="min-w-0">
            <p className="font-medium">{x.nome}</p>
            <p className="text-xs text-ds-fg-muted">{x.email}</p>
          </div>
        </div>
      ),
    },
    { id: 'recebe', cabecalho: c('colunaRecebe'), celula: (x) => x.finalidade },
    {
      id: 'situacao',
      cabecalho: c('colunaSituacao'),
      celula: (x) =>
        x.ativo ? (
          <StatusBadge tom="success">{t('fase3Comum.ativo')}</StatusBadge>
        ) : (
          <StatusBadge tom="neutral">{t('fase3Comum.inativo')}</StatusBadge>
        ),
    },
  ];
  return (
    <Card
      semPadding
      titulo={c('titulo')}
      acoes={
        podeEditar ? (
          <Link
            to={CADASTRO_DE_CLIENTES}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-ds-fg-accent transition hover:bg-ds-accent-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
          >
            <ExternalLink className="h-3.5 w-3.5" /> {c('editarEmClientes')}
          </Link>
        ) : undefined
      }
    >
      <DataTable
        rotulo={c('titulo')}
        colunas={colunas}
        linhas={contatos}
        chaveLinha={(x) => x.id}
        vazio={<p className="px-4 py-6 text-sm text-ds-fg-muted md:px-5">{c('nenhum')}</p>}
      />
    </Card>
  );
}
