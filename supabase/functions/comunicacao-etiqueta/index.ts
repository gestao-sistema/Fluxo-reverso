import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.3';
import webpush from 'web-push';
import { criarWorker } from './worker.ts';
import { appBaseUrlParaAmbiente } from '../_shared/app-base-url.ts';
import { fetchSemBearerDaChave, obterChaveSupabase } from '../_shared/supabase-keys.ts';

// Ponto de entrada da Edge Function de notificações dos pedidos (Power Automate: Outlook e Teams).
// Segredos vêm somente do ambiente do servidor; a lógica do worker fica em worker.ts (testável fora do Deno).
// Não lê as variáveis de SMTP nem as dos convites: convites e senha usam outra função e outro controle.
const ENV_NAMES = [
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS', 'ETIQUETA_TRANSPORTE', 'POWER_AUTOMATE_FLOW_URL',
  'POWER_AUTOMATE_TENANT_ID', 'POWER_AUTOMATE_CLIENT_ID', 'POWER_AUTOMATE_CLIENT_SECRET',
  'POWER_AUTOMATE_SCOPE', 'APP_BASE_URL',
] as const;

const env: Record<string, string | undefined> = {};
for (const nome of ENV_NAMES) env[nome] = Deno.env.get(nome) ?? undefined;
for (const nome of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) {
  env[nome] = Deno.env.get(nome) ?? undefined;
}
env.APP_BASE_URL = appBaseUrlParaAmbiente(env);
env.SUPABASE_SECRET_KEY = obterChaveSupabase({ get: (name: string) => env[name] }, 'secret') ?? '';

const tratar = criarWorker({
  env,
  fetch: (...argumentos) => fetch(...argumentos),
  log: (mensagem, detalhe) => console.error(mensagem, detalhe ?? ''),
  criarCliente: () => createClient(env.SUPABASE_URL ?? '', env.SUPABASE_SECRET_KEY ?? '', {
    global: { fetch: fetchSemBearerDaChave(env.SUPABASE_SECRET_KEY ?? '') },
    auth: { autoRefreshToken: false, persistSession: false },
  }),
  enviarPush: async (assinatura, payload) => {
    try {
      const resposta = await webpush.sendNotification(
        assinatura as unknown as Parameters<typeof webpush.sendNotification>[0],
        JSON.stringify(payload),
        {
          vapidDetails: {
            subject: env.VAPID_SUBJECT ?? '',
            publicKey: env.VAPID_PUBLIC_KEY ?? '',
            privateKey: env.VAPID_PRIVATE_KEY ?? '',
          },
          TTL: 86400,
          timeout: 10000,
          urgency: 'normal',
        },
      );
      return resposta.statusCode ?? 201;
    } catch (erro) {
      const statusCode = (erro as { statusCode?: unknown }).statusCode;
      return typeof statusCode === 'number' ? statusCode : 0;
    }
  },
});

Deno.serve(tratar);
