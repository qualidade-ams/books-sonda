/**
 * Fase 6 (B4): a tela Empresas passa a editar o cadastro. O service só monta a chamada das
 * funções do banco (salvar_empresa, alterar_status_empresa, conferir_sincronizacao_empresas),
 * valida o que dá para validar antes e traduz os erros conhecidos.
 */
import { describe, it, expect } from 'vitest';
import { criarSupabaseEmMemoria } from '@/test/fakes/supabaseEmMemoria';
import { ErroTraduzivel } from '@/errors/erroTraduzivel';
import { EmpresasService } from '../empresasService';

function servico(rpcs: Record<string, (args: any) => any> = {}) {
  const fake = criarSupabaseEmMemoria({}, rpcs);
  return { fake, s: new EmpresasService(fake as any) };
}

function comErroNoRpc(erro: { message: string; code?: string }) {
  const fake = criarSupabaseEmMemoria({});
  fake.rpc = async (nome, args) => {
    fake.chamadasRpc.push({ nome, args });
    return { data: null, error: erro };
  };
  return { fake, s: new EmpresasService(fake as any) };
}

describe('EmpresasService.salvarEmpresa', () => {
  it('cria a empresa: manda só os campos informados, com os nomes do banco', async () => {
    const { fake, s } = servico({ salvar_empresa: () => 'nova-id' });
    const id = await s.salvarEmpresa(null, {
      dados: {
        nomeCompleto: 'Empresa Nova Ltda',
        nomeAbreviado: 'Nova',
        emailCs: 'CS@Exemplo.com',
        vigenciaInicio: '2026-02-01',
        tipoCobranca: 'ticket',
        taxaGallery: false,
        taxaFiscal: true,
      },
      solucoes: [{ codigo: 'COMEX', contratada: true }],
      grupos: ['g1', 'g2'],
    });

    expect(id).toBe('nova-id');
    expect(fake.chamadasRpc).toEqual([
      {
        nome: 'salvar_empresa',
        args: {
          p_empresa_id: null,
          p_dados: {
            nome_completo: 'Empresa Nova Ltda',
            nome_abreviado: 'Nova',
            email_gestor: 'CS@Exemplo.com',
            vigencia_inicio: '2026-02-01',
            tipo_cobranca: 'ticket',
            taxa_gallery: false,
            taxa_fiscal: true,
          },
          p_solucoes: [{ codigo: 'COMEX', contratada: true }],
          p_grupos: ['g1', 'g2'],
        },
      },
    ]);
  });

  it('edita: campo vazio vai como nulo, e soluções e grupos ausentes vão nulos (não mexe)', async () => {
    const { fake, s } = servico({ salvar_empresa: () => 'e1' });
    await s.salvarEmpresa('e1', {
      dados: {
        observacao: '',
        grupoEmpresarial: null,
        tipoBook: 'qualidade',
        templatePadrao: 'portugues',
        linkSharepoint: 'https://exemplo.com',
        bookPersonalizado: true,
        bookAnexo: false,
        consolidadoraId: 'e2',
        metaSlaPercentual: 95,
        quantidadeMinimaChamadosSla: 10,
        emailComercial: 'com@exemplo.com',
        emailTm: null,
        vigenciaFim: null,
      },
    });

    expect(fake.chamadasRpc[0].args).toEqual({
      p_empresa_id: 'e1',
      p_dados: {
        observacao: null,
        grupo_empresarial: null,
        tipo_book: 'qualidade',
        template_padrao: 'portugues',
        link_sharepoint: 'https://exemplo.com',
        book_personalizado: true,
        book_anexo: false,
        empresa_consolidadora_id: 'e2',
        meta_sla_percentual: 95,
        quantidade_minima_chamados_sla: 10,
        email_comercial: 'com@exemplo.com',
        email_tm: null,
        vigencia_fim: null,
      },
      p_solucoes: null,
      p_grupos: null,
    });
  });

  it('soluções: AMS, projeto e cancelamento com os nomes do banco', async () => {
    const { fake, s } = servico({ salvar_empresa: () => 'e1' });
    await s.salvarEmpresa('e1', {
      dados: {},
      solucoes: [
        {
          codigo: 'COMEX',
          contratada: true,
          temAms: false,
          emProjeto: true,
          justificativaProjeto: 'Implantação',
        },
        { codigo: 'FISCAIS', contratada: false, motivoCancelamento: 'Fim do contrato' },
      ],
    });
    expect(fake.chamadasRpc[0].args.p_solucoes).toEqual([
      {
        codigo: 'COMEX',
        contratada: true,
        tem_ams: false,
        em_projeto: true,
        justificativa_projeto: 'Implantação',
      },
      { codigo: 'FISCAIS', contratada: false, motivo_cancelamento: 'Fim do contrato' },
    ]);
  });

  it.each([
    ['nomeCompleto', 'erros.empresas.nomeCompletoVazio'],
    ['nomeAbreviado', 'erros.empresas.nomeAbreviadoVazio'],
    ['emailCs', 'erros.empresas.emailCsVazio'],
  ])('nova empresa sem %s é recusada antes de chamar o banco', async (campo, chave) => {
    const { fake, s } = servico({ salvar_empresa: () => 'x' });
    const dados = { nomeCompleto: 'A', nomeAbreviado: 'B', emailCs: 'c@d.com', [campo]: '  ' };
    await expect(s.salvarEmpresa(null, { dados })).rejects.toMatchObject({ chave });
    expect(fake.chamadasRpc).toEqual([]);
  });

  it('na edição, obrigatório só é conferido quando o campo vem', async () => {
    const { s } = servico({ salvar_empresa: () => 'e1' });
    await expect(s.salvarEmpresa('e1', { dados: { observacao: 'x' } })).resolves.toBe('e1');
    await expect(s.salvarEmpresa('e1', { dados: { emailCs: '' } })).rejects.toMatchObject({
      chave: 'erros.empresas.emailCsVazio',
    });
  });

  it('observação acima de 500 caracteres é recusada', async () => {
    const { s } = servico({ salvar_empresa: () => 'e1' });
    await expect(
      s.salvarEmpresa('e1', { dados: { observacao: 'x'.repeat(501) } })
    ).rejects.toMatchObject({ chave: 'erros.empresas.observacaoLonga', valores: { limite: 500 } });
  });

  it('cancelar solução exige motivo', async () => {
    const { s } = servico({ salvar_empresa: () => 'e1' });
    await expect(
      s.salvarEmpresa('e1', { dados: {}, solucoes: [{ codigo: 'COMEX', contratada: false }] })
    ).rejects.toMatchObject({
      chave: 'erros.empresas.motivoCancelamentoVazio',
      valores: { solucao: 'COMEX' },
    });
  });

  it('projeto exige justificativa', async () => {
    const { s } = servico({ salvar_empresa: () => 'e1' });
    await expect(
      s.salvarEmpresa('e1', {
        dados: {},
        solucoes: [
          { codigo: 'FISCAIS', contratada: true, emProjeto: true, justificativaProjeto: ' ' },
        ],
      })
    ).rejects.toMatchObject({ chave: 'erros.empresas.justificativaVazia' });
  });

  it.each([
    [
      'Já existe uma empresa com o nome completo "EMPRESA ALFA".',
      'erros.empresas.nomeCompletoRepetido',
    ],
    ['Já existe uma empresa com o nome abreviado "ALFA".', 'erros.empresas.nomeAbreviadoRepetido'],
  ])('nome repetido vira erro traduzível com o nome: %s', async (message, chave) => {
    const { s } = comErroNoRpc({ message, code: '23505' });
    const erro = await s.salvarEmpresa('e1', { dados: { nomeCompleto: 'x' } }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroTraduzivel);
    expect(erro).toMatchObject({ chave, valores: { nome: message.match(/"(.*)"/)![1] } });
  });

  it('outros erros do banco saem como falha ao salvar a empresa, com o detalhe', async () => {
    const { s } = comErroNoRpc({
      message:
        'O banco "Principal" começa em 01/2026, antes do novo início da vigência do contrato (01/03/2026).',
      code: '23514',
    });
    await expect(
      s.salvarEmpresa('e1', { dados: { vigenciaInicio: '2026-03-01' } })
    ).rejects.toMatchObject({
      chave: 'erros.falhas.salvarAEmpresa',
      message: expect.stringContaining('O banco "Principal" começa em 01/2026'),
    });
  });
});

describe('EmpresasService.alterarStatus', () => {
  it('inativa com a justificativa', async () => {
    const { fake, s } = servico({ alterar_status_empresa: () => null });
    await s.alterarStatus('e1', 'inativo', ' Contrato encerrado ');
    expect(fake.chamadasRpc).toEqual([
      {
        nome: 'alterar_status_empresa',
        args: { p_empresa_id: 'e1', p_status: 'inativo', p_justificativa: 'Contrato encerrado' },
      },
    ]);
  });

  it('reativa sem justificativa', async () => {
    const { fake, s } = servico({ alterar_status_empresa: () => null });
    await s.alterarStatus('e1', 'ativo', '');
    expect(fake.chamadasRpc[0].args).toEqual({
      p_empresa_id: 'e1',
      p_status: 'ativo',
      p_justificativa: null,
    });
  });

  it('inativar sem justificativa é recusado antes de chamar o banco', async () => {
    const { fake, s } = servico({ alterar_status_empresa: () => null });
    await expect(s.alterarStatus('e1', 'inativo', '  ')).rejects.toMatchObject({
      chave: 'erros.empresas.justificativaInativacao',
    });
    expect(fake.chamadasRpc).toEqual([]);
  });

  it('erro do banco sai como falha ao alterar o status', async () => {
    const { s } = comErroNoRpc({ message: 'Sem permissão para editar empresas.', code: '42501' });
    await expect(s.alterarStatus('e1', 'ativo', null)).rejects.toMatchObject({
      chave: 'erros.falhas.alterarOStatusDaEmpresa',
    });
  });
});

describe('EmpresasService.importar (planilha)', () => {
  const nova = {
    empresaId: null,
    nome: 'NOVA',
    input: {
      dados: { nomeCompleto: 'NOVA LTDA', nomeAbreviado: 'NOVA', emailCs: 'cs@exemplo.com' },
      solucoes: [{ codigo: 'COMEX', contratada: true }],
    },
  };
  const alfa = { empresaId: 'e1', nome: 'ALFA', input: { dados: { observacao: 'x' } } };

  it('grava cada empresa pelo salvar_empresa, na ordem da planilha', async () => {
    const { fake, s } = servico({ salvar_empresa: ({ p_empresa_id }) => p_empresa_id ?? 'n1' });
    await s.importar([nova, alfa]);
    expect(fake.chamadasRpc.map((c) => c.args.p_empresa_id)).toEqual([null, 'e1']);
    expect(fake.chamadasRpc[0].args.p_dados).toMatchObject({ nome_abreviado: 'NOVA' });
  });

  it('para no primeiro erro e diz de qual empresa (as anteriores ficam gravadas)', async () => {
    const { fake, s } = comErroNoRpc({ message: 'Sem permissão para editar empresas.' });
    const erro = await s.importar([alfa, nova]).catch((e) => e);
    expect(erro).toMatchObject({ chave: 'erros.daLinha', valores: { linha: 'ALFA' } });
    expect(fake.chamadasRpc).toHaveLength(1);
  });
});

describe('EmpresasService.conferirSincronizacao', () => {
  it('devolve as divergências entre o cadastro novo e o atual', async () => {
    const { s } = servico({
      conferir_sincronizacao_empresas: () => [
        {
          empresa_id: 'e1',
          nome_abreviado: 'ALFA',
          campo: 'email_gestor',
          valor_novo: 'cs@exemplo.com',
          valor_atual: 'outro@exemplo.com',
        },
      ],
    });
    await expect(s.conferirSincronizacao()).resolves.toEqual([
      {
        empresaId: 'e1',
        nomeAbreviado: 'ALFA',
        campo: 'email_gestor',
        valorNovo: 'cs@exemplo.com',
        valorAtual: 'outro@exemplo.com',
      },
    ]);
  });

  it('erro do banco sai como falha ao conferir a sincronização', async () => {
    const { s } = comErroNoRpc({ message: 'sem rede' });
    await expect(s.conferirSincronizacao()).rejects.toMatchObject({
      chave: 'erros.falhas.conferirASincronizacao',
    });
  });
});
