-- Board day submissions: daily situation + task snapshot

create table public.board_day_submissions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  local_date date not null,
  situation text,
  snapshot jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, local_date)
);

create index board_day_submissions_owner_date_idx
  on public.board_day_submissions (owner_id, local_date desc);

alter table public.board_day_submissions enable row level security;

create policy board_day_submissions_all_own on public.board_day_submissions
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create trigger board_day_submissions_updated_at
  before update on public.board_day_submissions
  for each row execute function public.set_updated_at();