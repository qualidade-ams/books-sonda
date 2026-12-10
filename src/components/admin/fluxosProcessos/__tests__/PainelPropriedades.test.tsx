import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { NoFluxo, Processo } from '@/types/fluxosProcessos';
import { PainelPropriedades } from '../PainelPropriedades';

const PROCESSO = {
  id: 'p1',
  codigo: '',
  nome: 'Documento de Arrecadação',
  grupoId: 'g1',
  status: 'rascunho',
  versao: '0.1',
  donoCargoId: '',
  objetivo: '',
  escopo: '',
  gatilho: '',
  indicadores: [],
  regras: [],
  atualizadoEm: '2026-12-09T10:00:00+00:00',
  atualizadoPor: null,
} as Processo;

const TAREFA = {
  id: 't1',
  type: 'tarefa',
  position: { x: 0, y: 0 },
  data: {
    rotulo: 'Clicar em Novo',
    doc: {
      descricao: 'Abre o cadastro',
      raci: {},
      prazo: '',
      entradas: [],
      saidas: [],
      sistemas: [],
      anexos: [],
    },
  },
} as NoFluxo;

const montar = (extra: Partial<Parameters<typeof PainelPropriedades>[0]> = {}) =>
  render(
    <PainelPropriedades
      processo={PROCESSO}
      processos={[PROCESSO]}
      cargos={[{ id: 'c1', nome: 'Analista' }]}
      noSelecionado={TAREFA}
      somenteLeitura={false}
      onAlterarNo={vi.fn()}
      onAlterarDoc={vi.fn()}
      onAlterarAresta={vi.fn()}
      onExcluirSelecionado={vi.fn()}
      onAlterarProcesso={vi.fn()}
      onAbrirProcesso={vi.fn()}
      {...extra}
    />
  );

describe('PainelPropriedades — etapa', () => {
  it('mostra só o nome e a descrição da etapa', () => {
    montar();
    expect(screen.getByText('Nome')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Clicar em Novo')).toBeInTheDocument();
    expect(screen.getByText('Descrição')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Abre o cadastro')).toBeInTheDocument();
    for (const fora of [
      'Responsabilidades (RACI)',
      'Prazo / SLA',
      'Entradas',
      'Saídas',
      'Sistemas utilizados',
      'Anexos',
    ]) {
      expect(screen.queryByText(fora)).toBeNull();
    }
  });

  it('não avisa "Sem Responsável"', () => {
    montar();
    expect(screen.queryByText('Sem Responsável')).toBeNull();
  });
});

describe('PainelPropriedades — processo', () => {
  it('edita o código e o nome do processo', () => {
    const onAlterarProcesso = vi.fn();
    montar({ noSelecionado: null, onAlterarProcesso });
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: 'RG2' } });
    expect(onAlterarProcesso).toHaveBeenCalledWith({ codigo: 'RG2' });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Guia de recolhimento' } });
    expect(onAlterarProcesso).toHaveBeenCalledWith({ nome: 'Guia de recolhimento' });
  });

  it('somente leitura (publicado ou sem permissão) não deixa mudar o código nem o nome', () => {
    montar({ noSelecionado: null, somenteLeitura: true });
    expect(screen.getByLabelText('Código')).toBeDisabled();
    expect(screen.getByLabelText('Nome')).toBeDisabled();
  });
});
