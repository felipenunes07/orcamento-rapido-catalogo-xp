-- Executar depois da migração em um banco de teste. Tudo é revertido.
begin;
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000001', 'teste-catalogo-1@example.com', '{"signup_source":"orcamento_facil","full_name":"Teste 1","price_tier":1,"customer_code":"CL999"}'),
 ('00000000-0000-4000-8000-000000000002', 'teste-catalogo-2@example.com', '{"signup_source":"orcamento_facil","full_name":"Teste 2"}');
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000004', 'conta-outro-app@example.com', '{"full_name":"Outra aplicação"}');
update auth.users set raw_user_meta_data = '{"signup_source":"orcamento_facil"}', email_confirmed_at = now()
where id = '00000000-0000-4000-8000-000000000004';
do $$ begin
  assert not exists (select 1 from public.catalog_customers where id = '00000000-0000-4000-8000-000000000004'), 'Atualizações de usuários de outros aplicativos não criam cadastros';
  assert (select price_tier = 5 and customer_code is null from public.catalog_customers where id = '00000000-0000-4000-8000-000000000001'), 'Metadados não podem conceder tabela ou CL';
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
set local role authenticated;
do $$ begin
  assert (select count(*) = 1 from public.catalog_customers), 'Cliente deve ler apenas a própria conta';
  begin
    update public.catalog_customers set price_tier = 1;
    raise exception 'Cliente conseguiu alterar tabela';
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
update public.catalog_customers set price_tier = 2, customer_code = 'CL123', updated_by = 'operador-crm'
 where id = '00000000-0000-4000-8000-000000000001';
do $$ begin
  assert (select count(*) = 1 from public.catalog_customer_changes where changed_by = 'operador-crm' and old_tier = 5 and new_tier = 2 and new_customer_code = 'CL123'), 'Alteração precisa de auditoria';
end $$;
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-000000000001';
do $$ begin
  assert (select email_verified and price_tier = 2 and customer_code = 'CL123' from public.catalog_customers where id = '00000000-0000-4000-8000-000000000001'), 'Confirmar identidade não pode redefinir a tabela';
  begin
    update public.catalog_customers set price_tier = 6 where id = '00000000-0000-4000-8000-000000000001';
    raise exception 'Tabela fora da faixa foi aceita';
  exception when check_violation then null; end;
end $$;
rollback;
