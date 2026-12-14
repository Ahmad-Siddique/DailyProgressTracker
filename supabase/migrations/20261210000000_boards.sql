-- Multiple boards per owner (weekday, weekend, custom).
-- Additive: existing tasks move to an "Everyday" board so nothing is lost.

create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  emoji text not null default '🗂️' check (char_length(emoji) between 1 and 8),
  color text not null default 'slate'
    check (color in ('slate', 'blue', 'violet', 'amber', 'rose', 'emerald', 'teal')),
  days smallint[] not null default '{}',
  follows_day boolean not null default false,
  position text not null,
  archived_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, position),
  constraint boards_days_valid check (days <@ '{1,2,3,4,5,6,7}'::smallint[])
);

create unique index if not exists boards_owner_name_unique
  on public.boards (owner_id, lower(trim(name)))
  where archived_at is null;

alter table public.boards enable row level security;

create policy boards_all_own on public.boards
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop trigger if exists boards_updated_at on public.boards;
create trigger boards_updated_at
  before update on public.boards
  for each row execute function public.set_updated_at();

alter table public.profiles
  add column if not exists default_board_id uuid
    references public.boards (id) on delete set null;

-- One default board per owner, then the default pointer.
insert into public.boards (owner_id, name, emoji, color, position)
select p.id, 'Everyday', '🗂️', 'slate', 'm'
from public.profiles p
where not exists (select 1 from public.boards b where b.owner_id = p.id);

update public.profiles p
set default_board_id = b.id,
    version = p.version + 1
from public.boards b
where b.owner_id = p.id
  and p.default_board_id is null
  and b.archived_at is null
  and b.position = (
    select min(x.position) from public.boards x
    where x.owner_id = p.id and x.archived_at is null
  );

-- Tasks belong to one board.
alter table public.tasks
  add column if not exists board_id uuid references public.boards (id) on delete restrict;

update public.tasks t
set board_id = p.default_board_id
from public.profiles p
where p.id = t.owner_id and t.board_id is null;

update public.tasks t
set board_id = (
  select b.id from public.boards b
  where b.owner_id = t.owner_id and b.archived_at is null
  order by b.position limit 1
)
where t.board_id is null;

alter table public.tasks
  alter column board_id set not null;

alter table public.tasks
  drop constraint if exists tasks_owner_id_status_position_key;

alter table public.tasks
  add constraint tasks_owner_board_status_position_key
  unique (owner_id, board_id, status, position);

drop index if exists public.tasks_owner_status_position_idx;

create index if not exists tasks_owner_board_status_position_idx
  on public.tasks (owner_id, board_id, status, position);

-- Recurring tasks can target a board.
alter table public.recurrence_templates
  add column if not exists board_id uuid references public.boards (id) on delete set null;

create or replace function public.apply_recurrence(
  p_owner_timezone text default 'Asia/Karachi'
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_owner uuid := auth.uid();
  v_today date;
  v_from date;
  v_horizon date;
  v_tpl public.recurrence_templates;
  v_d date;
  v_ins integer := 0;
  v_board uuid;
begin
  if v_owner is null then
    raise exception 'not authenticated';
  end if;

  v_today := (timezone(p_owner_timezone, now()))::date;
  v_from := v_today - 13;

  for v_tpl in
    select * from public.recurrence_templates where owner_id = v_owner
  loop
  v_horizon := v_today + 7;
  if v_tpl.end_date is not null then
    v_horizon := least(v_horizon, v_tpl.end_date);
  end if;
  v_d := greatest(v_tpl.start_date, v_from);
  while v_d <= v_horizon loop
    if v_d >= v_tpl.start_date and (v_tpl.end_date is null or v_d <= v_tpl.end_date) then
      if v_tpl.cadence = 'daily'
         or (
           v_tpl.cadence = 'weekly'
           and extract(isodow from v_d)::int = any(v_tpl.weekdays)
         )
      then
        if not exists (
          select 1 from public.recurrence_skips s
          where s.template_id = v_tpl.id and s.local_date = v_d
        ) and not exists (
          select 1 from public.tasks t
          where t.recurrence_template_id = v_tpl.id
            and t.recurrence_date = v_d
            and t.owner_id = v_owner
        ) then
          v_board := v_tpl.board_id;
          if v_board is null then
            select default_board_id into v_board
            from public.profiles where id = v_owner;
          end if;
          if v_board is null then
            select id into v_board from public.boards
            where owner_id = v_owner and archived_at is null
            order by position limit 1;
          end if;
          if v_board is not null then
            insert into public.tasks (
              owner_id, board_id, title, status, position, local_date,
              recurrence_template_id, recurrence_date, priority, notes
            ) values (
              v_owner, v_board, v_tpl.title, 'todo', v_tpl.position || v_d::text,
              v_d, v_tpl.id, v_d, v_tpl.priority, v_tpl.notes
            );
            v_ins := v_ins + 1;
          end if;
        end if;
      end if;
    end if;
    v_d := v_d + 1;
  end loop;
  end loop;

  return v_ins;
end;
$$;

-- Move a task to another board with the same optimistic version rules.
create or replace function public.move_task_to_board(
  p_task_id uuid,
  p_to_board_id uuid,
  p_to_status text,
  p_position text,
  p_base_version integer
)
returns public.tasks
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_owner uuid := auth.uid();
  v_row public.tasks;
  v_completed timestamptz;
begin
  if v_owner is null then
    raise exception 'not authenticated';
  end if;
  if p_to_status not in ('backlog', 'todo', 'in_progress', 'done') then
    raise exception 'invalid status';
  end if;
  if not exists (
    select 1 from public.boards
    where id = p_to_board_id and owner_id = v_owner and archived_at is null
  ) then
    raise exception 'board not found';
  end if;

  if p_to_status = 'done' then
    v_completed := now();
  else
    v_completed := null;
  end if;

  update public.tasks
  set board_id = p_to_board_id,
      status = p_to_status,
      position = p_position,
      completed_at = v_completed,
      version = version + 1
  where id = p_task_id
    and owner_id = v_owner
    and version = p_base_version
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.tasks
    where id = p_task_id and owner_id = v_owner;
    if v_row.id is null then
      raise exception 'task not found';
    end if;
  end if;

  return v_row;
end;
$$;

-- Delete a board. Tasks must be moved to another board first.
create or replace function public.delete_board(
  p_board_id uuid,
  p_move_to_board_id uuid default null
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_owner uuid := auth.uid();
  v_moved integer := 0;
  v_tasks integer;
begin
  if v_owner is null then
    raise exception 'not authenticated';
  end if;

  if not exists (
    select 1 from public.boards where id = p_board_id and owner_id = v_owner
  ) then
    raise exception 'board not found';
  end if;

  if p_move_to_board_id is not null then
    if p_move_to_board_id = p_board_id then
      raise exception 'choose another board';
    end if;
    if not exists (
      select 1 from public.boards
      where id = p_move_to_board_id and owner_id = v_owner and archived_at is null
    ) then
      raise exception 'target board not found';
    end if;
  end if;

  select count(*) into v_tasks
  from public.tasks
  where board_id = p_board_id and owner_id = v_owner;

  if v_tasks > 0 and p_move_to_board_id is null then
    raise exception 'board still has tasks';
  end if;

  if not exists (
    select 1 from public.boards
    where owner_id = v_owner and archived_at is null and id <> p_board_id
  ) then
    raise exception 'cannot delete the last board';
  end if;

  if p_move_to_board_id is not null then
    update public.tasks
    set board_id = p_move_to_board_id,
        position = 'zz' || substr(md5(id::text || p_board_id::text), 1, 18),
        version = version + 1
    where board_id = p_board_id and owner_id = v_owner;
    get diagnostics v_moved = row_count;

    update public.recurrence_templates
    set board_id = p_move_to_board_id
    where board_id = p_board_id and owner_id = v_owner;
  end if;

  update public.profiles
  set default_board_id = p_move_to_board_id,
      version = version + 1
  where id = v_owner and default_board_id = p_board_id;

  delete from public.boards where id = p_board_id and owner_id = v_owner;

  return v_moved;
end;
$$;

grant execute on function public.move_task_to_board to authenticated;
grant execute on function public.delete_board to authenticated;

-- Profile edits must include the new default board in the version step.
create or replace function public.enforce_profiles_version_step()
returns trigger
language plpgsql
as $$
begin
  if new.version is distinct from old.version then
    if new.version <> old.version + 1 then
      raise exception 'profile_version_step_invalid';
    end if;
    return new;
  end if;
  if row (
    new.timezone,
    new.theme,
    new.display_name,
    new.reporting_currency,
    new.reminders_enabled,
    new.hide_amounts_on_lock_screen,
    new.saved_chats_enabled,
    new.email,
    new.default_board_id
  ) is distinct from row (
    old.timezone,
    old.theme,
    old.display_name,
    old.reporting_currency,
    old.reminders_enabled,
    old.hide_amounts_on_lock_screen,
    old.saved_chats_enabled,
    old.email,
    old.default_board_id
  ) then
    raise exception 'profile_version_required';
  end if;
  return new;
end;
$$;

-- New owners get one board, set as default.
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

  insert into public.boards (owner_id, name, emoji, color, position)
  select p_owner_id, 'Everyday', '🗂️', 'slate', 'm'
  where not exists (
    select 1 from public.boards where owner_id = p_owner_id
  );

  update public.profiles
  set default_board_id = b.id,
      version = version + 1
  from public.boards b
  where profiles.id = p_owner_id
    and b.owner_id = p_owner_id
    and profiles.default_board_id is null
    and b.archived_at is null
    and b.position = (
      select min(x.position) from public.boards x
      where x.owner_id = p_owner_id and x.archived_at is null
    );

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
