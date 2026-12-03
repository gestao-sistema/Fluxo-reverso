import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import RotaAposentada from './components/auth/RotaAposentada';
import { homeDoUsuario } from './lib/perfil';
import AdminLayout from './components/admin/AdminLayout';
import Ambiente from './components/shell/Ambiente';
import { TemaProvider } from './context/TemaContext';
import { PwaProvider } from './context/PwaContext';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const AlinareLoginPage = lazy(() => import('./pages/ReversoLoginAlinare'));
const NovitahLoginPage = lazy(() => import('./pages/ReversoLoginNovitah'));
const DefinirSenhaPage = lazy(() => import('./pages/DefinirSenhaPage'));
const SemAcessoPage = lazy(() => import('./pages/SemAcessoPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ListPage = lazy(() => import('./pages/ListPage'));
const UsuariosPage = lazy(() => import('./pages/UsuariosPage'));
const AlinareFormPage = lazy(() => import('./pages/AlinareFormPage'));
const NovitahFormPage = lazy(() => import('./pages/NovitahFormPage'));
const NcListPage = lazy(() => import('./pages/NcListPage'));
const NcFormPage = lazy(() => import('./pages/NcFormPage'));
const NcPainelPage = lazy(() => import('./pages/NcPainelPage'));
const NcListasPage = lazy(() => import('./pages/NcListasPage'));
const FilaOperacionalPage = lazy(() => import('./pages/FilaOperacionalPage'));
const ApprovalQueuePage = lazy(() => import('./pages/ApprovalQueuePage'));
const MeusPedidosPage = lazy(() => import('./pages/MeusPedidosPage'));
const ComunicacoesPage = lazy(() => import('./pages/ComunicacoesPage'));
const LixeiraPage = lazy(() => import('./pages/LixeiraPage'));

/** Mantém o redirecionamento original conforme as telas autorizadas do perfil. */
function HomeRedirect() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div className="estado-carregando" role="status" aria-label="Restaurando sessão" />;
  return <Navigate to={user ? homeDoUsuario(user) : '/login/azime'} replace />;
}

/** PWA abre na rota de login; uma sessão já válida deve ir direto para o sistema. */
function LoginRedirect({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading || !user) return <>{children}</>;
  return <Navigate to={homeDoUsuario(user)} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      {/* Tema lê o perfil (AuthProvider) e a rota (BrowserRouter) */}
      <TemaProvider>
      {/* Ambiente de fundo: montado uma vez, fora de <Routes>, persiste entre as rotas */}
      <Ambiente />
      {/* Avisos (padrão visual, seção 19.1): centro inferior, vidro denso, 5200 ms; no celular sobem acima da barra de ações */}
      <Toaster
        position="bottom-center"
        containerClassName="toaster-padrao"
        toastOptions={{
          duration: 5200,
          style: {
            // Material do padrão (vidro denso): inline, porque a biblioteca aplica fundo próprio no elemento
            background: 'linear-gradient(180deg, var(--glass-sheen), transparent 42%), var(--glass-bg-strong)',
            border: '1px solid var(--glass-border)',
            boxShadow: 'inset 0 1px 0 var(--glass-edge), inset 0 -1px 0 var(--glass-edge-low), var(--glass-shadow)',
            backdropFilter: 'blur(calc(var(--glass-blur) + 10px)) saturate(var(--glass-sat))',
            WebkitBackdropFilter: 'blur(calc(var(--glass-blur) + 10px)) saturate(var(--glass-sat))',
            fontFamily: 'var(--font)',
            fontSize: '14px',
            fontWeight: 500,
            borderRadius: '18px',
            padding: '12px 14px',
            maxWidth: 'min(600px, calc(100vw - 32px))',
            color: 'var(--text)',
          },
          success: { iconTheme: { primary: 'var(--ok)', secondary: 'var(--ok-soft)' } },
          error: { iconTheme: { primary: 'var(--danger)', secondary: 'var(--danger-soft)' } },
        }}
      />
      <PwaProvider>
        <Suspense fallback={<div className="estado-carregando" role="status" aria-label="Carregando tela" />}>
        <Routes>
          <Route path="/login/azime" element={<LoginRedirect><LoginPage /></LoginRedirect>} />
          <Route path="/login/alinare" element={<LoginRedirect><AlinareLoginPage /></LoginRedirect>} />
          <Route path="/login/novitah" element={<LoginRedirect><NovitahLoginPage /></LoginRedirect>} />
          {/* Uma página de senha por marca; o convite escolhe a rota pelo domínio do e-mail de login. */}
          <Route path="/definir-senha/azime" element={<DefinirSenhaPage marca="azime" />} />
          <Route path="/definir-senha/alinare" element={<DefinirSenhaPage marca="alinare" />} />
          <Route path="/definir-senha/novitah" element={<DefinirSenhaPage marca="novitah" />} />
          {/* Compatibilidade para convites antigos e sessões pendentes. */}
          <Route path="/definir-senha" element={<DefinirSenhaPage />} />
          <Route path="/sem-acesso" element={<ProtectedRoute><SemAcessoPage /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute><AdminLayout /></ProtectedRoute>}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<ProtectedRoute verificarConvite={false} telas={['dashboard-geral', 'dashboard-alinare', 'dashboard-novitah']}><DashboardPage /></ProtectedRoute>} />
            <Route path="lista" element={<ProtectedRoute verificarConvite={false} telas={['lista-geral', 'lista-alinare', 'lista-novitah']}><ListPage /></ProtectedRoute>} />
            <Route path="kanban" element={<RotaAposentada destinos={[
              { to: '/admin/lista', telas: ['lista-geral', 'lista-alinare', 'lista-novitah'], parametros: { empresa: 'empresa' } },
              { to: '/admin/etiquetas', telas: ['emitir-etiqueta'] },
            ]} />} />
            <Route path="usuarios" element={<ProtectedRoute verificarConvite={false} telas={['usuarios']}><UsuariosPage /></ProtectedRoute>} />
            <Route path="lixeira" element={<ProtectedRoute verificarConvite={false} telas={['usuarios']}><LixeiraPage /></ProtectedRoute>} />
            {/* Capacidade administrativa; a autorização real é conferida nas RPCs do banco */}
            <Route path="comunicacoes" element={<ProtectedRoute verificarConvite={false} telas={['usuarios']}><ComunicacoesPage /></ProtectedRoute>} />
            <Route path="relatorios" element={<RotaAposentada destinos={[
              { to: '/admin/dashboard', telas: ['dashboard-geral', 'dashboard-alinare', 'dashboard-novitah'], parametros: { empresa: 'empresa', inicio: 'dataInicio', fim: 'dataFim' } },
              { to: '/admin/lista', telas: ['lista-geral', 'lista-alinare', 'lista-novitah'], parametros: { empresa: 'empresa', inicio: 'dataInicio', fim: 'dataFim' } },
            ]} />} />
            <Route path="aprovacoes" element={<ProtectedRoute verificarConvite={false} telas={['aprovar-reversa']}><ApprovalQueuePage /></ProtectedRoute>} />
            <Route path="meus-pedidos" element={<ProtectedRoute verificarConvite={false} telas={['formulario-alinare', 'formulario-novitah', 'nc-edit']}><MeusPedidosPage /></ProtectedRoute>} />
            <Route path="etiquetas" element={<ProtectedRoute verificarConvite={false} telas={['emitir-etiqueta']}><FilaOperacionalPage /></ProtectedRoute>} />
            <Route path="checkin" element={<RotaAposentada destinos={[
              { to: '/admin/etiquetas', telas: ['emitir-etiqueta'] },
              { to: '/admin/lista', telas: ['lista-geral', 'lista-alinare', 'lista-novitah'] },
            ]} />} />
            {/* Formulário de reversa: aberto pelo formulário da empresa ou a partir de uma NC */}
            <Route path="alinare" element={<ProtectedRoute verificarConvite={false} telas={['formulario-alinare', 'nc-edit']}><AlinareFormPage /></ProtectedRoute>} />
            <Route path="novitah" element={<ProtectedRoute verificarConvite={false} telas={['formulario-novitah', 'nc-edit']}><NovitahFormPage /></ProtectedRoute>} />
            <Route path="nc" element={<ProtectedRoute verificarConvite={false} telas={['nc', 'nc-edit']}><NcListPage /></ProtectedRoute>} />
            <Route path="nc/nova" element={<ProtectedRoute verificarConvite={false} telas={['nc-edit']}><NcFormPage /></ProtectedRoute>} />
            <Route path="nc/painel" element={<ProtectedRoute verificarConvite={false} telas={['nc', 'nc-edit']}><NcPainelPage /></ProtectedRoute>} />
            <Route path="nc/listas" element={<ProtectedRoute verificarConvite={false} telas={['usuarios']}><NcListasPage /></ProtectedRoute>} />
            <Route path="nc/:id" element={<ProtectedRoute verificarConvite={false} telas={['nc', 'nc-edit']}><NcFormPage /></ProtectedRoute>} />
          </Route>
          <Route path="/alinare" element={<Navigate to="/admin/alinare" replace />} />
          <Route path="/novitah" element={<Navigate to="/admin/novitah" replace />} />
          <Route path="/azime" element={<Navigate to="/login/azime" replace />} />
          <Route path="/" element={<HomeRedirect />} />
          <Route path="*" element={<HomeRedirect />} />
        </Routes>
        </Suspense>
      </PwaProvider>
      </TemaProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
