import { Download } from 'lucide-react';
import { usePwa } from '../../context/PwaContext';

interface Props {
  variant?: 'compact' | 'menu';
  onActivate?: () => void;
}

export default function PwaInstallButton({ variant = 'compact', onActivate }: Props) {
  const { instalado, instalar } = usePwa();
  if (instalado) return null;

  const ativar = () => {
    void instalar();
    onActivate?.();
  };

  if (variant === 'menu') {
    return (
      <button type="button" role="menuitem" onClick={ativar} className="menu-item">
        <Download size={16} aria-hidden="true" />
        Instalar app
      </button>
    );
  }

  return (
    <button
      type="button"
      className="icon-btn"
      onClick={ativar}
      aria-label="Instalar app ou adicionar à tela inicial"
      title="Instalar app"
    >
      <Download size={19} aria-hidden="true" />
    </button>
  );
}
