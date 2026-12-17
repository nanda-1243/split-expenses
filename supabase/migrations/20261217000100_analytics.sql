-- Server-side analytics (for the web dashboard / multi-device totals).
-- Same definitions as src/db/queries/analytics.ts (the on-device version).
-- SECURITY INVOKER: RLS limits every query to rows the caller can see, and
-- "me" = every person row the caller has claimed.

create or replace function public.an_period_summary(p_from date, p_to date)
returns table (my_share bigint, personal_share bigint, i_paid bigint, settlements_sent bigint,
               settlements_recv bigint, cash_outflow bigint, expense_count bigint)
language sql stable security invoker set search_path = public as $$
  with me as (select public.my_person_ids() as id),
  sp as (
    select e.group_id, round(s.amount_minor * e.fx_rate_to_base)::bigint amt
    from expenses e join expense_splits s on s.expense_id = e.id
    where e.deleted_at is null and e.spent_on between p_from and p_to and s.person_id in (select id from me)
  ),
  pd as (
    select round(p.amount_minor * e.fx_rate_to_base)::bigint amt
    from expenses e join expense_payers p on p.expense_id = e.id
    where e.deleted_at is null and e.spent_on between p_from and p_to and p.person_id in (select id from me)
  ),
  st as (
    select
      coalesce(sum(round(amount_minor * fx_rate_to_base)) filter (where from_person_id in (select id from me)), 0)::bigint sent,
      coalesce(sum(round(amount_minor * fx_rate_to_base)) filter (where to_person_id   in (select id from me)), 0)::bigint recv
    from settlements
    where deleted_at is null and settled_on between p_from and p_to
  )
  select
    coalesce((select sum(amt) from sp), 0)::bigint,
    coalesce((select sum(amt) from sp where group_id is null), 0)::bigint,
    coalesce((select sum(amt) from pd), 0)::bigint,
    st.sent, st.recv,
    (coalesce((select sum(amt) from pd), 0) + st.sent - st.recv)::bigint,
    (select count(*) from sp)
  from st
$$;

create or replace function public.an_category_breakdown(p_from date, p_to date)
returns table (category_id text, name text, icon text, color text, total bigint, n bigint)
language sql stable security invoker set search_path = public as $$
  select c.id, c.name, c.icon, c.color,
         sum(round(s.amount_minor * e.fx_rate_to_base))::bigint as total, count(*)
  from expenses e
  join expense_splits s on s.expense_id = e.id
  join categories c on c.id = e.category_id
  where e.deleted_at is null and e.spent_on between p_from and p_to
    and s.person_id in (select public.my_person_ids()) and s.amount_minor > 0
  group by c.id
  order by total desc
$$;

-- generate_series fills empty months, so charts never have gaps.
create or replace function public.an_monthly_trend(p_from date, p_to date)
returns table (month date, my_share bigint, i_paid bigint, cash_outflow bigint)
language sql stable security invoker set search_path = public as $$
  with months as (
    select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date as month
  ),
  flows as (
    select date_trunc('month', e.spent_on)::date m, round(s.amount_minor * e.fx_rate_to_base) share, 0::numeric paid, 0::numeric net_settle
    from expenses e join expense_splits s on s.expense_id = e.id
    where e.deleted_at is null and e.spent_on between p_from and p_to and s.person_id in (select public.my_person_ids())
    union all
    select date_trunc('month', e.spent_on)::date, 0, round(p.amount_minor * e.fx_rate_to_base), 0
    from expenses e join expense_payers p on p.expense_id = e.id
    where e.deleted_at is null and e.spent_on between p_from and p_to and p.person_id in (select public.my_person_ids())
    union all
    select date_trunc('month', settled_on)::date, 0, 0,
           case when from_person_id in (select public.my_person_ids()) then round(amount_minor * fx_rate_to_base)
                else -round(amount_minor * fx_rate_to_base) end
    from settlements
    where deleted_at is null and settled_on between p_from and p_to
      and (from_person_id in (select public.my_person_ids()) or to_person_id in (select public.my_person_ids()))
  )
  select m.month,
         coalesce(sum(f.share), 0)::bigint,
         coalesce(sum(f.paid), 0)::bigint,
         coalesce(sum(f.paid) + sum(f.net_settle), 0)::bigint
  from months m left join flows f on f.m = m.month
  group by m.month
  order by m.month
$$;

create or replace function public.an_top_merchants(p_from date, p_to date, p_limit int default 10)
returns table (merchant text, total bigint, n bigint)
language sql stable security invoker set search_path = public as $$
  select max(coalesce(nullif(trim(e.merchant), ''), e.description)),
         sum(round(s.amount_minor * e.fx_rate_to_base))::bigint as total, count(*)
  from expenses e join expense_splits s on s.expense_id = e.id
  where e.deleted_at is null and e.spent_on between p_from and p_to
    and s.person_id in (select public.my_person_ids())
  group by lower(trim(coalesce(nullif(trim(e.merchant), ''), e.description)))
  order by total desc
  limit p_limit
$$;
