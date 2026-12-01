/** Validação dos formulários da tela Fluxos de Processos */
import { z } from 'zod';

const MSG_NOVO = 'Informe o código e o nome do processo.';

export const novoProcessoSchema = z.object({
  codigo: z.string().trim().min(1, MSG_NOVO),
  nome: z.string().trim().min(1, MSG_NOVO),
  grupoId: z.string().min(1, 'Escolha o grupo do processo.'),
  donoCargoId: z.string(),
});

/** Nome obrigatório; código opcional (processos do ARPO não têm) */
export const dadosProcessoSchema = z.object({
  codigo: z.string().trim(),
  nome: z.string().trim().min(1, 'Informe o nome do processo.'),
  donoCargoId: z.string(),
  objetivo: z.string(),
  escopo: z.string(),
  gatilho: z.string(),
  indicadores: z.array(z.string()),
  regras: z.array(z.string()),
});
