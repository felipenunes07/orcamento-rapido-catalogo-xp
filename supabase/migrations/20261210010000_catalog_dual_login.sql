-- Both identifiers resolve to one password account. Keep original logins on historical conflicts.
create table public.catalog_login_identifiers (
  method text not null check(method in ('email','phone')),
  contact text not null,
  customer_id uuid not null references public.catalog_password_accounts(customer_id) on delete cascade,
  primary key(method,contact)
);
alter table public.catalog_login_identifiers enable row level security;
revoke all on public.catalog_login_identifiers from public,anon,authenticated;
grant select on public.catalog_login_identifiers to service_role;

create function catalog_private.national_phone(value text) returns text
language sql immutable strict set search_path='' as $$
  select case when digits ~ '^[1-9][0-9]{9,10}$' then digits
              when digits ~ '^55[1-9][0-9]{9,10}$' then substr(digits,3) end
  from (select regexp_replace(value,'[^0-9]','','g') as digits) p;
$$;

insert into public.catalog_login_identifiers(method,contact,customer_id)
select method,case when method='phone' then catalog_private.national_phone(contact) else lower(trim(contact)) end,customer_id
from public.catalog_password_accounts;

with candidates as (
  select a.customer_id,'phone' as method,catalog_private.national_phone(c.phone) as contact
  from public.catalog_password_accounts a join public.catalog_customers c on c.id=a.customer_id where a.method='email'
  union all
  select a.customer_id,'email',nullif(lower(trim(c.email)),'')
  from public.catalog_password_accounts a join public.catalog_customers c on c.id=a.customer_id where a.method='phone'
), counted as (
 select *,count(*) over(partition by method,contact) as owners from candidates where contact is not null
)
insert into public.catalog_login_identifiers(method,contact,customer_id)
select method,contact,customer_id from counted where owners=1 on conflict do nothing;

create function catalog_private.register_login_identifiers() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.catalog_customers; mail text;
begin
 select * into strict p from public.catalog_customers where id=new.customer_id;
 if new.method='phone' then
   select nullif(lower(trim(raw_user_meta_data->>'contact_email')),'') into mail from auth.users where id=new.customer_id;
   if mail is not null then update public.catalog_customers set email=mail where id=new.customer_id; end if;
 else mail:=new.contact; end if;
 if mail is not null then insert into public.catalog_login_identifiers values ('email',mail,new.customer_id); end if;
 if p.phone is not null and p.phone<>'' then
   insert into public.catalog_login_identifiers values ('phone',catalog_private.national_phone(p.phone),new.customer_id);
 end if;
 return new;
end;
$$;
create trigger register_login_identifiers after insert on public.catalog_password_accounts
for each row execute function catalog_private.register_login_identifiers();
