-- The auction signs with the user's wallet and settles in the request.
-- These objects belong to the earlier queue, ticket hold, and party tables.

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
drop function if exists public.set_own_bot_paused(boolean);
drop trigger if exists investors_lock_xrpl_address on public.investors;
drop function if exists public.prevent_investor_xrpl_address_change();

drop function if exists public.accept_invoice_sale(uuid, uuid, uuid, numeric, date, numeric, numeric);
drop function if exists public.expire_open_sale_orders();
drop function if exists public.claim_next_sale_order();
drop function if exists public.hold_outer_auction_ticket(uuid);
drop function if exists public.release_held_auction_ticket(uuid);

alter table public.invoice_offers
  drop column if exists outer_ticket_id;

drop table if exists public.auction_tickets cascade;

-- Policies on one of these tables read the others. CASCADE removes those
-- policies. It does not remove a table that merely points at the one being dropped.
drop table if exists public.portfolio_snapshots cascade;
drop table if exists public.bucket_purchases cascade;
drop table if exists public.offers cascade;
drop table if exists public.sale_perfections cascade;
drop table if exists public.risk_assessments cascade;
drop table if exists public.invoices cascade;
drop table if exists public.company_invoice_filters cascade;
drop table if exists public.buyers cascade;
drop table if exists public.buckets cascade;
drop table if exists public.investors cascade;
drop table if exists public.companies cascade;
drop table if exists public.profiles cascade;
drop table if exists public.platform_settings cascade;
drop table if exists public.service_heartbeats cascade;

drop function if exists public.is_admin() cascade;
