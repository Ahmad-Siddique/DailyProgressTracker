-- Monthly boards: a separate board type whose tasks and records belong to one month (YYYY-MM).

alter table public.boards
  add column if not exists kind text not null default 'daily'
  check (kind in ('daily', 'monthly'));

alter table public.tasks
  add column if not exists month text
  check (month is null or month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

create index if not exists tasks_owner_board_month_idx
  on public.tasks (owner_id, board_id, month);

-- Monthly board tasks always carry a month; daily board tasks never do.
create or replace function public.tasks_enforce_board_month()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_month text;
begin
  select kind into v_kind from public.boards where id = new.board_id;
  if v_kind = 'monthly' then
    if new.month is null then
      select to_char(timezone(coalesce(p.timezone, 'Asia/Karachi'), now()), 'YYYY-MM')
        into v_month
      from public.profiles p
      where p.id = new.owner_id;
      new.month := coalesce(v_month, to_char(now(), 'YYYY-MM'));
    end if;
  else
    new.month := null;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_enforce_board_month on public.tasks;
create trigger tasks_enforce_board_month
  before insert or update on public.tasks
  for each row execute function public.tasks_enforce_board_month();

-- Month submissions: a frozen monthly snapshot plus a short summary.
create table if not exists public.board_month_submissions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  summary text,
  snapshot jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, board_id, month)
);

create index if not exists board_month_submissions_owner_board_idx
  on public.board_month_submissions (owner_id, board_id, month desc);

alter table public.board_month_submissions enable row level security;

create policy board_month_submissions_all_own on public.board_month_submissions
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop trigger if exists board_month_submissions_updated_at on public.board_month_submissions;
create trigger board_month_submissions_updated_at
  before update on public.board_month_submissions
  for each row execute function public.set_updated_at();
