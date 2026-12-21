/** Leitura do banco usada pelos executores do recálculo (executar*.ts) */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { MesAno } from '@/services/bancosHoras/calculo';

export type Linha = Record<string, any>;

export const PASTA_SAIDA = resolve(process.cwd(), 'scripts', 'recalculo-fechamentos', 'saida');

export const indice = (m: MesAno) => m.ano * 12 + (m.mes - 1);

export function urlDoProjeto(): string {
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL;
  for (const arquivo of ['.env.local', '.env']) {
    const caminho = resolve(process.cwd(), arquivo);
    if (!existsSync(caminho)) continue;
    const linha = readFileSync(caminho, 'utf8')
      .split(/\r?\n/)
      .find((l) => l.startsWith('VITE_SUPABASE_URL='));
    if (linha)
      return linha
        .slice('VITE_SUPABASE_URL='.length)
        .trim()
        .replace(/^["']|["']$/g, '');
  }
  throw new Error('Defina SUPABASE_URL (ou VITE_SUPABASE_URL no .env).');
}

/** Os fechamentos vigentes agrupados por mês, como o recálculo os refaz */
export function mesesARefazer(
  fechamentos: { id: string; mes: number; ano: number; motivo: string }[]
): { mes: MesAno; transicao: boolean; vigentes: string[] }[] {
  const porMes = new Map<number, { mes: MesAno; transicao: boolean; vigentes: string[] }>();
  for (const f of fechamentos) {
    const i = indice(f);
    const m = porMes.get(i) ?? { mes: { mes: f.mes, ano: f.ano }, transicao: false, vigentes: [] };
    m.vigentes.push(f.id);
    if (f.motivo === 'transicao') m.transicao = true;
    porMes.set(i, m);
  }
  return [...porMes.values()];
}

export async function consultar(
  promessa: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  oQue: string
) {
  const { data, error } = await promessa;
  if (error) throw new Error(`Falha ao ler ${oQue}: ${error.message}`);
  return (data ?? []) as Linha[];
}
