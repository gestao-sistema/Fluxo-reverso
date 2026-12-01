const ORIGEM_PUBLICA_APLICATIVO = 'https://reverso.azime.com.br';

const hostLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1';

/**
 * Uses the public origin when a hosted Edge Function still receives a local APP_BASE_URL.
 * The local Supabase stack keeps localhost for development.
 */
export function appBaseUrlParaAmbiente(env: Record<string, string | undefined>): string | undefined {
  const appBaseUrl = env.APP_BASE_URL;
  if (!appBaseUrl) return undefined;

  try {
    const appUrl = new URL(appBaseUrl);
    const supabaseUrl = new URL(env.SUPABASE_URL ?? '');
    const supabaseHospedado = supabaseUrl.protocol === 'https:' && !hostLocal(supabaseUrl.hostname);

    if (supabaseHospedado && hostLocal(appUrl.hostname)) return ORIGEM_PUBLICA_APLICATIVO;
  } catch {
    // The function-specific validation will continue to reject invalid URLs.
  }

  return appBaseUrl;
}
