import { createECDH } from 'node:crypto';

const curva = createECDH('prime256v1');
curva.generateKeys();
const publica = curva.getPublicKey();
const privada = curva.getPrivateKey();

console.log(JSON.stringify({
  VITE_VAPID_PUBLIC_KEY: publica.toString('base64url'),
  VAPID_PUBLIC_KEY: publica.toString('base64url'),
  VAPID_PRIVATE_KEY: privada.toString('base64url'),
  VAPID_SUBJECT: 'mailto:suporte@seudominio.com.br',
}, null, 2));
