-- Default money categories for existing owners (idempotent, no deletes or renames).

insert into public.categories (owner_id, name, kind)
select p.id, c.name, c.kind
from public.profiles p
cross join (
  values
    ('Groceries', 'expense'),
    ('Dining out', 'expense'),
    ('Transport', 'expense'),
    ('Rent', 'expense'),
    ('Utilities', 'expense'),
    ('Shopping', 'expense'),
    ('Health', 'expense'),
    ('Education', 'expense'),
    ('Entertainment', 'expense'),
    ('Subscriptions', 'expense'),
    ('Family', 'expense'),
    ('Charity', 'expense'),
    ('Other', 'expense'),
    ('Salary', 'income'),
    ('Freelance', 'income'),
    ('Business', 'income'),
    ('Investments', 'income'),
    ('Gifts', 'income'),
    ('Other income', 'income')
) as c(name, kind)
where not exists (
  select 1
  from public.categories x
  where x.owner_id = p.id
    and x.kind = c.kind
    and lower(trim(x.name)) = lower(c.name)
);

-- New owners get the same set. Keep the account/savings seed idempotent too.
create or replace function public.seed_owner_defaults_for(p_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cur text;
  month_start date;
  deadline_month date;
begin
  if not exists (select 1 from public.profiles where id = p_owner_id) then
    return;
  end if;

  insert into public.categories (owner_id, name, kind)
  select p_owner_id, c.name, c.kind
  from (
    values
      ('Groceries', 'expense'),
      ('Dining out', 'expense'),
      ('Transport', 'expense'),
      ('Rent', 'expense'),
      ('Utilities', 'expense'),
      ('Shopping', 'expense'),
      ('Health', 'expense'),
      ('Education', 'expense'),
      ('Entertainment', 'expense'),
      ('Subscriptions', 'expense'),
      ('Family', 'expense'),
      ('Charity', 'expense'),
      ('Other', 'expense'),
      ('Salary', 'income'),
      ('Freelance', 'income'),
      ('Business', 'income'),
      ('Investments', 'income'),
      ('Gifts', 'income'),
      ('Other income', 'income')
  ) as c(name, kind)
  where not exists (
    select 1
    from public.categories x
    where x.owner_id = p_owner_id
      and x.kind = c.kind
      and lower(trim(x.name)) = lower(c.name)
  );

  if exists (select 1 from public.accounts where owner_id = p_owner_id limit 1) then
    return;
  end if;

  select reporting_currency into cur from public.profiles where id = p_owner_id;
  if cur is null then
    cur := 'PKR';
  end if;

  insert into public.accounts (owner_id, name, currency, opening_balance_minor)
  values (p_owner_id, 'Cash', cur, 0);

  month_start := date_trunc('month', now())::date;
  deadline_month := (month_start + interval '11 months')::date;

  insert into public.savings_funds (
    owner_id,
    name,
    kind,
    currency,
    target_minor,
    start_month,
    deadline_month
  ) values (
    p_owner_id,
    'General savings',
    'general',
    cur,
    100000,
    month_start,
    deadline_month
  );
end;
$$;
