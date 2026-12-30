-- Time of day on a payment, like expenses.spent_time: wall-clock 'HH:MM', null = no time given, which is
-- every payment saved before this. No function changes: pulls send the whole row, and a push writes only
-- the columns it holds (sync_apply_row), so apps up to build 31, which don't know the column, keep the
-- time that is stored when they change a payment.
alter table public.settlements add column if not exists settled_time text
  constraint settlements_settled_time_check check (settled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
