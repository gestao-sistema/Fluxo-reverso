// Definição da senha para convites e senhas provisórias.
// O token é lido uma única vez e removido da URL; o convite só é verificado quando a pessoa envia a senha.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowRight, CircleAlert, Eye, EyeOff, Loader2, LockKeyhole } from 'lucide-react';
import authService, { MSG_CONVITE_INVALIDO, SENHA_MINIMA_CONVITE } from '../services/authService';
import type { TipoConvite } from '../services/authService';
import { useAuth } from '../context/AuthContext';
import type { Marca } from '../lib/tema';

const AzimeArt = lazy(() => import('./LoginPage').then((page) => ({ default: page.AzimeArt })));
const AlinareArt = lazy(() => import('./ReversoLoginAlinare').then((page) => ({ default: page.AlinareArt })));
const NovitahArt = lazy(() => import('./ReversoLoginNovitah').then((page) => ({ default: page.NovitahArt })));

const VISUAL_DA_MARCA: Record<Marca, {
  raiz: string;
  moldura: string;
  hero: string;
  pause: string;
  paused: string;
  painel: string;
  tema: string;
  formulario: string;
  campo: string;
  entrada: string;
  acao: string;
  rodape: string;
}> = {
  azime: {
    raiz: 'azime-login', moldura: 'azl-shell', hero: 'azl-hero', pause: 'azl-pause', paused: 'azl-paused',
    painel: 'azl-panel', tema: 'azl-theme', formulario: 'azl-form', campo: 'azl-field', entrada: 'azl-input',
    acao: 'azl-cta', rodape: 'azl-foot',
  },
  alinare: {
    raiz: 'alinare-login', moldura: 'all-shell', hero: 'all-hero', pause: 'all-pause', paused: 'all-paused',
    painel: 'all-panel', tema: 'all-theme', formulario: 'all-form', campo: 'all-field', entrada: 'all-input',
    acao: 'all-cta', rodape: 'all-foot',
  },
  novitah: {
    raiz: 'novitah-login', moldura: 'nvl-shell', hero: 'nvl-hero', pause: 'nvl-pause', paused: 'nvl-paused',
    painel: 'nvl-panel', tema: 'nvl-theme', formulario: 'nvl-form', campo: 'nvl-field', entrada: 'nvl-input',
    acao: 'nvl-cta', rodape: 'nvl-foot',
  },
};

const ROTA_LOGIN: Record<Marca, string> = {
  azime: '/login/azime',
  alinare: '/login/alinare',
  novitah: '/login/novitah',
};

const FORMATO_TOKEN = /^[A-Za-z0-9_-]{16,200}$/;

/** Lê o token_hash e o tipo (convite ou definição de senha); outros formatos são links inválidos. */
function lerLinkDaUrl(): { token: string; tipo: TipoConvite } | null {
  const parametros = new URLSearchParams(window.location.search);
  const token = parametros.get('token_hash');
  const tipo = parametros.get('type');
  return token && (tipo === 'invite' || tipo === 'recovery') && FORMATO_TOKEN.test(token) ? { token, tipo } : null;
}

export default function DefinirSenhaPage({ marca = 'azime' }: { marca?: Marca }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const visual = VISUAL_DA_MARCA[marca];
  const [link] = useState(lerLinkDaUrl);
  const [tokenHash, setTokenHash] = useState<string | null>(link?.token ?? null);
  const [convidadoId, setConvidadoId] = useState<string | null>(null);
  const [verificandoSessao, setVerificandoSessao] = useState(!link);
  const [retomada, setRetomada] = useState(false);
  const [linkInvalido, setLinkInvalido] = useState(false);
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [dark, setDark] = useState(false);
  const [paused, setPaused] = useState(false);
  const emEnvio = useRef(false);

  useEffect(() => {
    if (window.location.search || window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (link) return;
    let ativo = true;
    authService.sessaoDeConvitePendente()
      .then((pendente) => {
        if (!ativo || !pendente) return;
        setConvidadoId(pendente.usuarioId);
        setRetomada(true);
      })
      .catch(() => undefined)
      .finally(() => { if (ativo) setVerificandoSessao(false); });
    return () => { ativo = false; };
  }, [link]);

  const semLink = !tokenHash && !convidadoId;
  const painelSemFormulario = !verificandoSessao && (linkInvalido || semLink);

  const sair = async () => {
    await logout();
    navigate(ROTA_LOGIN[marca], { replace: true });
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (emEnvio.current) return;
    setErro('');
    if (senha.length < SENHA_MINIMA_CONVITE) {
      setErro(`A senha deve ter pelo menos ${SENHA_MINIMA_CONVITE} caracteres.`);
      return;
    }
    if (senha !== confirmacao) {
      setErro('As senhas não conferem.');
      return;
    }

    emEnvio.current = true;
    setEnviando(true);
    try {
      let id = convidadoId;
      if (!id) {
        let convite: { usuarioId: string };
        try {
          convite = await authService.validarConvite(tokenHash!, link?.tipo ?? 'invite');
        } catch (falha) {
          // Se o convite já foi aberto, a sessão pendente da própria pessoa ainda pode concluir a senha.
          if (falha instanceof Error && falha.message === MSG_CONVITE_INVALIDO) {
            const pendente = await authService.sessaoDeConvitePendente().catch(() => null);
            if (pendente) {
              setConvidadoId(pendente.usuarioId);
              setTokenHash(null);
              setRetomada(true);
              setErro('Este link já foi usado, mas a sua conta ainda não tem senha. Clique em Salvar senha para concluir.');
              return;
            }
          }
          throw falha;
        }
        id = convite.usuarioId;
        setConvidadoId(id);
        setTokenHash(null);
      }

      await authService.definirSenhaDoConvite(id, senha);
      setSenha('');
      setConfirmacao('');
      toast.success('Senha definida. Bem-vindo ao Reverso.');
      navigate('/', { replace: true });
    } catch (falha) {
      const mensagem = falha instanceof Error ? falha.message : 'Não foi possível concluir. Tente novamente.';
      if (mensagem === MSG_CONVITE_INVALIDO) setLinkInvalido(true);
      else setErro(mensagem);
    } finally {
      emEnvio.current = false;
      setEnviando(false);
    }
  };

  return (
    <div className={`${visual.raiz}${dark ? ' dark' : ''}`}>
      <div className={visual.moldura}>
        <main>
          <section className={`${visual.hero}${paused ? ` ${visual.paused}` : ''}`} aria-label="Identidade da empresa">
            <Suspense fallback={null}>
              {marca === 'azime' ? <div><AzimeArt dark={dark} /></div>
                : marca === 'alinare' ? <AlinareArt />
                  : <NovitahArt />}
            </Suspense>
            <button type="button" className={visual.pause} onClick={() => setPaused((value) => !value)}
              aria-label={paused ? 'Retomar animação' : 'Pausar animação'}>
              {paused ? '▶' : 'Ⅱ'}
            </button>
          </section>
          <section className={visual.painel}>
            <button type="button" className={visual.tema} onClick={() => setDark((value) => !value)}
              aria-label={dark ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={dark ? 'Modo claro' : 'Modo escuro'}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                {dark ? <>
                  <circle cx={12} cy={12} r={4} />
                  <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" />
                </> : <path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z" />}
              </svg>
            </button>
            <div className={visual.formulario}>
              <h1>Defina sua senha</h1>
              {user && (
                <button type="button" onClick={() => void sair()}
                  style={{ display: 'block', border: 0, background: 'transparent', color: 'var(--muted)', padding: 0, margin: '-18px 0 22px', fontSize: 13 }}>
                  Sair sem definir a senha
                </button>
              )}
              {verificandoSessao ? (
                <p role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--muted)' }}>
                  <Loader2 className="spin" size={16} aria-hidden="true" />Verificando o seu acesso…
                </p>
              ) : painelSemFormulario ? (
                <div>
                  <p role="alert" style={{ display: 'flex', gap: 9, color: 'var(--danger)', lineHeight: 1.5 }}>
                    <CircleAlert size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{linkInvalido ? MSG_CONVITE_INVALIDO : 'Abra o link do convite enviado por e-mail. Se recebeu uma senha provisória, entre pelo login para abrir esta etapa.'}</span>
                  </p>
                  <Link to={ROTA_LOGIN[marca]} className={visual.acao} style={{ textDecoration: 'none' }}>
                    Ir para o login <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <form onSubmit={onSubmit} noValidate>
                  {retomada && (
                    <p role="status" style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.5, margin: '-18px 0 22px' }}>
                      Seu acesso está pendente. Defina uma senha própria para continuar.
                    </p>
                  )}
                  {user && !convidadoId && (
                    <p role="status" style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.5, margin: '-18px 0 22px' }}>
                      Há uma pessoa conectada neste navegador. Ao continuar, a sessão será substituída pela do convite.
                    </p>
                  )}
                  <label className={visual.campo} htmlFor="nova-senha">Nova senha
                    <span className={visual.entrada}>
                      <LockKeyhole aria-hidden="true" />
                      <input id="nova-senha" name="password" type={mostrarSenha ? 'text' : 'password'}
                        autoComplete="new-password" value={senha} onChange={(event) => setSenha(event.target.value)}
                        minLength={SENHA_MINIMA_CONVITE} required />
                      <button type="button" onClick={() => setMostrarSenha((value) => !value)}
                        aria-label={mostrarSenha ? 'Ocultar senhas' : 'Exibir senhas'}
                        title={mostrarSenha ? 'Ocultar senhas' : 'Exibir senhas'}>
                        {mostrarSenha ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </button>
                    </span>
                    <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11, fontWeight: 400, marginTop: 7 }}>
                      Mínimo de {SENHA_MINIMA_CONVITE} caracteres.
                    </span>
                  </label>
                  <label className={visual.campo} htmlFor="confirmar-senha">Confirmar senha
                    <span className={visual.entrada}>
                      <LockKeyhole aria-hidden="true" />
                      <input id="confirmar-senha" name="confirm-password" type={mostrarSenha ? 'text' : 'password'}
                        autoComplete="new-password" value={confirmacao} onChange={(event) => setConfirmacao(event.target.value)} required />
                    </span>
                  </label>
                  {erro && (
                    <p role="alert" style={{ display: 'flex', gap: 9, color: 'var(--danger)', fontSize: 13, lineHeight: 1.5 }}>
                      <CircleAlert size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />{erro}
                    </p>
                  )}
                  <button type="submit" disabled={enviando} className={visual.acao}>
                    {enviando ? <Loader2 className="spin" aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}
                    {enviando ? 'Salvando senha' : 'Salvar senha'}
                    {!enviando && <ArrowRight aria-hidden="true" />}
                  </button>
                </form>
              )}
              <div className={visual.rodape}>Reverso</div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
