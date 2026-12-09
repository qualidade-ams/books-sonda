import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { LinkPublicoDialog } from '../LinkPublicoDialog';
import { urlLinkPublico } from '../utils';
import type { LinkPublicoPasta } from '@/types/fluxosProcessos';

const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

const TOKEN = '0123456789abcdef0123456789abcdef';
const URL_LINK = `${window.location.origin}/publico/fluxos/${TOKEN}`;
const escrever = vi.fn().mockResolvedValue(undefined);
Object.assign(navigator, { clipboard: { writeText: escrever } });

const onAlterar = vi.fn().mockResolvedValue(undefined);

function renderizar(link: LinkPublicoPasta | undefined, podeEditar = true) {
  return render(
    <LinkPublicoDialog
      aberto
      onOpenChange={vi.fn()}
      nomePasta="Sonda - Sustentação"
      link={link}
      podeEditar={podeEditar}
      alterando={false}
      onAlterar={onAlterar}
    />
  );
}

describe('LinkPublicoDialog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('monta o endereço público pelo token', () => {
    expect(urlLinkPublico(TOKEN)).toBe(URL_LINK);
  });

  it('mostra o link da pasta e copia o link e o código para incorporar', async () => {
    renderizar({ grupoId: 'g1', token: TOKEN, ativo: true });
    expect(screen.getByRole('dialog', { name: /Sonda - Sustentação/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Link público')).toHaveValue(URL_LINK);

    fireEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    await waitFor(() => expect(escrever).toHaveBeenCalledWith(URL_LINK));
    expect(toast).toHaveBeenCalledWith({ title: 'Link copiado' });

    fireEvent.click(screen.getByRole('button', { name: 'Copiar código para incorporar' }));
    await waitFor(() =>
      expect(escrever).toHaveBeenLastCalledWith(
        `<iframe src="${URL_LINK}" title="Sonda - Sustentação" width="100%" height="800" style="border:0"></iframe>`
      )
    );
  });

  it('abre o link em outra aba', () => {
    renderizar({ grupoId: 'g1', token: TOKEN, ativo: true });
    expect(screen.getByRole('link', { name: 'Abrir' })).toHaveAttribute('href', URL_LINK);
    expect(screen.getByRole('link', { name: 'Abrir' })).toHaveAttribute('target', '_blank');
  });

  it('só visualização: sem desativar nem gerar novo link', () => {
    renderizar({ grupoId: 'g1', token: TOKEN, ativo: true }, false);
    expect(screen.queryByRole('button', { name: /Desativar|Gerar novo link/ })).toBeNull();
  });

  it('desativa o link', () => {
    renderizar({ grupoId: 'g1', token: TOKEN, ativo: true });
    fireEvent.click(screen.getByRole('button', { name: 'Desativar link' }));
    expect(onAlterar).toHaveBeenCalledWith('desativar');
  });

  it('link desativado: avisa, não copia e permite reativar', () => {
    renderizar({ grupoId: 'g1', token: TOKEN, ativo: false });
    expect(screen.getByText(/Link desativado/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar link' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reativar link' }));
    expect(onAlterar).toHaveBeenCalledWith('ativar');
  });

  it('gerar novo link pede confirmação antes de trocar', () => {
    renderizar({ grupoId: 'g1', token: TOKEN, ativo: true });
    fireEvent.click(screen.getByRole('button', { name: 'Gerar novo link' }));
    expect(onAlterar).not.toHaveBeenCalled();
    expect(screen.getByText(/link atual para de abrir/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar novo link' }));
    expect(onAlterar).toHaveBeenCalledWith('regenerar');
  });

  it('pasta sem link ainda', () => {
    renderizar(undefined);
    expect(screen.getByText(/ainda não tem link público/)).toBeInTheDocument();
  });
});
