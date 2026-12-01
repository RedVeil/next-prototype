-- The organisation ledger account is the connected wallet. Platform multisigs,
-- bot seeds, and the rows that only those accounts could sign are removed.

alter table public.organisations
  add column if not exists xrpl_address text;

update public.organisations as organisation
set xrpl_address = identity.xrpl_address
from public.organisation_members as member
join public.identities as identity on identity.id = member.identity_id
where organisation.id = member.organisation_id
  and organisation.xrpl_address is null
  and identity.xrpl_address is not null
  and identity.xrpl_address ~ '^r[1-9A-HJ-NP-Za-km-z]{24,34}$'
  and (
    select count(*)
    from public.organisation_members as sibling
    where sibling.organisation_id = organisation.id
  ) = 1
  and not exists (
    select 1
    from public.organisations as other
    where other.id <> organisation.id
      and other.xrpl_address = identity.xrpl_address
  );

create unique index if not exists organisations_xrpl_address
  on public.organisations (xrpl_address)
  where xrpl_address is not null;

-- Unfinished auctions stored a multisig as the seller account.
update public.auction_tickets
set offer_id = null
where round_id in (select id from public.auction_rounds where status <> 'settled');

delete from public.sale_orders
where offer_id in (
  select offer.id
  from public.invoice_offers as offer
  join public.auction_rounds as round on round.id = offer.round_id
  where round.status <> 'settled'
);

delete from public.sale_orders
where status <> 'succeeded'
  and invoice_id in (select invoice_id from public.auction_rounds where status <> 'settled');

delete from public.invoice_offers
where round_id in (select id from public.auction_rounds where status <> 'settled');

delete from public.auction_notices
where round_id in (select id from public.auction_rounds where status <> 'settled');

delete from public.auction_invitations
where round_id in (select id from public.auction_rounds where status <> 'settled');

delete from public.auction_tickets
where round_id in (select id from public.auction_rounds where status <> 'settled');

delete from public.auction_rounds
where status <> 'settled';

-- The issuance id encodes the account that created it. In-progress tokens were
-- created by the multisig, and a later auction would reuse that issuer.
update public.organisation_invoices as invoice
set mpt_issuance_id = null
where invoice.mpt_issuance_id is not null
  and invoice.buyer_organisation_id is null
  and not exists (
    select 1
    from public.auction_rounds as round
    where round.invoice_id = invoice.id
      and round.status = 'settled'
  )
  and not exists (
    select 1
    from public.sale_orders as sale
    where sale.invoice_id = invoice.id
      and sale.status = 'succeeded'
  );

drop function if exists public.finish_invoice_repayment(uuid);

drop table if exists public.org_multisig_destinations;
drop table if exists public.org_multisig_signers;
drop table if exists public.bots;
drop table if exists public.provision_secrets;
drop table if exists public.multisigs;
drop table if exists public.team_signer_keys;

drop table if exists public.ledger_jobs;
drop table if exists public.deposits;
drop table if exists public.withdrawals;
drop table if exists public.reservations;
drop table if exists public.invoice_nfts;
drop table if exists public.payouts;
drop table if exists public.multisig_signers;
drop table if exists public.multisig_authorized_senders;
drop table if exists public.bot_wallets;
drop table if exists public.multisig_accounts;

drop table if exists public.organisation_cash_movements;
drop table if exists public.repayment_orders;
