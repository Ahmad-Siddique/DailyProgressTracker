-- Payment method on money entries. Existing rows default to Easypaisa.

alter table public.ledger_entries
  add column if not exists payment_method text not null default 'Easypaisa';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ledger_entries_payment_method_check'
  ) then
    alter table public.ledger_entries
      add constraint ledger_entries_payment_method_check
      check (payment_method in ('Cash', 'Easypaisa', 'Meezan', 'Nayapay', 'Sadapay', 'Jazzcash'));
  end if;
end
$$;
