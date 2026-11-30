import { defineConfig } from '@vite-pwa/assets-generator/config';

const tamanhos = {
  transparent: {
    sizes: [64, 192, 512],
    favicons: [[48, 'favicon.ico']],
    padding: 0,
    resizeOptions: { fit: 'contain', background: 'transparent' },
  },
  maskable: {
    sizes: [512],
    padding: 0,
    resizeOptions: { fit: 'contain', background: 'transparent' },
  },
  apple: {
    sizes: [180],
    padding: 0,
    resizeOptions: { fit: 'contain', background: 'transparent' },
  },
};

export default defineConfig({
  images: [
    'public/pwa/azime/app-icon.svg',
    'public/pwa/alinare/app-icon.svg',
    'public/pwa/novitah/app-icon.svg',
  ],
  preset: tamanhos,
  manifestIconsEntry: false,
  logLevel: 'silent',
});
