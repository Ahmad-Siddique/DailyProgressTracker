-- Mandatory tasks and per-missed-task fines.
-- Additive only: existing tasks stay non-mandatory and fines default to zero.

alter table public.tasks
  add column if not exists mandatory boolean not null default false;

alter table public.profiles
  add column if not exists fine_mandatory_minor integer not null default 0
    check (fine_mandatory_minor >= 0),
  add column if not exists fine_other_minor integer not null default 0
    check (fine_other_minor >= 0);
