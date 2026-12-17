import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

/**
 * Links antigos da tela atual de Empresas (?editar=<id> e ?nova=1). Desde a virada (Fase 6,
 * B6) a tela atual é só consulta: a empresa abre na tela nova, que também cria. O link antigo
 * é substituído no histórico, para voltar não abrir de novo.
 */
export function useAberturaPeloLink() {
  const [parametros] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    const id = parametros.get('editar');
    if (id) navigate(`/admin/empresas/${encodeURIComponent(id)}`, { replace: true });
    else if (parametros.get('nova')) navigate('/admin/empresas', { replace: true });
  }, [parametros, navigate]);
}
