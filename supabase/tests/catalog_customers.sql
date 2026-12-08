-- Executar depois da migração em um banco de teste. Tudo é revertido.
begin;
insert into auth.users(id, role, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001', 'catalog_customer', 'teste-interno-1@catalogo-xp.invalid', '{"catalog_password_method":"email"}', '{"catalog_password_contact":"teste-catalogo-1@example.com","full_name":"Teste 1","price_tier":1,"customer_code":"CL999"}', now()),
 ('00000000-0000-4000-8000-000000000002', 'catalog_customer', 'teste-interno-2@catalogo-xp.invalid', '{}', '{"catalog_password_contact":"+551155550002","full_name":"Teste 2"}', now());
update auth.users set raw_app_meta_data = '{"catalog_password_method":"phone"}'
where id = '00000000-0000-4000-8000-000000000002';
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000004', 'conta-outro-app@example.com', '{"full_name":"Outra aplicação","signup_source":"orcamento_facil","catalog_password_method":"email"}');
update auth.users set raw_user_meta_data = '{"signup_source":"orcamento_facil"}', email_confirmed_at = now()
where id = '00000000-0000-4000-8000-000000000004';
do $$ begin
  assert not exists (select 1 from public.catalog_customers where id = '00000000-0000-4000-8000-000000000004'), 'Atualizações de usuários de outros aplicativos não criam cadastros';
  assert (select price_tier = 5 and customer_code is null from public.catalog_customers where id = '00000000-0000-4000-8000-000000000001'), 'Metadados não podem conceder tabela ou CL';
  assert (select email = 'teste-catalogo-1@example.com' and not email_verified from public.catalog_customers where id = '00000000-0000-4000-8000-000000000001'), 'E-mail informado continua sem confirmação';
  assert (select phone = '+551155550002' and not phone_verified from public.catalog_customers where id = '00000000-0000-4000-8000-000000000002'), 'Telefone informado continua sem confirmação';
  begin
    insert into auth.users(id, role, email, raw_app_meta_data, raw_user_meta_data)
    values ('00000000-0000-4000-8000-000000000003', 'catalog_customer', 'outro@catalogo-xp.invalid', '{"catalog_password_method":"phone"}', '{"catalog_password_contact":"+551155550002"}');
    raise exception 'Contato duplicado foi aceito';
  exception when unique_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
set local role authenticated;
do $$ begin
  begin
    perform * from public.catalog_customers;
    raise exception 'Usuário do projeto conseguiu acessar os dados privados do catálogo';
  exception when insufficient_privilege then null; end;
  begin
    update public.catalog_customers set price_tier = 1;
    raise exception 'Cliente conseguiu alterar tabela';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.catalog_password_accounts;
    raise exception 'Cliente conseguiu ler dados internos de login';
  exception when insufficient_privilege then null; end;
  begin
    perform public.catalog_password_rate_limit('test', 'test', 'signup');
    raise exception 'Cliente conseguiu chamar o limitador privado';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.catalog_customers(id, full_name) values ('00000000-0000-4000-8000-000000000003', 'Forjado');
    raise exception 'Cliente conseguiu criar perfil manual';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform * from public.catalog_customers;
    raise exception 'Visitante conseguiu listar clientes';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ begin
  for n in 1..10 loop
    assert public.catalog_password_rate_limit('test', 'test', 'signup'), 'Tentativa no limite deveria passar';
  end loop;
  assert not public.catalog_password_rate_limit('test', 'test', 'signup'), 'Limite por contato deve ser aplicado';
  begin
    update public.catalog_customers set price_tier = 2, customer_code = 'CL123' where id = '00000000-0000-4000-8000-000000000001';
    raise exception 'Tabela diferenciada foi liberada sem conferência';
  exception when raise_exception then
    assert sqlerrm = 'catalog_contact_confirmation_required';
  end;
  update public.catalog_customers set price_tier = 2, customer_code = 'CL123', updated_by = 'operador-crm', contact_confirmed_at = clock_timestamp()
    where id = '00000000-0000-4000-8000-000000000001';
  assert (select count(*) = 1 from public.catalog_customer_changes where changed_by = 'operador-crm' and old_tier = 5 and new_tier = 2 and new_customer_code = 'CL123'), 'Alteração precisa de auditoria';
end $$;
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-000000000001';
do $$ begin
  assert (select not email_verified and price_tier = 2 and customer_code = 'CL123' and contact_confirmed_at is not null from public.catalog_customers where id = '00000000-0000-4000-8000-000000000001'), 'Atualização do Auth não altera contato ou condição comercial';
  begin
    update public.catalog_customers set price_tier = 6 where id = '00000000-0000-4000-8000-000000000001';
    raise exception 'Tabela fora da faixa foi aceita';
  exception when check_violation then null; end;
end $$;
rollback;
