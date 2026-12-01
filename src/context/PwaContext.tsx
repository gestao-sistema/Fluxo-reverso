import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { registerSW } from 'virtual:pwa-register';
import { useAuth } from './AuthContext';
import { removerInscricaoPush, salvarInscricaoPush } from '../services/pushSubscriptionService';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaContextValue {
  instalado: boolean;
  instalar: () => Promise<void>;
  pushConfigurado: boolean;
  pushAtivo: boolean;
  atualizandoPush: boolean;
  ativarNotificacoes: () => Promise<void>;
  desativarNotificacoes: () => Promise<void>;
}

function estaInstalado(): boolean {
  if (typeof window === 'undefined') return false;
  const navegador = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || navegador.standalone === true;
}

function eDispositivoAppleMovel(): boolean {
  const navegador = navigator as Navigator & { platform?: string; maxTouchPoints?: number };
  return /iPhone|iPad|iPod/i.test(navegador.userAgent)
    || (navegador.platform === 'MacIntel' && (navegador.maxTouchPoints ?? 0) > 1);
}

function pushSuportado(): boolean {
  return typeof window !== 'undefined'
    && window.isSecureContext
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

function chaveVapidParaBytes(chave: string): ArrayBuffer {
  const base64 = chave.replace(/-/g, '+').replace(/_/g, '/');
  const binario = window.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes.buffer as ArrayBuffer;
}

const PwaContext = createContext<PwaContextValue>({
  instalado: false, instalar: async () => {}, pushConfigurado: false, pushAtivo: false, atualizandoPush: false,
  ativarNotificacoes: async () => {}, desativarNotificacoes: async () => {},
});

export function PwaProvider({ children }: { children: ReactNode }) {
  const { user, isDemo } = useAuth();
  const [instalado, setInstalado] = useState(estaInstalado);
  const [pedidoDeInstalacao, setPedidoDeInstalacao] = useState<BeforeInstallPromptEvent | null>(null);
  const [pushAtivo, setPushAtivo] = useState(false);
  const [atualizandoPush, setAtualizandoPush] = useState(false);
  const pushConfigurado = Boolean(import.meta.env.VITE_VAPID_PUBLIC_KEY) && pushSuportado() && Boolean(user) && !isDemo;

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      registerSW({
        immediate: true,
        onOfflineReady() {
          toast.success('As telas do app foram armazenadas. Pedidos e alterações ainda precisam de internet.');
        },
      });
    }

    const receberPedidoDeInstalacao = (evento: Event) => {
      evento.preventDefault();
      setPedidoDeInstalacao(evento as BeforeInstallPromptEvent);
    };
    const appInstalado = () => {
      setInstalado(true);
      setPedidoDeInstalacao(null);
    };

    window.addEventListener('beforeinstallprompt', receberPedidoDeInstalacao);
    window.addEventListener('appinstalled', appInstalado);
    return () => {
      window.removeEventListener('beforeinstallprompt', receberPedidoDeInstalacao);
      window.removeEventListener('appinstalled', appInstalado);
    };
  }, []);

  useEffect(() => {
    let vigente = true;
    setPushAtivo(false);
    if (!pushConfigurado) return () => { vigente = false; };

    void navigator.serviceWorker.ready
      .then((registro) => registro.pushManager.getSubscription())
      .then(async (inscricao) => {
        if (!vigente || !inscricao) return;
        await salvarInscricaoPush(inscricao);
        if (vigente) setPushAtivo(true);
      })
      .catch(() => { if (vigente) setPushAtivo(false); });

    return () => { vigente = false; };
  }, [pushConfigurado, user?.id]);

  const instalar = useCallback(async () => {
    if (!pedidoDeInstalacao) {
      toast(eDispositivoAppleMovel()
        ? 'No Safari, toque em Compartilhar e escolha “Adicionar à Tela de Início”.'
        : 'Abra o menu do navegador e escolha “Instalar app” ou “Adicionar à tela inicial”.');
      return;
    }

    await pedidoDeInstalacao.prompt();
    const escolha = await pedidoDeInstalacao.userChoice;
    setPedidoDeInstalacao(null);
    if (escolha.outcome === 'accepted') setInstalado(true);
  }, [pedidoDeInstalacao]);

  const ativarNotificacoes = useCallback(async () => {
    if (!pushConfigurado) return;
    if (eDispositivoAppleMovel() && !estaInstalado()) {
      toast('No iPhone ou iPad, adicione o Reverso à Tela de Início e abra pelo ícone antes de ativar as notificações.');
      return;
    }

    setAtualizandoPush(true);
    try {
      const permissao = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permissao !== 'granted') {
        toast.error(permissao === 'denied'
          ? 'As notificações estão bloqueadas nas configurações do navegador.'
          : 'Permita as notificações para receber avisos do Reverso.');
        return;
      }

      const registro = await navigator.serviceWorker.ready;
      const inscricao = await registro.pushManager.getSubscription()
        ?? await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: chaveVapidParaBytes(import.meta.env.VITE_VAPID_PUBLIC_KEY),
        });
      await salvarInscricaoPush(inscricao);
      setPushAtivo(true);
      toast.success('Notificações do celular ativadas.');
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : 'Não foi possível ativar as notificações.');
    } finally {
      setAtualizandoPush(false);
    }
  }, [pushConfigurado]);

  const desativarNotificacoes = useCallback(async () => {
    if (!pushConfigurado) return;
    setAtualizandoPush(true);
    try {
      const registro = await navigator.serviceWorker.ready;
      const inscricao = await registro.pushManager.getSubscription();
      if (inscricao) {
        await removerInscricaoPush(inscricao.endpoint);
        await inscricao.unsubscribe();
      }
      setPushAtivo(false);
      toast.success('Notificações do celular desativadas.');
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : 'Não foi possível desativar as notificações.');
    } finally {
      setAtualizandoPush(false);
    }
  }, [pushConfigurado]);

  const value = useMemo(() => ({
    instalado, instalar, pushConfigurado, pushAtivo, atualizandoPush, ativarNotificacoes, desativarNotificacoes,
  }), [instalado, instalar, pushConfigurado, pushAtivo, atualizandoPush, ativarNotificacoes, desativarNotificacoes]);
  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePwa(): PwaContextValue {
  return useContext(PwaContext);
}
