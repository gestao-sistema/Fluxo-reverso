import type { Marca } from './tema';

const arquivosDaMarca: Record<Marca, { manifesto: string; icone: string; favicon: string; apple: string }> = {
  azime: {
    manifesto: '/manifest-azime.webmanifest',
    icone: '/pwa/azime/app-icon.svg',
    favicon: '/pwa/azime/favicon.ico',
    apple: '/pwa/azime/apple-touch-icon-180x180.png',
  },
  alinare: {
    manifesto: '/manifest-alinare.webmanifest',
    icone: '/pwa/alinare/app-icon.svg',
    favicon: '/pwa/alinare/favicon.ico',
    apple: '/pwa/alinare/apple-touch-icon-180x180.png',
  },
  novitah: {
    manifesto: '/manifest-novitah.webmanifest',
    icone: '/pwa/novitah/app-icon.svg',
    favicon: '/pwa/novitah/favicon.ico',
    apple: '/pwa/novitah/apple-touch-icon-180x180.png',
  },
};

export function atualizarIdentidadePwa(marca: Marca): void {
  const arquivos = arquivosDaMarca[marca];
  const definirHref = (id: string, href: string) => {
    const link = document.getElementById(id) as HTMLLinkElement | null;
    if (link && link.getAttribute('href') !== href) link.href = href;
  };

  definirHref('pwa-manifest', arquivos.manifesto);
  definirHref('pwa-icon-svg', arquivos.icone);
  definirHref('pwa-icon-ico', arquivos.favicon);
  definirHref('pwa-apple-icon', arquivos.apple);
}
