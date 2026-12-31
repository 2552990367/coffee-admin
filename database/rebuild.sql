-- For a NEW isolated Supabase project only. Limit membership to invited staff.
begin;
create table coffee_materials(id text primary key,name text,unit text,unit_cost numeric);
create table coffee_products(id text primary key,name text,group_name text,regular_price numeric,cost_price numeric,recipes jsonb);
create table coffee_expenses(id text primary key,paid_on date,primary_type text,secondary_type text,tertiary_type text,store_name text,channel text,buyer text,item_name text,amount numeric,source_name text,details jsonb);
create table coffee_expense_types(id uuid primary key default gen_random_uuid(),parent_id uuid references coffee_expense_types(id),name text,level int,sort_order int,keywords jsonb);
create table coffee_sales_records(id text primary key,sales_month text,product_name text,specification text,store_name text,category text,sales_quantity numeric,sales_amount numeric,return_quantity numeric,refund_amount numeric,net_sales_quantity numeric,net_sales_amount numeric);
do $$ declare t text;begin
foreach t in array array['coffee_products','coffee_materials','coffee_expenses','coffee_expense_types','coffee_sales_records'] loop
execute format('alter table public.%I add created_at timestamptz default now(), add updated_at timestamptz default now()',t);
execute format('alter table public.%I enable row level security',t);
execute format('revoke all on public.%I from public,anon,authenticated',t);
execute format('grant select,insert,update,delete on public.%I to authenticated',t);
execute format('create policy staff on public.%I for all to authenticated using ((auth.jwt()->''app_metadata''->>''coffee_staff'')=''true'') with check ((auth.jwt()->''app_metadata''->>''coffee_staff'')=''true'')',t);
end loop;end $$;
create function public.replace_coffee_expense_types(p_tree jsonb) returns void language plpgsql security invoker set search_path=public as $$
declare a jsonb;b jsonb;c jsonb;i uuid;j uuid;n int:=0;
begin
if jsonb_typeof(p_tree) is distinct from 'array' then raise exception 'expected array';end if;
delete from coffee_expense_types where true;
for a in select value from jsonb_array_elements(p_tree) loop
n:=n+1;insert into coffee_expense_types(name,level,sort_order) values(a->>'name',1,n) returning id into i;
for b in select value from jsonb_array_elements(a->'children') loop
n:=n+1;insert into coffee_expense_types(name,level,sort_order,parent_id) values(b->>'name',2,n,i) returning id into j;
for c in select value from jsonb_array_elements(b->'children') loop
n:=n+1;insert into coffee_expense_types(name,level,sort_order,parent_id,keywords) values(c->>'name',3,n,j,c->'keywords');
end loop;end loop;end loop;
end $$;
create function public.replace_coffee_sales_records(p_records jsonb) returns int language plpgsql security invoker set search_path=public as $$
begin
if jsonb_typeof(p_records) is distinct from 'array' then raise exception 'expected array';end if;
delete from coffee_sales_records where true;
insert into coffee_sales_records(id,sales_month,product_name,specification,store_name,category,sales_quantity,sales_amount,return_quantity,refund_amount,net_sales_quantity,net_sales_amount)
select coalesce(v->>'id',gen_random_uuid()::text),v->>'month',v->>'productName',v->>'spec',v->>'salesUnit',v->>'category',(v->>'salesQuantity')::numeric,(v->>'salesAmount')::numeric,(v->>'returnQuantity')::numeric,(v->>'refundAmount')::numeric,(v->>'netSalesQuantity')::numeric,(v->>'netSalesAmount')::numeric from jsonb_array_elements(p_records) as rows_in(v);
return jsonb_array_length(p_records);
end $$;
revoke execute on function public.replace_coffee_sales_records(jsonb),public.replace_coffee_expense_types(jsonb) from public,anon;
grant execute on function public.replace_coffee_sales_records(jsonb),public.replace_coffee_expense_types(jsonb) to authenticated;
commit;
