# PWA: instalação, sessão, atualização e notificações

## Instalação e sessão

O app oferece instalação/adicionar à tela inicial, com nome e ícones conforme a marca da conta. Ele precisa estar publicado em HTTPS. No PWA instalado, o login do Supabase permanece salvo e não é encerrado pelo limite de 10 minutos de inatividade usado no navegador. A pessoa ainda pode sair pelo menu da conta.

## Atualização automática

O service worker verifica a versão publicada, ativa a versão nova e recarrega o app automaticamente. Não é necessário baixar outra versão pela loja. A atualização chega quando o aparelho consegue acessar o domínio e o navegador verifica o service worker.

## Uso sem conexão

O app guarda o shell (HTML, JavaScript, CSS, ícones e outros arquivos estáticos) para abrir a estrutura das telas sem internet. Os pedidos, consultas e alterações continuam dependendo de conexão com o Supabase; o sistema ainda não guarda operações para sincronizar depois.

## Notificações

O Reverso envia notificações nativas do navegador/PWA para cada celular inscrito. A entrega não depende de Outlook nem de e-mail. As tentativas de e-mail existentes pelo Power Automate continuam para os demais usuários.

## Eventos

O autor do pedido pode receber push quando a solicitação é registrada, aprovada, a etiqueta é emitida, a postagem é confirmada, o pedido entra em trânsito e o pedido é concluído. Os eventos também aparecem no sino interno do sistema. Cada aparelho inscrito recebe sua própria notificação; desativar em um aparelho não desativa os outros.

## Configuração do servidor

1. Gere um par VAPID com `npm run pwa:push:keys`. A chave pública vai para o build do site; a chave privada fica somente nos secrets da Edge Function. Use um endereço real de suporte no `VAPID_SUBJECT` do JSON gerado.
2. Defina `VITE_VAPID_PUBLIC_KEY` nas variáveis do frontend antes do build. Essa chave é pública. Faça novo build/deploy depois de alterá-la.
3. Configure na Edge Function `comunicacao-etiqueta` os secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`. Use o mesmo par gerado no passo 1. Nunca grave a chave privada no frontend, no `.env.example` ou no repositório.
4. Aplique as migrations pelo processo habitual do projeto e publique a função `comunicacao-etiqueta`. O pacote `web-push` é baixado pela configuração Deno da própria função.
5. Habilite o worker a cada 5 minutos seguindo [agendamento-worker-comunicacao.md](./agendamento-worker-comunicacao.md). O worker processa push mesmo com o transporte de e-mail em modo simulado; e-mail/Teams continuam sob o controle `ETIQUETA_TRANSPORTE`. Sem VAPID configurado, as inscrições ficam na fila sem serem retiradas.

A migration cria as tabelas de inscrição/fila com acesso fechado ao navegador. O app grava e remove a inscrição por RPC autenticada; o servidor valida se o pedido ainda pertence ao usuário antes de enviar. Erros temporários são repetidos com backoff. Inscrições expiradas (HTTP 404/410) são desativadas.

## Ativação no aparelho

O site precisa estar publicado em HTTPS. Entre com a conta da vendedora no celular e, no menu da conta, toque em **Ativar notificações do celular** e permita as notificações.

- **Android:** use Chrome; adicionar o Reverso à tela inicial deixa o acesso com aparência de app e facilita a configuração.
- **iPhone/iPad:** abra no Safari, escolha **Compartilhar → Adicionar à Tela de Início**, abra pelo ícone e então ative as notificações no menu da conta. Web Push no iOS/iPadOS requer 16.4 ou superior e o app adicionado à tela inicial.

Se a permissão foi bloqueada, altere-a nas configurações do site no navegador e tente ativar novamente. O navegador solicita a permissão apenas após a pessoa tocar no botão.
