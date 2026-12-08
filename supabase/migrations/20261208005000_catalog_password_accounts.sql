alter table public.catalog_customers add column contact_confirmed_at timestamptz;
drop policy own_catalog_profile on public.catalog_customers;
revoke select on public.catalog_customers from authenticated;

create table public.catalog_password_accounts (
  customer_id uuid primary key references public.catalog_customers(id) on delete cascade,
  method text not null check (method in ('email', 'phone')),
  contact text not null,
  auth_email text not null unique,
  unique (method, contact)
);
alter table public.catalog_password_accounts enable row level security;
revoke all on public.catalog_password_accounts from public, anon, authenticated;
grant select on public.catalog_password_accounts to service_role;

create table catalog_private.password_rate_limits (
  bucket text primary key,
  expires_at timestamptz not null,
  attempts integer not null
);
alter table catalog_private.password_rate_limits enable row level security;
create index on catalog_private.password_rate_limits (expires_at);

create function public.catalog_password_rate_limit(source_key text, contact_key text, operation text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  source_attempts integer;
  contact_attempts integer;
  cutoff timestamptz := now() + interval '15 minutes';
begin
  if random() < 0.01 then
    delete from catalog_private.password_rate_limits where expires_at < now();
  end if;
  insert into catalog_private.password_rate_limits as limits (bucket, expires_at, attempts)
  values (operation || ':source:' || source_key, cutoff, 1)
  on conflict (bucket) do update set
    expires_at = case when limits.expires_at <= now() then cutoff else limits.expires_at end,
    attempts = case when limits.expires_at <= now() then 1 else least(limits.attempts + 1, 101) end
  returning attempts into source_attempts;
  if source_attempts > (case when operation = 'signup' then 12 else 100 end) then
    return false;
  end if;
  insert into catalog_private.password_rate_limits as limits (bucket, expires_at, attempts)
  values (operation || ':contact:' || contact_key, cutoff, 1)
  on conflict (bucket) do update set
    expires_at = case when limits.expires_at <= now() then cutoff else limits.expires_at end,
    attempts = case when limits.expires_at <= now() then 1 else least(limits.attempts + 1, 11) end
  returning attempts into contact_attempts;
  return contact_attempts <= 10;
end;
$$;
revoke all on function public.catalog_password_rate_limit(text,text,text) from public, anon, authenticated;
grant execute on function public.catalog_password_rate_limit(text,text,text) to service_role;

create or replace function catalog_private.sync_customer_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  password_method text := new.raw_app_meta_data->>'catalog_password_method';
  contact text := new.raw_user_meta_data->>'catalog_password_contact';
begin
  if new.role is distinct from 'catalog_customer' or password_method is null
    or password_method not in ('email', 'phone') then return new; end if;
  -- GoTrue pode gravar app_metadata depois do INSERT inicial, na mesma transação.
  if tg_op = 'UPDATE' and old.raw_app_meta_data->>'catalog_password_method' in ('email', 'phone') then
    return new;
  end if;
  insert into public.catalog_customers (id, full_name, company, email, phone, city, state, address)
  values (new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'Cliente XP'), 120),
    left(coalesce(new.raw_user_meta_data->>'company', ''), 160),
    case when password_method = 'email' then contact end,
    case when password_method = 'phone' then contact else left(new.raw_user_meta_data->>'contact_phone', 30) end,
    left(coalesce(new.raw_user_meta_data->>'city', ''), 100),
    left(upper(coalesce(new.raw_user_meta_data->>'state', '')), 2),
    left(coalesce(new.raw_user_meta_data->>'address', ''), 300));
  insert into public.catalog_password_accounts (customer_id, method, contact, auth_email)
    values (new.id, password_method, contact, new.email);
  return new;
end;
$$;
drop trigger catalog_customer_identity_updated on auth.users;
create trigger catalog_customer_password_provisioned after update of raw_app_meta_data on auth.users
  for each row execute function catalog_private.sync_customer_identity();

create function catalog_private.keep_catalog_auth_email() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.raw_app_meta_data->>'catalog_password_method' in ('email', 'phone') and new.email is distinct from old.email then
    raise exception 'O identificador interno desta conta é fixo.';
  end if;
  return new;
end;
$$;
revoke all on function catalog_private.keep_catalog_auth_email() from public, anon, authenticated;
create trigger catalog_customer_auth_email_fixed before update of email on auth.users
  for each row execute function catalog_private.keep_catalog_auth_email();

-- O projeto de produção cria perfis de equipe para todo usuário de Auth.
-- O endereço interno do catálogo está presente desde o primeiro INSERT de GoTrue.
do $$
begin
  if exists (
    select 1 from pg_trigger where tgrelid = 'auth.users'::regclass
      and tgname = 'on_auth_user_created' and tgfoid = to_regprocedure('public.handle_auth_user()')
  ) then
    create or replace trigger on_auth_user_created after insert on auth.users
      for each row when (coalesce(new.email, '') not like '%@catalogo-xp.invalid')
      execute function public.handle_auth_user();
  end if;
  if exists (
    select 1 from pg_trigger where tgrelid = 'auth.users'::regclass
      and tgname = 'on_auth_user_updated' and tgfoid = to_regprocedure('public.handle_auth_user()')
  ) then
    create or replace trigger on_auth_user_updated after update of email, raw_user_meta_data on auth.users
      for each row when (coalesce(new.email, '') not like '%@catalogo-xp.invalid')
      execute function public.handle_auth_user();
  end if;
end;
$$;

create or replace function catalog_private.audit_customer_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (new.customer_code is not null and new.customer_code is distinct from old.customer_code
        and new.contact_confirmed_at is not distinct from old.contact_confirmed_at)
     or (new.price_tier < 5 and new.price_tier is distinct from old.price_tier and new.contact_confirmed_at is null) then
    raise exception 'catalog_contact_confirmation_required';
  end if;
  new.updated_at = clock_timestamp();
  if (old.price_tier, old.customer_code) is distinct from (new.price_tier, new.customer_code) then
    insert into public.catalog_customer_changes(customer_id, old_tier, new_tier, old_customer_code, new_customer_code, changed_by)
    values (new.id, old.price_tier, new.price_tier, old.customer_code, new.customer_code, new.updated_by);
  end if;
  return new;
end;
$$;
