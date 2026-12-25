-- Money targets: allowances, committees, investments and other pots.
-- A deposit is an income entry with target_id. A payment is an expense entry
-- with target_id. Target balance = tagged income - tagged expense.

create table if not exists public.money_targets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  kind text not null default 'other'
    check (kind in ('allowance', 'committee', 'investment', 'savings', 'other')),
  currency text not null check (currency in ('PKR', 'USD')),
  archived_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ledger_entries
  add column if not exists target_id uuid references public.money_targets (id) on delete set null;

create index if not exists money_targets_owner_idx
  on public.money_targets (owner_id)
  where archived_at is null;
create index if not exists ledger_entries_owner_target_idx
  on public.ledger_entries (owner_id, target_id)
  where voided_at is null and target_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ledger_entries_target_kind_check'
  ) then
    alter table public.ledger_entries
      add constraint ledger_entries_target_kind_check
      check (target_id is null or kind in ('expense', 'income'));
  end if;
end
$$;

alter table public.money_targets enable row level security;

drop policy if exists money_targets_all_own on public.money_targets;
create policy money_targets_all_own on public.money_targets
  for all to authenticated using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop trigger if exists money_targets_updated_at on public.money_targets;
create trigger money_targets_updated_at before update on public.money_targets
  for each row execute function public.set_updated_at();

-- Tighten ledger RLS so a target must belong to the same owner.
drop policy if exists ledger_entries_all_own on public.ledger_entries;
create policy ledger_entries_all_own on public.ledger_entries
  for all to authenticated using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.accounts a where a.id = account_id and a.owner_id = auth.uid())
    and (category_id is null or exists (
      select 1 from public.categories c where c.id = category_id and c.owner_id = auth.uid()
    ))
    and (target_id is null or exists (
      select 1 from public.money_targets t where t.id = target_id and t.owner_id = auth.uid()
    ))
  );

-- Starter targets for existing owners that have none yet.
insert into public.money_targets (owner_id, name, kind, currency)
select p.id, t.name, t.kind, p.reporting_currency
from public.profiles p
cross join (values
  ('Monthly Allowance', 'allowance'),
  ('Committee', 'committee'),
  ('Investment', 'investment')
) as t(name, kind)
where not exists (
  select 1 from public.money_targets m where m.owner_id = p.id
);

-- New profiles also get the starter targets.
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

  select reporting_currency into cur from public.profiles where id = p_owner_id;
  if cur is null then
    cur := 'PKR';
  end if;

  if not exists (select 1 from public.money_targets where owner_id = p_owner_id) then
    insert into public.money_targets (owner_id, name, kind, currency) values
      (p_owner_id, 'Monthly Allowance', 'allowance', cur),
      (p_owner_id, 'Committee', 'committee', cur),
      (p_owner_id, 'Investment', 'investment', cur);
  end if;

  if exists (select 1 from public.accounts where owner_id = p_owner_id limit 1) then
    return;
  end if;

  insert into public.categories (owner_id, name, kind) values
    (p_owner_id, 'Food', 'expense'),
    (p_owner_id, 'Salary', 'income');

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
