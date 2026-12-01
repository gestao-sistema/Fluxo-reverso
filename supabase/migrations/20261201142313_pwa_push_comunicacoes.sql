-- Push nativo para o PWA e eventos de andamento do pedido. O envio usa a mesma
-- Edge Function agendada que já processa a fila de e-mail.
begin;

alter table public.reversa_comunicacoes_etiqueta
  drop constraint if exists reversa_comunicacoes_etiqueta_evento_check;
alter table public.reversa_comunicacoes_etiqueta
  add constraint reversa_comunicacoes_etiqueta_evento_check check (evento in (
    'pedido_criado', 'aprovacao_pendente', 'pedido_aprovado', 'pedido_rejeitado',
    'emissao_pendente', 'etiqueta_disponivel', 'postagem_confirmada', 'recebimento_confirmado',
    'pedido_em_transito', 'pedido_concluido'
  ));

alter table public.reversa_avisos drop constraint if exists reversa_avisos_evento_check;
alter table public.reversa_avisos add constraint reversa_avisos_evento_check check (evento in (
  'pedido_criado', 'aprovacao_pendente', 'pedido_aprovado', 'pedido_rejeitado',
  'etiqueta_disponivel', 'postagem_confirmada', 'recebimento_confirmado',
  'pedido_em_transito', 'pedido_concluido'
));

create table if not exists public.reversa_push_inscricoes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  assinatura jsonb not null,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint reversa_push_assinatura_objeto_check check (jsonb_typeof(assinatura) = 'object')
);

create table if not exists public.reversa_push_fila (
  id uuid primary key default gen_random_uuid(),
  inscricao_id uuid not null references public.reversa_push_inscricoes (id) on delete cascade,
  destinatario_id uuid not null references auth.users (id) on delete cascade,
  solicitacao_id uuid not null references public.solicitacoes_reverso (id) on delete cascade,
  emissao_id uuid references public.reversa_emissoes (id) on delete set null,
  evento text not null check (evento in (
    'pedido_criado', 'pedido_aprovado', 'etiqueta_disponivel',
    'postagem_confirmada', 'pedido_em_transito', 'pedido_concluido'
  )),
  ocorrencia_id uuid not null,
  contexto jsonb not null default '{}'::jsonb,
  status text not null default 'pendente' check (status in (
    'pendente', 'processando', 'enviado', 'falhou', 'erro_permanente',
    'inscricao_expirada', 'evento_obsoleto', 'limite_tentativas'
  )),
  tentativas integer not null default 0 check (tentativas >= 0),
  proxima_tentativa_em timestamptz not null default now(),
  lock_token uuid,
  lock_expira_em timestamptz,
  ultimo_http_status integer,
  ultimo_erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  enviado_em timestamptz,
  constraint reversa_push_fila_lock_check
    check ((status = 'processando') = (lock_token is not null and lock_expira_em is not null)),
  constraint reversa_push_fila_evento_uk unique (inscricao_id, evento, ocorrencia_id)
);

create index if not exists reversa_push_fila_pendentes_idx
  on public.reversa_push_fila (proxima_tentativa_em, criado_em)
  where status in ('pendente', 'falhou');
create index if not exists reversa_push_fila_destinatario_idx
  on public.reversa_push_fila (destinatario_id, criado_em desc);

alter table public.reversa_push_inscricoes enable row level security;
alter table public.reversa_push_fila enable row level security;
revoke all on table public.reversa_push_inscricoes, public.reversa_push_fila
  from public, anon, authenticated, service_role;

-- A inscrição só é gravada pelo próprio usuário autenticado. Ao trocar de conta
-- no mesmo aparelho, a inscrição anterior e sua fila são removidas.
create or replace function public.reversa_salvar_inscricao_push(p_endpoint text, p_assinatura jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null then
    raise exception 'Autenticação necessária.' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or
     jsonb_typeof(p_assinatura) <> 'object' or
     p_assinatura ->> 'endpoint' is distinct from p_endpoint or
     length(coalesce(p_assinatura #>> '{keys,p256dh}', '')) < 20 or
     length(coalesce(p_assinatura #>> '{keys,auth}', '')) < 16 then
    raise exception 'Assinatura push inválida.' using errcode = '22023';
  end if;

  delete from public.reversa_push_inscricoes where endpoint = p_endpoint;
  insert into public.reversa_push_inscricoes (usuario_id, endpoint, assinatura, ativa, atualizado_em)
  values (v_usuario, p_endpoint, p_assinatura, true, now());
end;
$$;
revoke all on function public.reversa_salvar_inscricao_push(text, jsonb) from public, anon;
grant execute on function public.reversa_salvar_inscricao_push(text, jsonb) to authenticated;

create or replace function public.reversa_remover_inscricao_push(p_endpoint text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_removida boolean;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.' using errcode = '42501';
  end if;
  delete from public.reversa_push_inscricoes
   where endpoint = p_endpoint and usuario_id = auth.uid();
  v_removida := found;
  return v_removida;
end;
$$;
revoke all on function public.reversa_remover_inscricao_push(text) from public, anon;
grant execute on function public.reversa_remover_inscricao_push(text) to authenticated;

-- Só o autor recebe push. O endpoint e a chave da inscrição nunca saem do banco.
create or replace function public.reversa_push_enfileirar(
  p_solicitacao_id uuid,
  p_destinatario_id uuid,
  p_evento text,
  p_ocorrencia_id uuid,
  p_emissao_id uuid default null,
  p_contexto jsonb default '{}'::jsonb
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_r public.solicitacoes_reverso;
begin
  if p_evento not in (
    'pedido_criado', 'pedido_aprovado', 'etiqueta_disponivel',
    'postagem_confirmada', 'pedido_em_transito', 'pedido_concluido'
  ) or p_destinatario_id is null or p_ocorrencia_id is null then
    return;
  end if;

  select r.* into v_r from public.solicitacoes_reverso r where r.id = p_solicitacao_id;
  if not found or v_r.solicitado_por is distinct from p_destinatario_id then return; end if;

  insert into public.reversa_push_fila
    (inscricao_id, destinatario_id, solicitacao_id, emissao_id, evento, ocorrencia_id, contexto)
  select s.id, p_destinatario_id, p_solicitacao_id, p_emissao_id, p_evento,
         p_ocorrencia_id, coalesce(p_contexto, '{}'::jsonb)
    from public.reversa_push_inscricoes s
   where s.usuario_id = p_destinatario_id and s.ativa
  on conflict (inscricao_id, evento, ocorrencia_id) do nothing;
end;
$$;
revoke all on function public.reversa_push_enfileirar(uuid, uuid, text, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.reversa_push_de_comunicacao()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.evento not in (
    'pedido_criado', 'pedido_aprovado', 'etiqueta_disponivel', 'postagem_confirmada',
    'pedido_em_transito', 'pedido_concluido'
  ) or new.destinatario_id is null then
    return new;
  end if;

  perform public.reversa_push_enfileirar(
    new.solicitacao_id, new.destinatario_id, new.evento, new.ocorrencia_id,
    new.emissao_id, coalesce(new.contexto, '{}'::jsonb)
  );
  return new;
end;
$$;
revoke all on function public.reversa_push_de_comunicacao() from public, anon, authenticated, service_role;
drop trigger if exists reversa_push_de_comunicacao on public.reversa_comunicacoes_etiqueta;
create trigger reversa_push_de_comunicacao
  after insert on public.reversa_comunicacoes_etiqueta
  for each row execute function public.reversa_push_de_comunicacao();

-- Trânsito e conclusão são reconhecidos quando o rastreio atualiza o pedido.
-- A conclusão manual conserva o e-mail de recebimento já existente, sem duplicar e-mail.
create or replace function public.reversa_comunicacao_apos_status_push()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ocorrencia uuid;
begin
  if new.status = 'em_transito' and new.em_transito_em is not null
     and (old.status is distinct from new.status or old.em_transito_em is distinct from new.em_transito_em) then
    v_ocorrencia := md5('pedido_em_transito:' || new.id::text || ':' || extract(epoch from new.em_transito_em)::text)::uuid;
    perform public.reversa_enfileirar_comunicacao(
      new.id, 'pedido_em_transito', v_ocorrencia, new.solicitado_por, 'email', null,
      jsonb_build_object('transicao_em', new.em_transito_em)
    );
  elsif new.status = 'concluido' and new.concluido_em is not null
        and old.status is distinct from new.status then
    v_ocorrencia := md5('pedido_concluido:' || new.id::text || ':' || extract(epoch from new.concluido_em)::text)::uuid;
    if coalesce(current_setting('app.reversa_recebimento_manual', true), '') = 'sim' then
      perform public.reversa_push_enfileirar(
        new.id, new.solicitado_por, 'pedido_concluido', v_ocorrencia, null,
        jsonb_build_object('transicao_em', new.concluido_em)
      );
      if new.solicitado_por is not null then
        insert into public.reversa_avisos
          (destinatario_id, solicitacao_id, empresa, evento, ocorrencia_id)
        values (new.solicitado_por, new.id, new.empresa, 'pedido_concluido', v_ocorrencia)
        on conflict (destinatario_id, solicitacao_id, evento, ocorrencia_id) do nothing;
      end if;
    else
      perform public.reversa_enfileirar_comunicacao(
        new.id, 'pedido_concluido', v_ocorrencia, new.solicitado_por, 'email', null,
        jsonb_build_object('transicao_em', new.concluido_em)
      );
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.reversa_comunicacao_apos_status_push() from public, anon, authenticated, service_role;
drop trigger if exists reversa_comunicacao_apos_status_push on public.solicitacoes_reverso;
create trigger reversa_comunicacao_apos_status_push
  after update of status, em_transito_em, concluido_em on public.solicitacoes_reverso
  for each row execute function public.reversa_comunicacao_apos_status_push();

-- Reserva/revalida cada push no servidor. Um endpoint expirado desativa apenas
-- aquela inscrição; outros aparelhos da mesma pessoa continuam recebendo.
create or replace function public.reversa_claim_push()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_q public.reversa_push_fila;
  v_s public.reversa_push_inscricoes;
  v_r public.solicitacoes_reverso;
  v_token uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Somente o worker pode reservar notificações push.' using errcode = '42501';
  end if;

  update public.reversa_push_fila q
     set status = case when q.tentativas >= 8 then 'limite_tentativas' else 'falhou' end,
         proxima_tentativa_em = now() + interval '1 minute',
         ultimo_erro = 'Reserva do worker expirou.', lock_token = null, lock_expira_em = null,
         atualizado_em = now()
   where q.status = 'processando' and q.lock_expira_em < now();

  update public.reversa_push_fila q
     set status = 'evento_obsoleto', lock_token = null, lock_expira_em = null, atualizado_em = now()
    from public.reversa_push_inscricoes s, public.solicitacoes_reverso r
   where q.status in ('pendente', 'falhou') and q.inscricao_id = s.id
     and q.solicitacao_id = r.id
     and (not s.ativa or s.usuario_id is distinct from q.destinatario_id
       or r.solicitado_por is distinct from q.destinatario_id
       or not public.reversa_usuario_pode_ler_para_comunicacao(q.destinatario_id, r.id));

  select q.* into v_q
    from public.reversa_push_fila q
    join public.reversa_push_inscricoes s on s.id = q.inscricao_id and s.ativa
    join public.solicitacoes_reverso r on r.id = q.solicitacao_id
   where q.status in ('pendente', 'falhou') and q.tentativas < 8
     and q.proxima_tentativa_em <= now()
     and s.usuario_id = q.destinatario_id
     and r.solicitado_por = q.destinatario_id
     and public.reversa_usuario_pode_ler_para_comunicacao(q.destinatario_id, r.id)
     and case q.evento
       when 'pedido_criado' then true
       when 'pedido_aprovado' then exists (
         select 1 from public.solicitacoes_aprovacoes a
          where a.id = q.ocorrencia_id and a.solicitacao_id = r.id and a.evento = 'aprovada'
       )
       when 'etiqueta_disponivel' then exists (
         select 1 from public.reversa_emissoes e
          where e.id = q.emissao_id and e.solicitacao_id = r.id
            and e.substituida_em is null and e.pdf_path is not null
       )
       when 'postagem_confirmada' then exists (
         select 1 from public.reversa_emissoes e
          where e.id = q.emissao_id and e.solicitacao_id = r.id
            and e.postagem_fonte in ('manual', 'rastreio')
            and e.postagem_confirmada_em = (q.contexto ->> 'transicao_em')::timestamptz
       )
       when 'pedido_em_transito' then r.status in ('em_transito', 'concluido')
         and r.em_transito_em = (q.contexto ->> 'transicao_em')::timestamptz
       when 'pedido_concluido' then r.status = 'concluido'
         and r.concluido_em = (q.contexto ->> 'transicao_em')::timestamptz
       else false
     end
   order by q.criado_em, q.id
   for update of q skip locked
   limit 1;
  if not found then return null; end if;

  v_token := gen_random_uuid();
  update public.reversa_push_fila
     set status = 'processando', lock_token = v_token,
         lock_expira_em = now() + interval '2 minutes', tentativas = tentativas + 1,
         atualizado_em = now()
   where id = v_q.id;
  select s.* into v_s from public.reversa_push_inscricoes s where s.id = v_q.inscricao_id;
  select r.* into v_r from public.solicitacoes_reverso r where r.id = v_q.solicitacao_id;

  return jsonb_build_object(
    'push_id', v_q.id, 'lock_token', v_token, 'evento', v_q.evento,
    'assinatura', v_s.assinatura, 'solicitacao_id', v_r.id,
    'empresa', v_r.empresa, 'cliente_nome', v_r.nome_cliente,
    'cliente_codigo', v_r.codigo_cliente::text
  );
end;
$$;
revoke all on function public.reversa_claim_push() from public, anon, authenticated;
grant execute on function public.reversa_claim_push() to service_role;

create or replace function public.reversa_finalizar_push(
  p_push_id uuid,
  p_lock_token uuid,
  p_aceito boolean,
  p_permanente boolean default false,
  p_http_status integer default null
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_q public.reversa_push_fila;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Somente o worker pode finalizar notificações push.' using errcode = '42501';
  end if;

  select q.* into v_q from public.reversa_push_fila q
   where q.id = p_push_id and q.status = 'processando'
     and q.lock_token = p_lock_token and q.lock_expira_em > now()
   for update;
  if not found then return false; end if;

  if p_http_status in (404, 410) then
    update public.reversa_push_inscricoes set ativa = false, atualizado_em = now()
     where id = v_q.inscricao_id;
    update public.reversa_push_fila
       set status = 'inscricao_expirada', ultimo_http_status = p_http_status,
           ultimo_erro = 'O serviço de push informou que a inscrição expirou.',
           lock_token = null, lock_expira_em = null, atualizado_em = now()
     where inscricao_id = v_q.inscricao_id and status in ('pendente', 'falhou', 'processando');
  elsif p_aceito then
    update public.reversa_push_fila
       set status = 'enviado', enviado_em = now(), ultimo_http_status = p_http_status,
           ultimo_erro = null, lock_token = null, lock_expira_em = null, atualizado_em = now()
     where id = v_q.id;
  elsif p_permanente or v_q.tentativas >= 8 then
    update public.reversa_push_fila
       set status = case when p_permanente then 'erro_permanente' else 'limite_tentativas' end,
           ultimo_http_status = p_http_status, ultimo_erro = 'O serviço de push recusou a mensagem.',
           lock_token = null, lock_expira_em = null, atualizado_em = now()
     where id = v_q.id;
  else
    update public.reversa_push_fila
       set status = 'falhou', proxima_tentativa_em = now() + make_interval(
             mins => least(60, power(2, greatest(v_q.tentativas - 1, 0))::integer)),
           ultimo_http_status = p_http_status, ultimo_erro = 'Falha temporária no serviço de push.',
           lock_token = null, lock_expira_em = null, atualizado_em = now()
     where id = v_q.id;
  end if;
  return true;
end;
$$;
revoke all on function public.reversa_finalizar_push(uuid, uuid, boolean, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.reversa_finalizar_push(uuid, uuid, boolean, boolean, integer) to service_role;

-- Mantém validação de acesso, ocorrência e histórico do worker de e-mail existente.
create or replace function public.reversa_iniciar_comunicacao_etiqueta(
  p_comunicacao_id uuid,
  p_lock_token uuid
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_c public.reversa_comunicacoes_etiqueta;
  v_e public.reversa_emissoes;
  v_r public.solicitacoes_reverso;
  v_u auth.users;
  v_tentativa uuid;
  v_status text;
  v_contexto jsonb;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Somente o worker de comunicacao pode iniciar o envio.' using errcode = '42501';
  end if;

  select c.* into v_c from public.reversa_comunicacoes_etiqueta c
   where c.id = p_comunicacao_id and c.status = 'processando'
     and c.lock_token = p_lock_token and c.lock_expira_em > now()
   for update;
  if not found then return null; end if;

  select r.* into v_r from public.solicitacoes_reverso r where r.id = v_c.solicitacao_id;
  select e.* into v_e from public.reversa_emissoes e where e.id = v_c.emissao_id;
  select u.* into v_u from auth.users u where u.id = v_c.destinatario_id;
  v_contexto := coalesce(v_c.contexto, '{}'::jsonb);
  v_status := null;

  if v_r.id is null then
    v_status := 'evento_obsoleto';
  elsif v_c.destinatario_id is null then
    v_status := 'aguardando_identidade';
  elsif v_u.id is null then
    v_status := 'acesso_revogado';
  elsif v_u.email is null or v_u.email !~* '^[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}$' then
    v_status := 'aguardando_email';
  elsif v_c.evento in ('pedido_criado', 'pedido_aprovado', 'pedido_rejeitado',
                        'etiqueta_disponivel', 'postagem_confirmada', 'recebimento_confirmado',
                        'pedido_em_transito', 'pedido_concluido') then
    if v_r.solicitado_por is distinct from v_c.destinatario_id
       or not public.reversa_usuario_pode_ler_para_comunicacao(v_c.destinatario_id, v_r.id) then
      v_status := 'acesso_revogado';
    elsif v_c.evento in ('pedido_aprovado', 'pedido_rejeitado') and not exists (
      select 1 from public.solicitacoes_aprovacoes a
       where a.id = v_c.ocorrencia_id and a.solicitacao_id = v_r.id
         and a.evento = case v_c.evento when 'pedido_aprovado' then 'aprovada' else 'rejeitada' end
    ) then
      v_status := 'evento_obsoleto';
    elsif v_c.evento = 'etiqueta_disponivel' and (
      v_e.id is null or v_e.substituida_em is not null or v_e.pdf_path is null
    ) then
      v_status := 'emissao_substituida';
    elsif v_c.evento = 'postagem_confirmada' and not coalesce(
      v_e.id is not null and v_e.postagem_fonte in ('manual', 'rastreio')
        and v_e.postagem_confirmada_em = (v_contexto ->> 'transicao_em')::timestamptz,
      false
    ) then
      v_status := 'evento_obsoleto';
    elsif v_c.evento = 'recebimento_confirmado' and not exists (
      select 1 from public.reversa_recebimentos_confirmados rc
       where rc.solicitacao_id = v_r.id
         and rc.confirmado_em = (v_contexto ->> 'transicao_em')::timestamptz
    ) then
      v_status := 'evento_obsoleto';
    elsif v_c.evento = 'pedido_em_transito' and not (
      v_r.status in ('em_transito', 'concluido')
      and v_r.em_transito_em = (v_contexto ->> 'transicao_em')::timestamptz
    ) then
      v_status := 'evento_obsoleto';
    elsif v_c.evento = 'pedido_concluido' and not (
      v_r.status = 'concluido'
      and v_r.concluido_em = (v_contexto ->> 'transicao_em')::timestamptz
    ) then
      v_status := 'evento_obsoleto';
    end if;
  elsif v_c.evento = 'aprovacao_pendente' then
    if not public.reversa_usuario_pode_ler_para_comunicacao(v_c.destinatario_id, v_r.id)
       or not public.reversa_aprovador_pode_decidir(v_c.destinatario_id, v_r.id) then
      v_status := 'aprovacao_indisponivel';
    elsif v_r.aprovacao_status <> 'aguardando_aprovacao'
       or v_r.aprovacao_versao <> (v_contexto ->> 'versao')::integer then
      v_status := 'evento_obsoleto';
    end if;
  elsif v_c.evento = 'emissao_pendente' then
    if not public.reversa_usuario_pode_ler_para_comunicacao(v_c.destinatario_id, v_r.id)
       or not (coalesce(v_u.raw_app_meta_data -> 'telas', '[]'::jsonb) ? 'emitir-etiqueta')
       or not (coalesce(v_u.raw_app_meta_data -> 'empresas_acesso', '[]'::jsonb) ? v_r.empresa) then
      v_status := 'acesso_revogado';
    elsif not (v_r.aprovacao_status = 'aprovada' or v_r.aprovacao_legada)
       or v_r.status not in ('pendente', 'etiqueta_gerada')
       or exists (select 1 from public.reversa_emissoes e
         where e.solicitacao_id = v_r.id and e.substituida_em is null and e.pdf_path is not null) then
      v_status := 'evento_obsoleto';
    end if;
  else
    v_status := 'evento_obsoleto';
  end if;

  if v_status is null and v_c.tentativas >= v_c.max_tentativas then v_status := 'limite_tentativas'; end if;
  if v_status is not null then
    update public.reversa_comunicacoes_etiqueta
       set status = v_status, lock_token = null, lock_expira_em = null, atualizado_em = now()
     where id = v_c.id;
    return null;
  end if;

  v_tentativa := gen_random_uuid();
  insert into public.reversa_comunicacoes_etiqueta_tentativas
    (id, comunicacao_id, lock_token, resultado)
  values (v_tentativa, v_c.id, p_lock_token, 'em_andamento');
  update public.reversa_comunicacoes_etiqueta
     set tentativas = tentativas + 1, atualizado_em = now()
   where id = v_c.id;

  return jsonb_build_object(
    'comunicacao_id', v_c.id, 'tentativa_id', v_tentativa, 'lock_token', p_lock_token,
    'evento', v_c.evento, 'ocorrencia_id', v_c.ocorrencia_id, 'canal', v_c.canal,
    'destinatario_id', v_u.id, 'destinatario_email', v_u.email,
    'emissao_id', v_e.id, 'solicitacao_id', v_r.id, 'empresa', v_r.empresa,
    'setor', v_r.setor, 'cliente_codigo', v_r.codigo_cliente::text,
    'cliente_nome', v_r.nome_cliente, 'motivo', v_r.motivo,
    'data_solicitacao', v_r.data_solicitacao, 'codigo_rastreio', v_e.codigo_rastreio,
    'valida_ate', v_e.valida_ate, 'emitida_em', v_e.emitida_em,
    'justificativa', v_contexto ->> 'justificativa',
    'versao', nullif(v_contexto ->> 'versao', '')::integer,
    'transicao_em', v_contexto ->> 'transicao_em', 'postagem_em', v_contexto ->> 'postagem_em'
  );
end;
$$;
revoke all on function public.reversa_iniciar_comunicacao_etiqueta(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reversa_iniciar_comunicacao_etiqueta(uuid, uuid) to service_role;

-- Amplia os avisos internos existentes para também mostrar trânsito e conclusão.
create or replace function public.reversa_criar_aviso_de_comunicacao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_justificativa text;
  v_versao_texto text;
begin
  if new.destinatario_id is null or new.evento = 'emissao_pendente' then
    return new;
  end if;
  if new.evento not in (
    'pedido_criado', 'aprovacao_pendente', 'pedido_aprovado', 'pedido_rejeitado',
    'etiqueta_disponivel', 'postagem_confirmada', 'recebimento_confirmado',
    'pedido_em_transito', 'pedido_concluido'
  ) then
    return new;
  end if;

  v_justificativa := nullif(btrim(coalesce(new.contexto ->> 'justificativa', '')), '');
  if v_justificativa is null and new.evento in ('pedido_aprovado', 'pedido_rejeitado') then
    select nullif(btrim(coalesce(a.justificativa, '')), '') into v_justificativa
      from public.solicitacoes_aprovacoes a
     where a.id = new.ocorrencia_id;
  end if;
  v_versao_texto := new.contexto ->> 'versao';

  insert into public.reversa_avisos
    (destinatario_id, solicitacao_id, empresa, evento, ocorrencia_id, versao, justificativa)
  values (
    new.destinatario_id, new.solicitacao_id, new.empresa, new.evento, new.ocorrencia_id,
    case when v_versao_texto ~ '^[0-9]{1,9}$' then v_versao_texto::integer end,
    left(v_justificativa, 1000)
  )
  on conflict (destinatario_id, solicitacao_id, evento, ocorrencia_id) do nothing;
  return new;
end;
$$;
revoke all on function public.reversa_criar_aviso_de_comunicacao()
  from public, anon, authenticated, service_role;

commit;
