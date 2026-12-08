alter table public.catalog_customers add column price_column text
  check (price_column is null or (price_column in ('0', '-1', '-2', '5%', '3%')
    and price_tier = 5 and pricing_mode is not distinct from 'manual' and contact_confirmed_at is not null));
alter table public.catalog_customer_changes
  add column old_price_column text, add column new_price_column text;

create or replace function catalog_private.audit_customer_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if ((new.customer_code is not null and new.customer_code is distinct from old.customer_code)
        or (new.crm_customer_id is not null and new.crm_customer_id is distinct from old.crm_customer_id))
        and new.contact_confirmed_at is not distinct from old.contact_confirmed_at
     or (new.price_column is not null and new.price_column is distinct from old.price_column and new.contact_confirmed_at is null)
     or (new.price_tier < 5 and new.price_tier is distinct from old.price_tier and new.contact_confirmed_at is null) then
    raise exception 'catalog_contact_confirmation_required';
  end if;
  if new.customer_code is distinct from old.customer_code and new.crm_customer_id is not distinct from old.crm_customer_id then
    new.crm_customer_id = null;
  end if;
  new.updated_at = clock_timestamp();
  if (old.price_tier, old.customer_code, old.crm_customer_id, old.pricing_mode, old.price_column)
     is distinct from (new.price_tier, new.customer_code, new.crm_customer_id, new.pricing_mode, new.price_column) then
    insert into public.catalog_customer_changes(
      customer_id, old_tier, new_tier, old_customer_code, new_customer_code, changed_by,
      old_crm_customer_id, new_crm_customer_id, old_pricing_mode, new_pricing_mode, old_price_column, new_price_column
    ) values (
      new.id, old.price_tier, new.price_tier, old.customer_code, new.customer_code, new.updated_by,
      old.crm_customer_id, new.crm_customer_id, old.pricing_mode, new.pricing_mode, old.price_column, new.price_column
    );
  end if;
  return new;
end;
$$;

-- The CRM supplies the displayed row version. Lock it before deleting the catalog login.
create function public.delete_catalog_login(account_id uuid, expected_version timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.catalog_customers
    where id = account_id and updated_at = expected_version for update;
  if not found then return false; end if;
  delete from auth.users where id = account_id and role = 'catalog_customer';
  return found;
end;
$$;
revoke all on function public.delete_catalog_login(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.delete_catalog_login(uuid, timestamptz) to service_role;
