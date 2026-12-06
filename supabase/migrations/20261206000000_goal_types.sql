-- Typed goals: project, money, habit, learning, health, custom.
-- Additive only: existing goals become project goals. Safe to re-run.

alter table public.goals
  add column if not exists goal_type text not null default 'project'
    check (goal_type in ('project', 'money', 'habit', 'learning', 'health', 'custom')),
  add column if not exists category_label text,
  add column if not exists currency text
    check (currency is null or currency in ('PKR', 'USD')),
  add column if not exists target_minor bigint
    check (target_minor is null or target_minor > 0),
  add column if not exists opening_minor bigint not null default 0
    check (opening_minor >= 0),
  add column if not exists cadence text
    check (cadence is null or cadence in ('daily', 'weekly', 'monthly')),
  add column if not exists start_date date,
  add column if not exists target_value numeric(14, 2)
    check (target_value is null or target_value >= 0),
  add column if not exists unit text,
  add column if not exists priority text
    check (priority is null or priority in ('low', 'normal', 'high')),
  add column if not exists custom_fields jsonb not null default '[]'::jsonb
    check (jsonb_typeof(custom_fields) = 'array');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.goals'::regclass
      and conname = 'goals_id_owner_unique'
  ) then
    alter table public.goals
      add constraint goals_id_owner_unique unique (id, owner_id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.goals'::regclass
      and conname = 'goals_type_fields_check'
  ) then
    alter table public.goals
      add constraint goals_type_fields_check check (
        (goal_type <> 'money' or (currency is not null and target_minor is not null))
        and (goal_type <> 'habit' or cadence is not null)
      );
  end if;
end
$$;

create table if not exists public.goal_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  goal_id uuid not null,
  kind text not null check (kind in ('contribution', 'withdrawal', 'check_in')),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  quantity numeric(14, 2) check (quantity is null or quantity >= 0),
  occurred_on date not null,
  note text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (goal_id, owner_id)
    references public.goals (id, owner_id) on delete cascade,
  check (
    (kind in ('contribution', 'withdrawal') and amount_minor is not null)
    or (kind = 'check_in' and amount_minor is null)
  )
);

create index if not exists goal_entries_goal_occurred_idx
  on public.goal_entries (goal_id, occurred_on desc);
create index if not exists goal_entries_owner_idx on public.goal_entries (owner_id);

alter table public.goal_entries enable row level security;

drop policy if exists goal_entries_all_own on public.goal_entries;
create policy goal_entries_all_own on public.goal_entries
  for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (
      select 1 from public.goals g
      where g.id = goal_id and g.owner_id = auth.uid()
    )
  );

drop trigger if exists goal_entries_updated_at on public.goal_entries;
create trigger goal_entries_updated_at
  before update on public.goal_entries
  for each row execute function public.set_updated_at();
