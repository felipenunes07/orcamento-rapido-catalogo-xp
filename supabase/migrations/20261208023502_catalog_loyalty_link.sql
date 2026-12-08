alter table public.catalog_customers
  add column crm_customer_id uuid,
  add column pricing_mode text check (pricing_mode in ('automatic', 'manual')),
  add constraint catalog_customer_pin_requires_contact
    check (crm_customer_id is null or (customer_code is not null and contact_confirmed_at is not null)),
  add constraint catalog_automatic_uses_default
    check (pricing_mode is distinct from 'automatic' or price_tier = 5);

alter table public.catalog_customer_changes
  add column old_crm_customer_id uuid,
  add column new_crm_customer_id uuid,
  add column old_pricing_mode text,
  add column new_pricing_mode text;

create or replace function catalog_private.audit_customer_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if ((new.customer_code is not null and new.customer_code is distinct from old.customer_code)
        or (new.crm_customer_id is not null and new.crm_customer_id is distinct from old.crm_customer_id))
        and new.contact_confirmed_at is not distinct from old.contact_confirmed_at
     or (new.price_tier < 5 and new.price_tier is distinct from old.price_tier and new.contact_confirmed_at is null) then
    raise exception 'catalog_contact_confirmation_required';
  end if;
  if new.customer_code is distinct from old.customer_code and new.crm_customer_id is not distinct from old.crm_customer_id then
    new.crm_customer_id = null;
  end if;
  new.updated_at = clock_timestamp();
  if (old.price_tier, old.customer_code, old.crm_customer_id, old.pricing_mode)
     is distinct from (new.price_tier, new.customer_code, new.crm_customer_id, new.pricing_mode) then
    insert into public.catalog_customer_changes(
      customer_id, old_tier, new_tier, old_customer_code, new_customer_code, changed_by,
      old_crm_customer_id, new_crm_customer_id, old_pricing_mode, new_pricing_mode
    ) values (
      new.id, old.price_tier, new.price_tier, old.customer_code, new.customer_code, new.updated_by,
      old.crm_customer_id, new.crm_customer_id, old.pricing_mode, new.pricing_mode
    );
  end if;
  return new;
end;
$$;
