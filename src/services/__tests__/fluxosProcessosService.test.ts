import { describe, it, expect, vi } from 'vitest';
import { criarSupabaseEmMemoria } from '@/test/fakes/supabaseEmMemoria';
import { FluxosProcessosService } from '../fluxosProcessosService';

const U1 = 'usuario-1';

function tabelas() {
  return {
    processos_grupos: [
      { id: 'g-folha-b', pai_id: 'g-raiz', nome: 'B', ordem: 1 },
      { id: 'g-raiz', pai_id: null, nome: 'Raiz', ordem: 0 },
      { id: 'g-folha-a', pai_id: 'g-raiz', nome: 'A', ordem: 0 },
    ],
    processos_cargos: [
      { id: 'c-2', nome: 'Coordenador' },
      { id: 'c-1', nome: 'Analista' },
    ],
    processos: [
      {
        id: 'p-2',
        grupo_id: 'g-folha-a',
        codigo: null,
        nome: 'Sem código',
        ordem: 1,
        dono_cargo_id: null,
        status: 'publicado',
        versao: '1.0',
        objetivo: '',
        escopo: '',
        gatilho: '',
        indicadores: [],
        regras: [],
        updated_at: '2026-11-03T12:00:00+00:00',
        updated_by: null,
        fluxo: { nodes: [], edges: [] },
        mapa_mental: null,
      },
      {
        id: 'p-1',
        grupo_id: 'g-folha-a',
        codigo: '1.1',
        nome: 'Atendimento',
        ordem: 0,
        dono_cargo_id: 'c-2',
        status: 'rascunho',
        versao: '0.1',
        objetivo: 'Atender',
        escopo: 'Tudo',
        gatilho: 'Chamado',
        indicadores: ['SLA'],
        regras: ['Regra 1'],
        updated_at: '2026-12-01T10:00:00.123456+00:00',
        updated_by: U1,
        fluxo: {
          nodes: [
            { id: 't1', type: 'tarefa', position: { x: 0, y: 0 }, data: { rotulo: 'Etapa' } },
          ],
          edges: [],
        },
        mapa_mental: { id: 'raiz', rotulo: 'Atendimento', filhos: [] },
      },
    ],
    processos_versoes: [
      {
        processo_id: 'p-1',
        versao: '0.1',
        status: 'rascunho',
        observacao: 'Processo criado',
        autor_id: U1,
        data: '2026-12-01T09:00:00+00:00',
      },
      {
        processo_id: 'p-2',
        versao: '1.0',
        status: 'publicado',
        observacao: 'Importado do site de processos ARPO',
        autor_id: null,
        data: '2026-11-03T12:00:00+00:00',
      },
    ],
    profiles: [{ id: U1, full_name: 'Usuário Um', email: 'um@teste.local' }],
  };
}

function cenario(rpcs: Record<string, (args: any) => any> = {}) {
  return criarSupabaseEmMemoria(tabelas(), { processo_mudar_status: () => null, ...rpcs });
}

describe('FluxosProcessosService.carregarEstrutura', () => {
  it('monta a árvore pela ordem, os cargos por nome e os processos pela ordem no grupo', async () => {
    const r = await new FluxosProcessosService(cenario() as any).carregarEstrutura();

    expect(r.grupos).toEqual([
      {
        id: 'g-raiz',
        nome: 'Raiz',
        filhos: [
          { id: 'g-folha-a', nome: 'A', filhos: [] },
          { id: 'g-folha-b', nome: 'B', filhos: [] },
        ],
      },
    ]);
    expect(r.cargos).toEqual([
      { id: 'c-1', nome: 'Analista' },
      { id: 'c-2', nome: 'Coordenador' },
    ]);
    expect(r.processos.map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(r.processos[0]).toEqual({
      id: 'p-1',
      codigo: '1.1',
      nome: 'Atendimento',
      grupoId: 'g-folha-a',
      status: 'rascunho',
      versao: '0.1',
      donoCargoId: 'c-2',
      objetivo: 'Atender',
      escopo: 'Tudo',
      gatilho: 'Chamado',
      indicadores: ['SLA'],
      regras: ['Regra 1'],
      atualizadoEm: '2026-12-01T10:00:00.123456+00:00',
      atualizadoPor: 'Usuário Um',
    });
  });

  it('processo sem código, sem dono e sem autor vira texto vazio e autor nulo', async () => {
    const r = await new FluxosProcessosService(cenario() as any).carregarEstrutura();
    const p = r.processos.find((x) => x.id === 'p-2')!;
    expect(p.codigo).toBe('');
    expect(p.donoCargoId).toBe('');
    expect(p.atualizadoPor).toBeNull();
  });

  it('erro do banco vira mensagem em português', async () => {
    const fake = cenario();
    const original = fake.from;
    fake.from = (tabela: string) =>
      tabela === 'processos'
        ? {
            select: () => ({
              order: () => ({
                order: () => Promise.resolve({ data: null, error: { message: 'sem acesso' } }),
              }),
            }),
          }
        : original(tabela);
    await expect(new FluxosProcessosService(fake as any).carregarEstrutura()).rejects.toThrow(
      'Falha ao carregar os processos: sem acesso'
    );
  });
});

describe('FluxosProcessosService.carregarDetalhe', () => {
  it('devolve fluxo, mapa, versões em ordem com o nome do autor e o updated_at', async () => {
    const d = await new FluxosProcessosService(cenario() as any).carregarDetalhe('p-1');
    expect(d.fluxo.nodes).toHaveLength(1);
    expect(d.mapaMental).toEqual({ id: 'raiz', rotulo: 'Atendimento', filhos: [] });
    expect(d.atualizadoEm).toBe('2026-12-01T10:00:00.123456+00:00');
    expect(d.versoes).toEqual([
      {
        versao: '0.1',
        status: 'rascunho',
        autor: 'Usuário Um',
        data: '2026-12-01T09:00:00+00:00',
        observacao: 'Processo criado',
      },
    ]);
  });

  it('versão sem autor (carga) aparece como Sistema', async () => {
    const d = await new FluxosProcessosService(cenario() as any).carregarDetalhe('p-2');
    expect(d.versoes[0].autor).toBe('Sistema');
    expect(d.mapaMental).toBeNull();
  });

  it('processo inexistente', async () => {
    await expect(
      new FluxosProcessosService(cenario() as any).carregarDetalhe('nao-existe')
    ).rejects.toThrow('Falha ao carregar o processo');
  });
});

describe('FluxosProcessosService.criar', () => {
  it('grava código e nome sem espaços nas pontas, o grupo e o dono, e devolve o id', async () => {
    const fake = cenario();
    const id = await new FluxosProcessosService(fake as any).criar({
      codigo: ' 2.10 ',
      nome: ' Novo processo ',
      grupoId: 'g-folha-b',
      donoCargoId: 'c-1',
    });
    const gravado = fake.tabelas.processos.find((p) => p.id === id)!;
    expect(gravado).toMatchObject({
      codigo: '2.10',
      nome: 'Novo processo',
      grupo_id: 'g-folha-b',
      dono_cargo_id: 'c-1',
    });
  });

  it('código que já existe vira aviso claro, sem o texto do banco', async () => {
    const fake = cenario();
    const original = fake.from;
    fake.from = (tabela: string) =>
      tabela === 'processos'
        ? ({
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: null,
                  error: {
                    code: '23505',
                    message: 'duplicate key value violates unique constraint "processos_codigo_uq"',
                  },
                }),
              }),
            }),
          } as any)
        : original(tabela);
    await expect(
      new FluxosProcessosService(fake as any).criar({
        codigo: 'RG',
        nome: 'Novo',
        grupoId: 'g-folha-a',
        donoCargoId: '',
      })
    ).rejects.toThrow('Já existe um processo com o código "RG". Use outro código.');
  });

  it('exige código e nome', async () => {
    const service = new FluxosProcessosService(cenario() as any);
    await expect(
      service.criar({ codigo: ' ', nome: 'X', grupoId: 'g-folha-a', donoCargoId: '' })
    ).rejects.toThrow('Informe o código e o nome do processo.');
    await expect(
      service.criar({ codigo: '1', nome: '', grupoId: 'g-folha-a', donoCargoId: '' })
    ).rejects.toThrow('Informe o código e o nome do processo.');
  });

  it('dono vazio grava nulo', async () => {
    const fake = cenario();
    const id = await new FluxosProcessosService(fake as any).criar({
      codigo: '9.9',
      nome: 'Sem dono',
      grupoId: 'g-folha-a',
      donoCargoId: '',
    });
    expect(fake.tabelas.processos.find((p) => p.id === id)!.dono_cargo_id).toBeNull();
  });
});

describe('FluxosProcessosService.salvar', () => {
  const entrada = {
    dados: {
      codigo: '1.1',
      nome: 'Atendimento N1',
      donoCargoId: '',
      objetivo: 'Novo objetivo',
      escopo: 'Tudo',
      gatilho: 'Chamado',
      indicadores: ['SLA'],
      regras: [],
    },
    fluxo: { nodes: [], edges: [] },
    mapaMental: null,
    atualizadoEmEsperado: '2026-12-01T10:00:00.123456+00:00',
  };

  it('grava dados, fluxo e mapa quando ninguém alterou antes', async () => {
    const fake = cenario();
    await new FluxosProcessosService(fake as any).salvar('p-1', entrada);
    expect(fake.tabelas.processos.find((p) => p.id === 'p-1')).toMatchObject({
      nome: 'Atendimento N1',
      objetivo: 'Novo objetivo',
      dono_cargo_id: null,
      regras: [],
      fluxo: { nodes: [], edges: [] },
      mapa_mental: null,
    });
  });

  it('recusa quando outra pessoa salvou depois da leitura', async () => {
    const fake = cenario();
    await expect(
      new FluxosProcessosService(fake as any).salvar('p-1', {
        ...entrada,
        atualizadoEmEsperado: '2026-12-01T08:00:00+00:00',
      })
    ).rejects.toThrow('Outra pessoa alterou este processo');
    expect(fake.tabelas.processos.find((p) => p.id === 'p-1')!.nome).toBe('Atendimento');
  });

  it('exige o nome', async () => {
    await expect(
      new FluxosProcessosService(cenario() as any).salvar('p-1', {
        ...entrada,
        dados: { ...entrada.dados, nome: ' ' },
      })
    ).rejects.toThrow('Informe o nome do processo.');
  });
});

describe('FluxosProcessosService.mudarStatus', () => {
  it('chama processo_mudar_status com a ação e a observação', async () => {
    const fake = cenario();
    await new FluxosProcessosService(fake as any).mudarStatus('p-1', 'enviar_revisao');
    await new FluxosProcessosService(fake as any).mudarStatus('p-1', 'devolver', 'Faltou o RACI');
    expect(fake.chamadasRpc).toEqual([
      {
        nome: 'processo_mudar_status',
        args: { p_processo_id: 'p-1', p_acao: 'enviar_revisao', p_observacao: null },
      },
      {
        nome: 'processo_mudar_status',
        args: { p_processo_id: 'p-1', p_acao: 'devolver', p_observacao: 'Faltou o RACI' },
      },
    ]);
  });

  it('erro da função vira mensagem em português', async () => {
    const fake = cenario();
    fake.rpc = async () => ({
      data: null,
      error: { message: 'Sem permissão para alterar o status do processo.' },
    });
    await expect(
      new FluxosProcessosService(fake as any).mudarStatus('p-1', 'publicar')
    ).rejects.toThrow(
      'Falha ao mudar o status do processo: Sem permissão para alterar o status do processo.'
    );
  });
});

describe('FluxosProcessosService.mover', () => {
  it('chama processo_mover com o processo e a pasta de destino', async () => {
    const fake = cenario({ processo_mover: () => null });
    await new FluxosProcessosService(fake as any).mover('p-1', 'g-2');
    expect(fake.chamadasRpc).toEqual([
      { nome: 'processo_mover', args: { p_processo_id: 'p-1', p_grupo_id: 'g-2' } },
    ]);
  });

  it('erro da função vira mensagem em português', async () => {
    const fake = cenario();
    fake.rpc = async () => ({ data: null, error: { message: 'Pasta não encontrada.' } });
    await expect(new FluxosProcessosService(fake as any).mover('p-1', 'g-x')).rejects.toThrow(
      'Falha ao mover o processo: Pasta não encontrada.'
    );
  });
});

describe('FluxosProcessosService ordem e nome das pastas', () => {
  it('reordenar chama processos_reordenar com a pasta e a lista na nova ordem', async () => {
    const fake = cenario({ processos_reordenar: () => null });
    await new FluxosProcessosService(fake as any).reordenar('g-folha-a', ['p-2', 'p-1']);
    expect(fake.chamadasRpc).toEqual([
      { nome: 'processos_reordenar', args: { p_grupo_id: 'g-folha-a', p_ids: ['p-2', 'p-1'] } },
    ]);
  });

  it('erro ao reordenar vira mensagem em português', async () => {
    const fake = cenario();
    await expect(
      new FluxosProcessosService(fake as any).reordenar('g-folha-a', ['p-1'])
    ).rejects.toThrow('Falha ao ordenar os processos: Função processos_reordenar não existe');
  });

  it('renomear pasta grava o nome sem espaços nas pontas', async () => {
    const fake = cenario();
    await new FluxosProcessosService(fake as any).renomearPasta('g-folha-a', '  Financeiro  ');
    expect(fake.tabelas.processos_grupos.find((g) => g.id === 'g-folha-a')!.nome).toBe(
      'Financeiro'
    );
  });

  it('renomear pasta exige nome', async () => {
    await expect(
      new FluxosProcessosService(cenario() as any).renomearPasta('g-folha-a', '  ')
    ).rejects.toThrow('Informe o nome da pasta.');
  });
});

describe('FluxosProcessosService criar pasta e transformar em pasta', () => {
  it('nova pasta entra no fim das irmãs, com o nome sem espaços nas pontas', async () => {
    const fake = cenario();
    const id = await new FluxosProcessosService(fake as any).criarPasta('g-raiz', '  C  ');
    expect(fake.tabelas.processos_grupos.find((g) => g.id === id)).toMatchObject({
      pai_id: 'g-raiz',
      nome: 'C',
      ordem: 2,
    });
  });

  it('nova pasta no topo da árvore', async () => {
    const fake = cenario();
    const id = await new FluxosProcessosService(fake as any).criarPasta(null, 'Outra raiz');
    expect(fake.tabelas.processos_grupos.find((g) => g.id === id)).toMatchObject({
      pai_id: null,
      ordem: 1,
    });
  });

  it('nova pasta exige nome', async () => {
    await expect(
      new FluxosProcessosService(cenario() as any).criarPasta('g-raiz', ' ')
    ).rejects.toThrow('Informe o nome da pasta.');
  });

  const rascunhoNovo = {
    id: 'p-novo',
    grupo_id: 'g-folha-a',
    codigo: '04.',
    nome: 'Chamado com IC',
    ordem: 5,
    status: 'rascunho',
    versao: '0.1',
  };

  it('rascunho nunca publicado vira pasta no mesmo lugar, com o código e o nome', async () => {
    const fake = cenario();
    fake.tabelas.processos.push({ ...rascunhoNovo });
    const id = await new FluxosProcessosService(fake as any).transformarEmPasta('p-novo');
    expect(fake.tabelas.processos_grupos.find((g) => g.id === id)).toMatchObject({
      pai_id: 'g-folha-a',
      nome: '04. Chamado com IC',
    });
    expect(fake.tabelas.processos.find((p) => p.id === 'p-novo')).toBeUndefined();
  });

  it('processo que já foi publicado não vira pasta', async () => {
    const fake = cenario();
    fake.tabelas.processos.push({ ...rascunhoNovo, versao: '1.1' });
    await expect(
      new FluxosProcessosService(fake as any).transformarEmPasta('p-novo')
    ).rejects.toThrow('Só o rascunho que nunca foi publicado pode virar pasta.');
    expect(fake.tabelas.processos_grupos).toHaveLength(3);
  });

  it('se o processo não sai, a pasta criada é desfeita', async () => {
    const fake = cenario();
    fake.tabelas.processos.push({ ...rascunhoNovo });
    const de = fake.from.bind(fake);
    (fake as any).from = (tabela: string) => {
      const consulta: any = de(tabela);
      // RLS recusa o DELETE em silêncio: nenhuma linha removida
      if (tabela === 'processos')
        consulta.delete = () => ({
          eq: () => ({ select: async () => ({ data: [], error: null }) }),
        });
      return consulta;
    };
    await expect(
      new FluxosProcessosService(fake as any).transformarEmPasta('p-novo')
    ).rejects.toThrow('Falha ao transformar em pasta');
    expect(fake.tabelas.processos_grupos).toHaveLength(3);
  });
});

describe('FluxosProcessosService código e ordem das pastas', () => {
  it('alterar o código chama processo_alterar_codigo, que vale também no publicado', async () => {
    const fake = cenario({ processo_alterar_codigo: () => null });
    await new FluxosProcessosService(fake as any).alterarCodigo('p-2', ' 2.7 ');
    expect(fake.chamadasRpc).toEqual([
      { nome: 'processo_alterar_codigo', args: { p_processo_id: 'p-2', p_codigo: '2.7' } },
    ]);
  });

  it('código repetido vira aviso amigável', async () => {
    const fake = cenario();
    (fake as any).rpc = async () => ({
      data: null,
      error: {
        code: '23505',
        message: 'duplicate key value violates unique constraint "processos_codigo_uq"',
      },
    });
    await expect(
      new FluxosProcessosService(fake as any).alterarCodigo('p-2', '2.7')
    ).rejects.toThrow('Já existe um processo com o código "2.7". Use outro código.');
  });

  it('ordem das pastas segue a lista', async () => {
    const fake = cenario();
    await new FluxosProcessosService(fake as any).reordenarPastas(['g-folha-b', 'g-folha-a']);
    const ordem = (id: string) => fake.tabelas.processos_grupos.find((g) => g.id === id)!.ordem;
    expect([ordem('g-folha-b'), ordem('g-folha-a')]).toEqual([0, 1]);
  });
});

describe('FluxosProcessosService anexos', () => {
  function comStorage() {
    const upload = vi.fn().mockResolvedValue({ data: { path: 'x' }, error: null });
    const createSignedUrl = vi
      .fn()
      .mockResolvedValue({ data: { signedUrl: 'https://assinada' }, error: null });
    const from = vi.fn(() => ({ upload, createSignedUrl }));
    const fake = { ...cenario(), storage: { from } };
    return { fake, upload, createSignedUrl, from };
  }

  it('envia para processos-anexos na pasta do processo e devolve o anexo com caminho e tamanho', async () => {
    const { fake, upload, from } = comStorage();
    const arquivo = new File([new Uint8Array(3000)], 'Manual do processo.pdf', {
      type: 'application/pdf',
    });
    const anexo = await new FluxosProcessosService(fake as any).enviarAnexo('p-1', arquivo);

    expect(from).toHaveBeenCalledWith('processos-anexos');
    const [caminho, enviado] = upload.mock.calls[0];
    expect(caminho).toMatch(/^p-1\/[0-9a-f-]{36}\/Manual_do_processo\.pdf$/);
    expect(enviado).toBe(arquivo);
    expect(anexo).toEqual({
      id: expect.any(String),
      nome: 'Manual do processo.pdf',
      tamanho: '3 KB',
      caminho,
    });
  });

  it('erro no envio', async () => {
    const { fake, upload } = comStorage();
    upload.mockResolvedValue({ data: null, error: { message: 'too large' } });
    await expect(
      new FluxosProcessosService(fake as any).enviarAnexo('p-1', new File(['a'], 'a.txt'))
    ).rejects.toThrow('Falha ao enviar o anexo: too large');
  });

  it('link temporário do anexo', async () => {
    const { fake, createSignedUrl } = comStorage();
    const url = await new FluxosProcessosService(fake as any).linkDoAnexo('p-1/abc/a.pdf');
    expect(url).toBe('https://assinada');
    expect(createSignedUrl).toHaveBeenCalledWith('p-1/abc/a.pdf', 60);
  });
});

describe('FluxosProcessosService link público', () => {
  const TOKEN = '0123456789abcdef0123456789abcdef';
  const publico = {
    raiz: { id: 'g-raiz', nome: 'Raiz' },
    grupos: [
      { id: 'g-folha-b', pai_id: 'g-raiz', nome: 'B', ordem: 1 },
      { id: 'g-sub', pai_id: 'g-folha-a', nome: 'Sub', ordem: 0 },
      { id: 'g-folha-a', pai_id: 'g-raiz', nome: 'A', ordem: 0 },
    ],
    cargos: [{ id: 'c-1', nome: 'Analista' }],
    processos: [
      {
        id: 'p-2',
        grupo_id: 'g-folha-a',
        ordem: 1,
        versao: '1.1',
        publicado_em: '2026-12-05T12:00:00+00:00',
        codigo: null,
        nome: 'Sem código',
        dono_cargo_id: null,
        objetivo: 'Obj',
        escopo: '',
        gatilho: '',
        indicadores: ['SLA'],
        regras: [],
      },
    ],
  };

  it('carrega a pasta pelo token: subpastas em árvore, cargos e processos publicados', async () => {
    const fake = cenario({ processos_publico: () => publico });
    const estrutura = await new FluxosProcessosService(fake as any).carregarPublico(TOKEN);

    expect(fake.chamadasRpc).toEqual([{ nome: 'processos_publico', args: { p_token: TOKEN } }]);
    expect(estrutura.raiz).toEqual({ id: 'g-raiz', nome: 'Raiz' });
    expect(estrutura.grupos).toEqual([
      { id: 'g-folha-a', nome: 'A', filhos: [{ id: 'g-sub', nome: 'Sub', filhos: [] }] },
      { id: 'g-folha-b', nome: 'B', filhos: [] },
    ]);
    expect(estrutura.cargos).toEqual([{ id: 'c-1', nome: 'Analista' }]);
    expect(estrutura.processos).toEqual([
      {
        id: 'p-2',
        codigo: '',
        nome: 'Sem código',
        grupoId: 'g-folha-a',
        status: 'publicado',
        versao: '1.1',
        donoCargoId: '',
        objetivo: 'Obj',
        escopo: '',
        gatilho: '',
        indicadores: ['SLA'],
        regras: [],
        atualizadoEm: '2026-12-05T12:00:00+00:00',
        atualizadoPor: null,
      },
    ]);
  });

  it('token inexistente ou desativado devolve nulo', async () => {
    const fake = cenario({ processos_publico: () => null });
    expect(await new FluxosProcessosService(fake as any).carregarPublico(TOKEN)).toBeNull();
  });

  it('erro da leitura pública vira mensagem em português', async () => {
    const fake = cenario();
    await expect(new FluxosProcessosService(fake as any).carregarPublico(TOKEN)).rejects.toThrow(
      'Falha ao carregar os processos: Função processos_publico não existe'
    );
  });

  it('detalhe público traz versão, fluxo e mapa do processo', async () => {
    const fluxo = { nodes: [{ id: 't1' }], edges: [] };
    const fake = cenario({
      processos_publico_detalhe: () => ({ versao: '1.1', fluxo, mapa_mental: null }),
    });
    const detalhe = await new FluxosProcessosService(fake as any).carregarDetalhePublico(
      TOKEN,
      'p-2'
    );
    expect(fake.chamadasRpc).toEqual([
      { nome: 'processos_publico_detalhe', args: { p_token: TOKEN, p_processo_id: 'p-2' } },
    ]);
    expect(detalhe).toEqual({ versao: '1.1', fluxo, mapaMental: null });
  });

  it('detalhe de processo fora da pasta devolve nulo', async () => {
    const fake = cenario({ processos_publico_detalhe: () => null });
    expect(
      await new FluxosProcessosService(fake as any).carregarDetalhePublico(TOKEN, 'p-x')
    ).toBeNull();
  });

  it('lista os links das pastas principais', async () => {
    const fake = criarSupabaseEmMemoria({
      processos_links_publicos: [
        { grupo_id: 'g-raiz', token: TOKEN, ativo: true, created_by: U1 },
        { grupo_id: 'g-outra', token: 'f'.repeat(32), ativo: false, created_by: U1 },
      ],
    });
    expect(await new FluxosProcessosService(fake as any).listarLinksPublicos()).toEqual([
      { grupoId: 'g-raiz', token: TOKEN, ativo: true },
      { grupoId: 'g-outra', token: 'f'.repeat(32), ativo: false },
    ]);
  });

  it('desativa, reativa ou troca o link pela função do banco', async () => {
    const fake = cenario({
      processos_link_publico_alterar: (args) => ({
        grupo_id: args.p_grupo_id,
        token: 'a'.repeat(32),
        ativo: true,
      }),
    });
    const link = await new FluxosProcessosService(fake as any).alterarLinkPublico(
      'g-raiz',
      'regenerar'
    );
    expect(fake.chamadasRpc).toEqual([
      {
        nome: 'processos_link_publico_alterar',
        args: { p_grupo_id: 'g-raiz', p_acao: 'regenerar' },
      },
    ]);
    expect(link).toEqual({ grupoId: 'g-raiz', token: 'a'.repeat(32), ativo: true });
  });

  it('erro ao alterar o link', async () => {
    const fake = cenario();
    fake.rpc = async () => ({
      data: null,
      error: { message: 'Sem permissão para alterar o link público.' },
    });
    await expect(
      new FluxosProcessosService(fake as any).alterarLinkPublico('g-raiz', 'desativar')
    ).rejects.toThrow(
      'Falha ao alterar o link público: Sem permissão para alterar o link público.'
    );
  });
});
