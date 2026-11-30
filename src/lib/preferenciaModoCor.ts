import type { ModoCor } from '../types';

export const CHAVE_MODO_COR = 'flowdesk.modo-cor';
export const EVENTO_MODO_COR = 'flowdesk:modo-cor';
const CONSULTA_SISTEMA = '(prefers-color-scheme: light)';

/** Retorna a escolha explícita salva neste navegador, sem usar o tema do sistema como escolha. */
export function lerPreferenciaModoCor(): ModoCor | null {
  try {
    const valor = localStorage.getItem(CHAVE_MODO_COR);
    return valor === 'claro' || valor === 'escuro' ? valor : null;
  } catch {
    return null;
  }
}

export function lerModoCor(): ModoCor {
  return lerPreferenciaModoCor()
    ?? (window.matchMedia?.(CONSULTA_SISTEMA).matches ? 'claro' : 'escuro');
}

/** Atualiza a escolha local imediatamente; a conta sincroniza pelo AuthProvider. */
export function definirModoCor(modo: ModoCor): void {
  try {
    localStorage.setItem(CHAVE_MODO_COR, modo);
  } catch {
    // A escolha ainda vale nesta aba se o navegador bloquear o armazenamento.
  }
  window.dispatchEvent(new CustomEvent<ModoCor>(EVENTO_MODO_COR, { detail: modo }));
}
