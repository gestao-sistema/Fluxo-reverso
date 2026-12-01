import { Bell, BellOff } from 'lucide-react';
import { usePwa } from '../../context/PwaContext';

export default function PwaNotificationsButton({ onActivate }: { onActivate?: () => void }) {
  const { pushConfigurado, pushAtivo, ativarNotificacoes, desativarNotificacoes, atualizandoPush } = usePwa();
  if (!pushConfigurado) return null;

  const ativa = pushAtivo === true;
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={ativa}
      disabled={atualizandoPush}
      onClick={() => {
        onActivate?.();
        void (ativa ? desativarNotificacoes() : ativarNotificacoes());
      }}
      className="menu-item"
    >
      {ativa ? <BellOff size={16} aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
      {atualizandoPush ? 'Atualizando notificações…' : ativa ? 'Desativar notificações do celular' : 'Ativar notificações do celular'}
    </button>
  );
}
