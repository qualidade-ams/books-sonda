import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './useAuth';
import { useNavigate } from 'react-router-dom';
import { getSessionConfig } from '@/config/sessionConfig';
import { lerUltimaAtividadeCompartilhada } from '@/utils/sessaoNavegador';

interface SessionTimeoutConfig {
  timeoutMinutes: number; // Tempo total de inatividade
  warningMinutes: number; // Quando mostrar aviso
}

export const useSessionTimeout = (customConfig?: Partial<SessionTimeoutConfig>) => {
  const defaultConfig = getSessionConfig();
  const config = {
    timeoutMinutes: customConfig?.timeoutMinutes || defaultConfig.TIMEOUT_MINUTES,
    warningMinutes: customConfig?.warningMinutes || defaultConfig.WARNING_MINUTES,
  };
  const { signOut } = useAuth();
  const navigate = useNavigate();

  const [showWarning, setShowWarning] = useState(false);
  const [remainingTime, setRemainingTime] = useState(0);

  const timeoutRef = useRef<NodeJS.Timeout>();
  const warningTimeoutRef = useRef<NodeJS.Timeout>();
  const countdownRef = useRef<NodeJS.Timeout>();
  const lastActivityRef = useRef<number>(Date.now());

  // Converter minutos para milissegundos
  const timeoutMs = config.timeoutMinutes * 60 * 1000;
  const warningMs = config.warningMinutes * 60 * 1000;

  // Resetar timers de inatividade, contando a partir de `desde` (padrão: agora)
  const resetTimeout = useCallback(
    (desde: number = Date.now()) => {
      lastActivityRef.current = desde;
      setShowWarning(false);

      // Limpar timers existentes
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
      if (countdownRef.current) clearInterval(countdownRef.current);

      const decorrido = Date.now() - desde;

      // A inatividade vale para o navegador, não para a aba: se o usuário mexeu em
      // outra aba depois da última atividade desta, recomeça a contagem de lá.
      const outraAbaAtiva = () => {
        const compartilhada = lerUltimaAtividadeCompartilhada();
        if (compartilhada > lastActivityRef.current) {
          resetTimeout(compartilhada);
          return true;
        }
        return false;
      };

      // Timer para mostrar aviso
      warningTimeoutRef.current = setTimeout(
        () => {
          if (outraAbaAtiva()) return;
          setShowWarning(true);
          setRemainingTime(config.warningMinutes * 60);

          // Countdown do aviso
          countdownRef.current = setInterval(() => {
            if (outraAbaAtiva()) return;
            setRemainingTime((prev) => {
              if (prev <= 1) {
                handleLogout();
                return 0;
              }
              return prev - 1;
            });
          }, 1000);
        },
        Math.max(0, timeoutMs - warningMs - decorrido)
      );

      // Timer para logout automático
      timeoutRef.current = setTimeout(
        () => {
          if (outraAbaAtiva()) return;
          handleLogout();
        },
        Math.max(0, timeoutMs - decorrido)
      );
    },
    [config.timeoutMinutes, config.warningMinutes, timeoutMs, warningMs]
  );

  // Fazer logout
  const handleLogout = useCallback(async () => {
    setShowWarning(false);

    // Limpar todos os timers
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
    if (countdownRef.current) clearInterval(countdownRef.current);

    try {
      await signOut();
      navigate('/', {
        replace: true,
        state: { message: defaultConfig.MESSAGES.SESSION_EXPIRED },
      });
    } catch (error) {
      console.error('Erro ao fazer logout:', error);
      // Forçar redirecionamento mesmo se houver erro
      window.location.href = '/';
    }
  }, [signOut, navigate]);

  // Estender sessão
  const extendSession = useCallback(() => {
    resetTimeout();
  }, [resetTimeout]);

  // Eventos de atividade do usuário
  const activityEvents = defaultConfig.ACTIVITY_EVENTS;

  useEffect(() => {
    // Iniciar monitoramento
    resetTimeout();

    // Adicionar listeners de atividade
    const handleActivity = () => {
      resetTimeout();
    };

    activityEvents.forEach((event) => {
      document.addEventListener(event, handleActivity, true);
    });

    // Cleanup
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
      if (countdownRef.current) clearInterval(countdownRef.current);

      activityEvents.forEach((event) => {
        document.removeEventListener(event, handleActivity, true);
      });
    };
  }, [resetTimeout]);

  // Formatar tempo restante
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return {
    showWarning,
    remainingTime,
    formatTime: formatTime(remainingTime),
    extendSession,
    handleLogout,
  };
};
