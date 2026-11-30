import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaContextValue {
  instalado: boolean;
  instalar: () => Promise<void>;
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

const PwaContext = createContext<PwaContextValue>({ instalado: false, instalar: async () => {} });

export function PwaProvider({ children }: { children: ReactNode }) {
  const [instalado, setInstalado] = useState(estaInstalado);
  const [pedidoDeInstalacao, setPedidoDeInstalacao] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    let atualizarServiceWorker: ReturnType<typeof registerSW> | undefined;

    if ('serviceWorker' in navigator) {
      atualizarServiceWorker = registerSW({
        immediate: true,
        onNeedRefresh() {
          toast((id) => (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span>Há uma nova versão do Reverso.</span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  toast.dismiss(id.id);
                  void atualizarServiceWorker?.(true);
                }}
              >
                Atualizar
              </button>
            </div>
          ), { id: 'pwa-atualizacao', duration: Infinity });
        },
        onOfflineReady() {
          toast.success('O app está pronto para abrir sem conexão.');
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

  const value = useMemo(() => ({ instalado, instalar }), [instalado, instalar]);
  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePwa(): PwaContextValue {
  return useContext(PwaContext);
}
