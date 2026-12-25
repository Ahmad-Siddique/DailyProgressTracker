-- Theme presets: allow built-in theme ids on profiles.theme.
-- Legacy light, dark and system stay valid so old rows and clients keep working.

alter table public.profiles drop constraint if exists profiles_theme_check;
alter table public.profiles
  add constraint profiles_theme_check
  check (theme in (
    'system',
    'light',
    'dark',
    'sandstone',
    'ink',
    'aurora',
    'neon-tokyo',
    'sakura',
    'emerald',
    'ocean',
    'sunset',
    'dracula',
    'nord',
    'lavender',
    'espresso',
    'royal',
    'matrix'
  ));
