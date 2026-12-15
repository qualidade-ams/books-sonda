import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ConfirmDialog } from '@/components/ds/ConfirmDialog';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('ConfirmDialog', () => {
  it('mostra título, consequência e lista de efeitos', () => {
    render(
      <ConfirmDialog
        aberto
        onOpenChange={vi.fn()}
        titulo="Voltar para legado?"
        descricao="A empresa volta a usar o cálculo atual."
        consequencias={['Os bancos deixam de aparecer no Book', 'O histórico é mantido']}
        rotuloConfirmar="Voltar para legado"
        onConfirmar={vi.fn()}
      />
    );
    expect(screen.getByRole('alertdialog', { name: 'Voltar para legado?' })).toBeInTheDocument();
    expect(screen.getByText('A empresa volta a usar o cálculo atual.')).toBeInTheDocument();
    expect(screen.getByText('O histórico é mantido')).toBeInTheDocument();
  });

  it('confirma direto quando não exige justificativa', () => {
    const onConfirmar = vi.fn();
    render(
      <ConfirmDialog
        aberto
        onOpenChange={vi.fn()}
        titulo="Liberar?"
        rotuloConfirmar="Liberar"
        onConfirmar={onConfirmar}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Liberar' }));
    expect(onConfirmar).toHaveBeenCalledWith(undefined);
  });

  it('aceita um campo próprio e só confirma quando ele está pronto', () => {
    const { rerender } = render(
      <ConfirmDialog
        aberto
        onOpenChange={vi.fn()}
        titulo="Mover?"
        rotuloConfirmar="Mover"
        confirmarDesabilitado
        onConfirmar={vi.fn()}
      >
        <label>
          Destino <input />
        </label>
      </ConfirmDialog>
    );
    expect(screen.getByLabelText('Destino')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mover' })).toBeDisabled();
    rerender(
      <ConfirmDialog
        aberto
        onOpenChange={vi.fn()}
        titulo="Mover?"
        rotuloConfirmar="Mover"
        onConfirmar={vi.fn()}
      >
        <span />
      </ConfirmDialog>
    );
    expect(screen.getByRole('button', { name: 'Mover' })).toBeEnabled();
  });

  it('deixa o botão habilitado e pede a justificativa só quando clica sem ela', () => {
    const onConfirmar = vi.fn();
    render(
      <ConfirmDialog
        aberto
        onOpenChange={vi.fn()}
        titulo="Descartar ajuste?"
        rotuloConfirmar="Descartar"
        tom="perigo"
        justificativa={{ rotulo: 'Justificativa' }}
        onConfirmar={onConfirmar}
      />
    );
    const confirmar = screen.getByRole('button', { name: 'Descartar' });
    const campo = screen.getByRole('textbox', { name: 'Justificativa' });
    expect(confirmar).toBeEnabled();
    expect(screen.queryByText('ds.justificativaObrigatoria')).not.toBeInTheDocument();

    fireEvent.change(campo, { target: { value: '   ' } });
    fireEvent.click(confirmar);
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByText('ds.justificativaObrigatoria')).toBeInTheDocument();
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveFocus();

    // O aviso some assim que começa a escrever
    fireEvent.change(campo, { target: { value: 'Lançamento duplicado' } });
    expect(screen.queryByText('ds.justificativaObrigatoria')).not.toBeInTheDocument();
    fireEvent.click(confirmar);
    expect(onConfirmar).toHaveBeenCalledWith('Lançamento duplicado');
  });

  it('desabilita os botões enquanto processa', () => {
    render(
      <ConfirmDialog
        aberto
        onOpenChange={vi.fn()}
        titulo="Liberar?"
        rotuloConfirmar="Liberar"
        onConfirmar={vi.fn()}
        processando
      />
    );
    expect(screen.getByRole('button', { name: /Liberar/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ds.cancel' })).toBeDisabled();
  });
});
