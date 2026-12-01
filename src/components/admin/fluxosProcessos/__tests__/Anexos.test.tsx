import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Anexos } from '../PainelPropriedades';
import type { DocumentacaoEtapa } from '@/types/fluxosProcessos';

const doc = (anexos: DocumentacaoEtapa['anexos'] = []): DocumentacaoEtapa => ({
  descricao: '',
  raci: {},
  prazo: '',
  entradas: [],
  saidas: [],
  sistemas: [],
  anexos,
});

const ANEXO = { id: 'a1', nome: 'Manual.pdf', tamanho: '3 KB', caminho: 'p-1/a1/Manual.pdf' };

function escolherArquivo(arquivo: File) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [arquivo] } });
}

describe('Anexos da etapa', () => {
  it('envia o arquivo e acrescenta o anexo devolvido', async () => {
    const onEnviarAnexo = vi.fn().mockResolvedValue(ANEXO);
    const onChange = vi.fn();
    render(
      <Anexos doc={doc()} disabled={false} onChange={onChange} onEnviarAnexo={onEnviarAnexo} />
    );

    const arquivo = new File(['x'], 'Manual.pdf');
    escolherArquivo(arquivo);

    await waitFor(() => expect(onChange).toHaveBeenCalledWith([ANEXO]));
    expect(onEnviarAnexo).toHaveBeenCalledWith(arquivo);
  });

  it('falha no envio mostra o erro e não acrescenta nada', async () => {
    const onEnviarAnexo = vi
      .fn()
      .mockRejectedValue(new Error('Falha ao enviar o anexo: too large'));
    const onChange = vi.fn();
    render(
      <Anexos doc={doc()} disabled={false} onChange={onChange} onEnviarAnexo={onEnviarAnexo} />
    );

    escolherArquivo(new File(['x'], 'grande.zip'));

    expect(await screen.findByText('Falha ao enviar o anexo: too large')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clicar no anexo abre o arquivo', () => {
    const onAbrirAnexo = vi.fn();
    render(<Anexos doc={doc([ANEXO])} disabled onChange={vi.fn()} onAbrirAnexo={onAbrirAnexo} />);

    fireEvent.click(screen.getByRole('button', { name: /Manual\.pdf/ }));
    expect(onAbrirAnexo).toHaveBeenCalledWith(ANEXO);
  });

  it('só leitura: sem anexar nem excluir', () => {
    render(<Anexos doc={doc([ANEXO])} disabled onChange={vi.fn()} />);
    expect(screen.queryByText('Anexar arquivo')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Remover anexo')).not.toBeInTheDocument();
  });

  it('excluir tira o anexo da etapa (o arquivo fica, por causa das versões)', () => {
    const onChange = vi.fn();
    render(<Anexos doc={doc([ANEXO])} disabled={false} onChange={onChange} />);
    fireEvent.click(screen.getByTitle('Remover anexo'));
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
