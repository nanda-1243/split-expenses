-- Deposits: money one member hands another up front (e.g. for a trip kitty). A deposit is a
-- settlement row, so it moves balances but is never spending. source_expense_id is the expense it
-- was first entered as (soft reference: that expense is soft-deleted, and may arrive later).
-- sync_apply_row / sync_pull work from the table's columns, so they need no change.
alter table public.settlements
  add column if not exists kind text not null default 'settle_up' check (kind in ('settle_up', 'deposit')),
  add column if not exists source_expense_id uuid;
