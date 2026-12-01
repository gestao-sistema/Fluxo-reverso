import { supabase } from '../lib/supabase';

export async function salvarInscricaoPush(subscription: PushSubscription): Promise<void> {
  const dados = subscription.toJSON();
  if (!dados.endpoint || !dados.keys?.p256dh || !dados.keys.auth) {
    throw new Error('O navegador não forneceu uma assinatura de notificações válida.');
  }

  const { error } = await supabase.rpc('reversa_salvar_inscricao_push', {
    p_endpoint: dados.endpoint,
    p_assinatura: dados,
  });
  if (error) throw new Error('Não foi possível salvar a inscrição de notificações.');
}

export async function removerInscricaoPush(endpoint: string): Promise<void> {
  const { error } = await supabase.rpc('reversa_remover_inscricao_push', { p_endpoint: endpoint });
  if (error) throw new Error('Não foi possível remover a inscrição de notificações.');
}
