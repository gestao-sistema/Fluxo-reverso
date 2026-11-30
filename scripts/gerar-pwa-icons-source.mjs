import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(fileURLToPath(new URL('..', import.meta.url)));
const marcas = [
  { id: 'azime', arquivo: 'azime-monograma.png', fundo: '#e4e5e8' },
  { id: 'alinare', arquivo: 'alinare-monograma.png', fundo: '#f0ebe4' },
  { id: 'novitah', arquivo: 'novitah-monograma.png', fundo: '#f2e8e2' },
];

for (const marca of marcas) {
  const origem = resolve(raiz, 'public', 'marcas', marca.arquivo);
  const destino = resolve(raiz, 'public', 'pwa', marca.id);
  const monograma = (await readFile(origem)).toString('base64');
  await mkdir(destino, { recursive: true });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${marca.fundo}"/>
  <image x="64" y="64" width="384" height="384" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${monograma}"/>
</svg>
`;
  await writeFile(resolve(destino, 'app-icon.svg'), svg, 'utf8');
}

console.log('Fontes dos ícones PWA atualizadas.');
