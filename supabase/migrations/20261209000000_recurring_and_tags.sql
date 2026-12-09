-- Recurring expense rules and expense tags.
-- Additive only: existing ledger rows keep an empty tag list and no rule.

alter table public.ledger_entries
  add column if not exists tags text[] not null default '{}',
  add column if not exists recurring_id uuid;

create table if not exists public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  account_id uuid not null,
  category_id uuid not null references public.categories (id) on delete restrict,
  description text,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency in ('PKR', 'USD')),
  day_of_month smallint not null check (day_of_month between 1 and 31),
  start_on date not null,
  active boolean not null default true,
  last_posted_on date,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (account_id, owner_id) references public.accounts (id, owner_id)
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ledger_entries_recurring_fk'
  ) then
    alter table public.ledger_entries
      add constraint ledger_entries_recurring_fk
      foreign key (recurring_id)
      references public.recurring_expenses (id)
      on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'ledger_entries_tags_max'
  ) then
    alter table public.ledger_entries
      add constraint ledger_entries_tags_max
      check (cardinality(tags) <= 8);
  end if;
end
$$;

-- One posted row per rule per day, even if two tabs post at the same time.
create unique index if not exists ledger_entries_recurring_day_unique
  on public.ledger_entries (recurring_id, occurred_on);

create index if not exists recurring_expenses_owner_active_idx
  on public.recurring_expenses (owner_id, active);

create index if not exists ledger_entries_tags_idx
  on public.ledger_entries using gin (tags);

alter table public.recurring_expenses enable row level security;

drop policy if exists recurring_expenses_all_own on public.recurring_expenses;
create policy recurring_expenses_all_own on public.recurring_expenses
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
