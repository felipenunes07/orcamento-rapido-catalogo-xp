-- Aplicar no projeto do CATÁLOGO, nunca no banco do CRM.
create schema if not exists catalog_private;
revoke all on schema catalog_private from public, anon, authenticated;

create table public.catalog_customers (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 120),
  company text not null default '',
  email text,
  phone text,
  email_verified boolean not null default false,
  phone_verified boolean not null default false,
  city text not null default '',
  state text not null default '',
  address text not null default '',
  price_tier smallint not null default 5 check (price_tier between 1 and 5),
  customer_code text check (customer_code is null or length(customer_code) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create index catalog_customers_customer_code_idx on public.catalog_customers(customer_code);
create index catalog_customers_created_idx on public.catalog_customers(created_at desc, id);
alter table public.catalog_customers enable row level security;
revoke all on public.catalog_customers from public, anon, authenticated;
grant select on public.catalog_customers to authenticated;
grant all on public.catalog_customers to service_role;
create policy own_catalog_profile on public.catalog_customers for select to authenticated
  using ((select auth.uid()) = id);

create table public.catalog_customer_changes (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.catalog_customers(id) on delete cascade,
  old_tier smallint not null,
  new_tier smallint not null,
  old_customer_code text,
  new_customer_code text,
  changed_by text,
  changed_at timestamptz not null default now()
);
alter table public.catalog_customer_changes enable row level security;
revoke all on public.catalog_customer_changes from public, anon, authenticated;
grant select, insert on public.catalog_customer_changes to service_role;
grant usage, select on sequence public.catalog_customer_changes_id_seq to service_role;

-- A função só é executada pelo gatilho. Metadados do cliente nunca definem tabela ou CL.
create function catalog_private.sync_customer_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.catalog_customers (id, full_name, company, email, phone, email_verified, phone_verified, city, state, address)
  values (new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'Cliente XP'), 120),
    left(coalesce(new.raw_user_meta_data->>'company', ''), 160),
    new.email, coalesce(nullif(new.phone, ''), left(new.raw_user_meta_data->>'contact_phone', 30)),
    new.email_confirmed_at is not null, new.phone_confirmed_at is not null,
    left(coalesce(new.raw_user_meta_data->>'city', ''), 100),
    left(upper(coalesce(new.raw_user_meta_data->>'state', '')), 2),
    left(coalesce(new.raw_user_meta_data->>'address', ''), 300))
  on conflict (id) do update set email = excluded.email, phone = excluded.phone,
    email_verified = excluded.email_verified, phone_verified = excluded.phone_verified;
  return new;
end;
$$;
revoke all on function catalog_private.sync_customer_identity() from public, anon, authenticated;
create trigger catalog_customer_created after insert on auth.users
  for each row execute function catalog_private.sync_customer_identity();
create trigger catalog_customer_identity_updated after update of email, phone, email_confirmed_at, phone_confirmed_at on auth.users
  for each row execute function catalog_private.sync_customer_identity();

create function catalog_private.audit_customer_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = clock_timestamp();
  if (old.price_tier, old.customer_code) is distinct from (new.price_tier, new.customer_code) then
    insert into public.catalog_customer_changes(customer_id, old_tier, new_tier, old_customer_code, new_customer_code, changed_by)
    values (new.id, old.price_tier, new.price_tier, old.customer_code, new.customer_code, new.updated_by);
  end if;
  return new;
end;
$$;
revoke all on function catalog_private.audit_customer_change() from public, anon, authenticated;
create trigger catalog_customer_audit before update on public.catalog_customers
  for each row execute function catalog_private.audit_customer_change();

insert into public.catalog_customers(id, full_name, company, email, phone, email_verified, phone_verified, city, state, address)
select id, left(coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), 'Cliente XP'), 120),
  left(coalesce(raw_user_meta_data->>'company', ''), 160), email,
  coalesce(nullif(phone, ''), left(raw_user_meta_data->>'contact_phone', 30)),
  email_confirmed_at is not null, phone_confirmed_at is not null,
  left(coalesce(raw_user_meta_data->>'city', ''), 100), left(upper(coalesce(raw_user_meta_data->>'state', '')), 2),
  left(coalesce(raw_user_meta_data->>'address', ''), 300)
from auth.users on conflict (id) do nothing;
