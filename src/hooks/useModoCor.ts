// Modo claro/escuro sincronizado entre o navegador e a conta autenticada.
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { definirModoCor, EVENTO_MODO_COR, lerModoCor } from '../lib/preferenciaModoCor';
import type { ModoCor } from '../types';

export type { ModoCor } from '../types';

export function useModoCor(): [ModoCor, (modo: ModoCor) => void] {
  const { user, isDemo, salvarPreferenciaModoCor } = useAuth();
  const [modo, setModo] = useState(lerModoCor);

  useEffect(() => {
    const sincronizar = (evento: Event) => {
      const escolha = (evento as CustomEvent<ModoCor>).detail;
      setModo(escolha === 'claro' || escolha === 'escuro' ? escolha : user?.modoCor ?? lerModoCor());
    };
    const aoTrocarSistema = () => setModo(user?.modoCor ?? lerModoCor());
    const sistema = window.matchMedia?.('(prefers-color-scheme: light)');
    window.addEventListener(EVENTO_MODO_COR, sincronizar);
    sistema?.addEventListener?.('change', aoTrocarSistema);
    return () => {
      window.removeEventListener(EVENTO_MODO_COR, sincronizar);
      sistema?.removeEventListener?.('change', aoTrocarSistema);
    };
  }, [user?.modoCor]);

  const definir = useCallback((novoModo: ModoCor) => {
    definirModoCor(novoModo);
    if (user && !isDemo) {
      void salvarPreferenciaModoCor(novoModo).catch(() => {
        toast.error('O tema continua salvo neste navegador, mas não foi sincronizado com sua conta.');
      });
    }
  }, [user, isDemo, salvarPreferenciaModoCor]);

  return [modo, definir];
}
