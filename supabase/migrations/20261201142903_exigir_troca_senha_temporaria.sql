-- Permite que contas criadas com senha provisória troquem a senha antes de usar o sistema.
-- O marcador fica em raw_app_meta_data (app_metadata), gravado somente pelo servidor.
begin;

create or replace function public.convite_senha_pendente()
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return false;
  end if;

  return exists (
    select 1
      from auth.users u
     where u.id = auth.uid()
       and u.email_confirmed_at is not null
       and (
         coalesce(u.raw_app_meta_data ->> 'exigir_troca_senha', 'false') = 'true'
         or (
           coalesce(u.encrypted_password, '') = ''
           and exists (
             select 1
               from public.convites_acesso c
              where c.usuario_id = u.id
           )
         )
       )
  );
end;
$$;

revoke all on function public.convite_senha_pendente() from public, anon;
grant execute on function public.convite_senha_pendente() to authenticated, service_role;

commit;
