/**
 * Fase 7, C1 (Modelagem_Fase7.md, seção 5): Clientes, Elogios, Pesquisas e Taxas leem a empresa
 * do cadastro novo (`empresas`) e os produtos da view `empresas_produtos_derivados`, nunca do
 * cadastro antigo (`empresas_clientes`, `empresa_produtos`). O banco falso só grava as
 * consultas: confere a fonte, que é o que o banco em memória não confere (embutidos).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  criarSupabaseGravador,
  textoDasConsultas,
  type SupabaseGravador,
} from '@/test/fakes/supabaseGravador';

let gravador: SupabaseGravador;
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return gravador;
  },
}));

import { clientesService } from '../clientesService';
import {
  buscarPesquisaPorId,
  buscarPesquisas,
  buscarTodasPesquisas,
} from '../pesquisasSatisfacaoService';
import { ElogiosTemplateService } from '../elogiosTemplateService';
import { exportarPesquisasExcel } from '@/utils/pesquisasExportUtils';
import { buscarTaxaPorId, buscarTaxaVigente, buscarTaxas } from '../taxasClientesService';

/** Tabela antiga consultada ou embutida (`empresas_clientes(` / `empresa_produtos!x(`) */
const leCadastroAntigo = (g: SupabaseGravador) =>
  g.consultas.some(
    (c) =>
      ['empresas_clientes', 'empresa_produtos'].includes(c.tabela) ||
      /(^|[^\w])(empresas_clientes|empresa_produtos)(![\w]+)?\(/.test(
        (c.select ?? '').replace(/\s+/g, '')
      )
  );

beforeEach(() => {
  gravador = criarSupabaseGravador();
});

describe('Clientes lê a empresa do cadastro novo', () => {
  it('listar, obter e principal contato embutem empresas', async () => {
    await clientesService.listarClientes();
    await clientesService.obterClientePorId('c1');
    await clientesService.obterPrincipalContato('e1');

    expect(leCadastroAntigo(gravador)).toBe(false);
    const texto = textoDasConsultas(gravador);
    expect(texto).toContain('empresa:empresas(id,nome_completo,nome_abreviado,status)');
    expect(texto).toContain(
      'empresa:empresas(id,nome_completo,nome_abreviado,status,template_padrao,email_gestor)'
    );
  });

  it('ao criar, confere a empresa (existe e está ativa) em empresas', async () => {
    gravador.respostas.empresas = [{ id: 'e1', status: 'inativo' }];
    await expect(
      clientesService.criarCliente({
        nomeCompleto: 'Contato Teste',
        email: 'contato@exemplo.com',
        empresaId: 'e1',
        status: 'ativo',
        principalContato: false,
      } as any)
    ).rejects.toThrow('Não é possível associar cliente a empresa inativa');

    expect(gravador.consultas.map((c) => c.tabela)).toContain('empresas');
    expect(leCadastroAntigo(gravador)).toBe(false);
  });
});

describe('Pesquisas lê o nome abreviado do cadastro novo, no mesmo campo de antes', () => {
  it('as três buscas embutem empresas pela coluna empresa_id', async () => {
    gravador.respostas.pesquisas_satisfacao = [{ id: 'p1' }];
    await buscarTodasPesquisas();
    await buscarPesquisas();
    await buscarPesquisaPorId('p1');

    expect(leCadastroAntigo(gravador)).toBe(false);
    const selects = gravador.consultas
      .filter((c) => c.tabela === 'pesquisas_satisfacao')
      .map((c) => (c.select ?? '').replace(/\s+/g, ''));
    expect(selects).toHaveLength(3);
    selects.forEach((s) =>
      expect(s).toContain('empresas_clientes:empresas!empresa_id(nome_abreviado)')
    );
  });
});

describe('Elogios e exportação de Pesquisas: de-para de nomes pelo cadastro novo', () => {
  it('Elogios busca as empresas ativas em empresas', async () => {
    ElogiosTemplateService.clearEmpresasCache();
    await (ElogiosTemplateService as any).buscarEmpresas();
    expect(gravador.consultas.map((c) => c.tabela)).toEqual(['empresas']);
  });

  it('exportação de Pesquisas busca as empresas em empresas', async () => {
    await exportarPesquisasExcel([]);
    expect(gravador.consultas.map((c) => c.tabela)).toContain('empresas');
    expect(leCadastroAntigo(gravador)).toBe(false);
  });
});

describe('Taxas: empresa do cadastro novo e produtos da view derivada', () => {
  const TAXA = {
    id: 't1',
    cliente_id: 'e1',
    personalizado: false,
    tipo_produto: 'GALLERY',
    vigencia_inicio: '2026-01-01',
    vigencia_fim: null,
    cliente: { id: 'e1', nome_completo: 'EMPRESA UM SA', nome_abreviado: 'UM', tem_ams: true },
  };

  beforeEach(() => {
    gravador.respostas.taxas_clientes = [TAXA];
    gravador.respostas.empresas_produtos_derivados = [
      { empresa_id: 'e1', produto: 'FISCAL' },
      { empresa_id: 'e1', produto: 'GALLERY' },
      { empresa_id: 'e2', produto: 'COMEX' },
    ];
  });

  it('buscarTaxas e buscarTaxaPorId devolvem os produtos no mesmo lugar (cliente.produtos)', async () => {
    const [taxa] = await buscarTaxas();
    expect(taxa.cliente.produtos).toEqual([{ produto: 'FISCAL' }, { produto: 'GALLERY' }]);

    const porId = await buscarTaxaPorId('t1');
    expect(porId.cliente.produtos).toEqual([{ produto: 'FISCAL' }, { produto: 'GALLERY' }]);

    expect(leCadastroAntigo(gravador)).toBe(false);
    const texto = textoDasConsultas(gravador);
    expect(texto).toContain('cliente:empresas(id,nome_completo,nome_abreviado,tem_ams)');
    expect(texto).toContain('cliente:empresas(id,nome_completo,nome_abreviado)');
    expect(texto).toContain('empresas_produtos_derivados:empresa_id,produto');
  });

  it('buscarTaxaVigente embute empresas', async () => {
    await buscarTaxaVigente('e1', '2026-06-01');
    expect(leCadastroAntigo(gravador)).toBe(false);
    expect(textoDasConsultas(gravador)).toContain(
      'cliente:empresas(id,nome_completo,nome_abreviado)'
    );
  });
});
