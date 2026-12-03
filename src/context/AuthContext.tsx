// ── Contexto de autenticação ─────────────────────────────────────────────────
// Fonte única da sessão (Supabase Auth). Telas consomem via useAuth().
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import toast from 'react-hot-toast';
import authService from '../services/authService';
import { definirModoCor, lerPreferenciaModoCor } from '../lib/preferenciaModoCor';
import type { ModoCor, UsuarioAutenticado } from '../types';
import { demoAtivo, encerrarDemo, iniciarDemo, selecionarUsuarioDemo, usuarioDemoAtual } from '../demo/demoMode';

interface AuthContextValue {
  user: UsuarioAutenticado | null;
  isLoading: boolean;
  isDemo: boolean;
  iniciarDemonstracao: () => void;
  trocarUsuarioDemo: (id: string) => void;
  sairDemonstracao: () => void;
  login: (usuario: string, senha: string) => Promise<UsuarioAutenticado>;
  logout: () => Promise<void>;
  alterarSenha: (senhaAtual: string, novaSenha: string) => Promise<void>;
  salvarPreferenciaModoCor: (modo: ModoCor) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TEMPO_MAXIMO_INATIVIDADE_MS = 10 * 60 * 1000;
const CHAVE_ULTIMA_ATIVIDADE = 'flowdesk:ultima-atividade';

function lerUltimaAtividade(): number | null {
  try {
    const valor = Number(window.localStorage.getItem(CHAVE_ULTIMA_ATIVIDADE));
    return Number.isFinite(valor) && valor > 0 ? valor : null;
  } catch {
    return null;
  }
}

function salvarUltimaAtividade(timestamp: number) {
  try {
    window.localStorage.setItem(CHAVE_ULTIMA_ATIVIDADE, String(timestamp));
  } catch {
    // O timer local continua funcionando se o navegador bloquear o armazenamento.
  }
}

function limparUltimaAtividade() {
  try {
    window.localStorage.removeItem(CHAVE_ULTIMA_ATIVIDADE);
  } catch {
    // O logout não deve depender do armazenamento local.
  }
}

function estaNoPwaInstalado(): boolean {
  if (typeof window === 'undefined') return false;
  const navegador = navigator as Navigator & { standalone?: boolean };
  const modoStandalone = typeof window.matchMedia === 'function'
    && window.matchMedia('(display-mode: standalone)').matches;
  return modoStandalone || navegador.standalone === true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isDemo, setIsDemo] = useState(demoAtivo);
  const [user, setUser] = useState<UsuarioAutenticado | null>(() => demoAtivo() ? usuarioDemoAtual() : null);
  const [isLoading, setIsLoading] = useState(() => !demoAtivo());
  const sessaoExpiradaRef = useRef<string | null>(null);
  const authEstadoVersionRef = useRef(0);
  const sincronizacaoModoCorRef = useRef<string | null>(null);

  // Restaura sessão (async via Supabase) e observa mudanças
  useEffect(() => {
    if (isDemo) {
      setUser(usuarioDemoAtual());
      setIsLoading(false);
      return;
    }

    let active = true;
    const versaoDaRestauracao = authEstadoVersionRef.current;

    void authService.getSessao()
      .then((sessao) => {
        if (!active || authEstadoVersionRef.current !== versaoDaRestauracao) return;
        if (!sessao || sessaoExpiradaRef.current !== sessao.id) setUser(sessao);
      })
      .catch(() => {
        // A tela de login continua disponível quando a rede ou o Auth falham.
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    const unsub = authService.onMudancaSessao((u) => {
      if (active && (!u || sessaoExpiradaRef.current !== u.id)) setUser(u);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [isDemo]);

  // A preferência da conta tem prioridade. Preferências locais antigas são copiadas
  // para a conta na primeira sessão, mantendo o modo que a pessoa já escolheu.
  useEffect(() => {
    if (!user || isDemo) {
      sincronizacaoModoCorRef.current = null;
      return;
    }

    if (user.modoCor === 'claro' || user.modoCor === 'escuro') {
      sincronizacaoModoCorRef.current = user.id;
      definirModoCor(user.modoCor);
      return;
    }

    if (sincronizacaoModoCorRef.current === user.id) return;
    sincronizacaoModoCorRef.current = user.id;
    const preferenciaLocal = lerPreferenciaModoCor();
    if (!preferenciaLocal) return;

    let active = true;
    void authService.salvarPreferenciaModoCor(preferenciaLocal).then(() => {
      if (active) {
        setUser((atual) => atual?.id === user.id ? { ...atual, modoCor: preferenciaLocal } : atual);
      }
    }).catch(() => {
      if (sincronizacaoModoCorRef.current === user.id) sincronizacaoModoCorRef.current = null;
      if (active) toast.error('O tema continua salvo neste navegador, mas não foi sincronizado com sua conta.');
    });

    return () => {
      active = false;
    };
  }, [user?.id, user?.modoCor, isDemo]);

  // O horário é compartilhado entre abas para que atividade em qualquer uma delas
  // mantenha a sessão ativa; ao voltar para uma aba suspensa, o prazo é reavaliado.
  useEffect(() => {
    if (!user || isDemo) return;

    // No app instalado, o Supabase já persiste e renova a sessão. Não encerre o
    // login por inatividade: ao reabrir o PWA, a pessoa deve continuar conectada.
    if (estaNoPwaInstalado()) {
      limparUltimaAtividade();
      return;
    }

    let ultimaAtividade = lerUltimaAtividade() ?? Date.now();
    if (ultimaAtividade > Date.now()) ultimaAtividade = Date.now();
    let ultimaGravacao = ultimaAtividade;
    let timeoutId = 0;
    let expirando = false;

    salvarUltimaAtividade(ultimaAtividade);

    const expirarSessao = () => {
      if (expirando) return;
      expirando = true;
      sessaoExpiradaRef.current = user.id;
      setUser(null);
      void authService.logout().catch(() => undefined);
    };

    const programarExpiracao = () => {
      window.clearTimeout(timeoutId);
      const restante = TEMPO_MAXIMO_INATIVIDADE_MS - (Date.now() - ultimaAtividade);
      if (restante <= 0) {
        expirarSessao();
        return;
      }
      timeoutId = window.setTimeout(expirarSessao, restante);
    };

    const registrarAtividade = () => {
      ultimaAtividade = Date.now();
      programarExpiracao();

      // Evita gravações síncronas excessivas durante eventos contínuos como pointermove.
      if (ultimaAtividade - ultimaGravacao >= 1000) {
        ultimaGravacao = ultimaAtividade;
        salvarUltimaAtividade(ultimaAtividade);
      }
    };

    const aoReceberAtividadeDeOutraAba = (event: StorageEvent) => {
      if (event.key !== CHAVE_ULTIMA_ATIVIDADE || !event.newValue) return;
      const timestamp = Number(event.newValue);
      if (!Number.isFinite(timestamp) || timestamp <= ultimaAtividade) return;

      ultimaAtividade = Math.min(timestamp, Date.now());
      ultimaGravacao = ultimaAtividade;
      programarExpiracao();
    };

    const aoVoltarParaAba = () => {
      if (document.visibilityState === 'visible') programarExpiracao();
    };

    const eventosDeAtividade: Array<keyof WindowEventMap> = [
      'pointerdown',
      'pointermove',
      'keydown',
      'wheel',
      'scroll',
      'touchstart',
    ];
    eventosDeAtividade.forEach((evento) => window.addEventListener(evento, registrarAtividade, { passive: true }));
    window.addEventListener('storage', aoReceberAtividadeDeOutraAba);
    document.addEventListener('visibilitychange', aoVoltarParaAba);
    programarExpiracao();

    return () => {
      window.clearTimeout(timeoutId);
      eventosDeAtividade.forEach((evento) => window.removeEventListener(evento, registrarAtividade));
      window.removeEventListener('storage', aoReceberAtividadeDeOutraAba);
      document.removeEventListener('visibilitychange', aoVoltarParaAba);
    };
  }, [user, isDemo]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isDemo,
      iniciarDemonstracao() {
        const demoUser = iniciarDemo();
        setUser(demoUser);
        setIsLoading(false);
        setIsDemo(true);
      },
      trocarUsuarioDemo(id) {
        if (!isDemo) return;
        setUser(selecionarUsuarioDemo(id));
      },
      sairDemonstracao() {
        encerrarDemo();
        setUser(null);
        setIsLoading(true);
        setIsDemo(false);
      },
      async login(usuario, senha) {
        encerrarDemo();
        setIsDemo(false);
        sessaoExpiradaRef.current = null;
        authEstadoVersionRef.current += 1;
        limparUltimaAtividade();
        const sessao = await authService.login(usuario, senha);
        authEstadoVersionRef.current += 1;
        salvarUltimaAtividade(Date.now());
        setUser(sessao);
        setIsLoading(false);
        return sessao;
      },
      async logout() {
        encerrarDemo();
        setIsDemo(false);
        authEstadoVersionRef.current += 1;
        await authService.logout();
        authEstadoVersionRef.current += 1;
        limparUltimaAtividade();
        setUser(null);
        setIsLoading(false);
      },
      async alterarSenha(senhaAtual, novaSenha) {
        await authService.alterarSenha(senhaAtual, novaSenha);
      },
      async salvarPreferenciaModoCor(modo) {
        if (!user || isDemo) return;
        await authService.salvarPreferenciaModoCor(modo);
        setUser((atual) => atual?.id === user.id ? { ...atual, modoCor: modo } : atual);
      },
    }),
    [user, isLoading, isDemo]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de <AuthProvider>.');
  return ctx;
}
