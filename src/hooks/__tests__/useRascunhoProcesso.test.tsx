import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useRascunhoProcesso } from '../useRascunhoProcesso';
import type { DetalheProcesso, Processo } from '@/types/fluxosProcessos';

const processo = (parcial: Partial<Processo> = {}): Processo => ({
  id: 'p-1',
  codigo: '1.1',
  nome: 'Atendimento',
  grupoId: 'g',
  status: 'rascunho',
  versao: '0.1',
  donoCargoId: '',
  objetivo: 'Atender',
  escopo: '',
  gatilho: '',
  indicadores: [],
  regras: [],
  atualizadoEm: '2026-12-01T10:00:00+00:00',
  atualizadoPor: null,
  ...parcial,
});

const detalhe = (parcial: Partial<DetalheProcesso> = {}): DetalheProcesso => ({
  fluxo: {
    nodes: [{ id: 't1', type: 'tarefa', position: { x: 0, y: 0 }, data: { rotulo: 'Etapa' } }],
    edges: [],
  },
  mapaMental: null,
  versoes: [],
  atualizadoEm: '2026-12-01T10:00:00+00:00',
  ...parcial,
});

function montar(p: Processo | undefined = processo(), d: DetalheProcesso | null = detalhe()) {
  return renderHook(({ p, d }) => useRascunhoProcesso(p, d), { initialProps: { p, d } });
}

describe('useRascunhoProcesso', () => {
  it('parte do que veio do banco, sem alteração', () => {
    const { result } = montar();
    expect(result.current.processo?.objetivo).toBe('Atender');
    expect(result.current.fluxo.nodes).toHaveLength(1);
    expect(result.current.mapaMental).toBeNull();
    expect(result.current.alterado).toBe(false);
  });

  it('sem detalhe ainda, não há rascunho', () => {
    const { result } = montar(processo(), null);
    expect(result.current.processo).toBeNull();
    expect(result.current.alterado).toBe(false);
  });

  it('alterar dados, fluxo ou mapa marca alteração; só selecionar um nó não', () => {
    const { result } = montar();

    act(() =>
      result.current.alterarFluxo((f) => ({
        ...f,
        nodes: f.nodes.map((n) => ({ ...n, selected: true })),
      }))
    );
    expect(result.current.alterado).toBe(false);

    act(() => result.current.alterarDados({ objetivo: 'Novo' }));
    expect(result.current.processo?.objetivo).toBe('Novo');
    expect(result.current.alterado).toBe(true);
  });

  it('mapa editado conta como alteração', () => {
    const { result } = montar();
    act(() => result.current.alterarMapa({ id: 'raiz', rotulo: 'X', filhos: [] }));
    expect(result.current.alterado).toBe(true);
  });

  it('entrada para gravar leva o fluxo limpo e o updated_at lido', () => {
    const { result } = montar();
    act(() =>
      result.current.alterarFluxo((f) => ({
        ...f,
        nodes: f.nodes.map((n) => ({ ...n, selected: true })),
      }))
    );
    act(() => result.current.alterarDados({ nome: 'Atendimento N1' }));

    const entrada = result.current.paraGravar();
    expect(entrada.atualizadoEmEsperado).toBe('2026-12-01T10:00:00+00:00');
    expect(entrada.dados.nome).toBe('Atendimento N1');
    expect(entrada.fluxo.nodes[0]).not.toHaveProperty('selected');
    expect(entrada.mapaMental).toBeNull();
  });

  it('depois de salvar não há alteração e a próxima gravação usa o novo updated_at', () => {
    const { result } = montar();
    act(() => result.current.alterarDados({ objetivo: 'Novo' }));
    act(() => result.current.marcarSalvo('2026-12-01T11:00:00+00:00'));

    expect(result.current.alterado).toBe(false);
    expect(result.current.processo?.objetivo).toBe('Novo');
    expect(result.current.paraGravar().atualizadoEmEsperado).toBe('2026-12-01T11:00:00+00:00');
  });

  it('descartar volta ao que veio do banco', () => {
    const { result } = montar();
    act(() => result.current.alterarDados({ objetivo: 'Novo' }));
    act(() => result.current.descartar());
    expect(result.current.processo?.objetivo).toBe('Atender');
    expect(result.current.alterado).toBe(false);
  });

  it('outro processo escolhido: recomeça do banco', () => {
    const { result, rerender } = montar();
    act(() => result.current.alterarDados({ objetivo: 'Novo' }));

    rerender({
      p: processo({ id: 'p-2', objetivo: 'Outro' }),
      d: detalhe({ atualizadoEm: '2026-12-01T09:00:00+00:00' }),
    });
    expect(result.current.processo?.id).toBe('p-2');
    expect(result.current.processo?.objetivo).toBe('Outro');
    expect(result.current.alterado).toBe(false);
  });

  it('banco mudou (status ou recarga): sem alteração local, acompanha; com alteração, mantém a edição', () => {
    const { result, rerender } = montar();

    rerender({
      p: processo({ status: 'em_revisao' }),
      d: detalhe({ atualizadoEm: '2026-12-01T12:00:00+00:00' }),
    });
    expect(result.current.processo?.status).toBe('em_revisao');
    expect(result.current.paraGravar().atualizadoEmEsperado).toBe('2026-12-01T12:00:00+00:00');

    act(() => result.current.alterarDados({ objetivo: 'Editando' }));
    rerender({
      p: processo({ objetivo: 'De outra pessoa' }),
      d: detalhe({ atualizadoEm: '2026-12-01T13:00:00+00:00' }),
    });
    expect(result.current.processo?.objetivo).toBe('Editando');
    // A gravação compara com o que foi lido antes: o banco recusa e avisa
    expect(result.current.paraGravar().atualizadoEmEsperado).toBe('2026-12-01T12:00:00+00:00');
  });
});
