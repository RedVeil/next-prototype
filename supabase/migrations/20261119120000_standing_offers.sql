-- Standing offers replace the per-investor ticket pool.
-- outer_ticket_id stays for rounds that already stored a ticket batch.
-- offer_sequence is the OfferCreate sequence OfferCancel submits.

alter table public.invoice_offers
  alter column outer_ticket_id drop not null;

alter table public.invoice_offers
  add column offer_sequence bigint;

comment on column public.invoice_offers.offer_sequence is
  'Sequence of the investor OfferCreate. OfferCancel uses this as OfferSequence.';

alter table public.auction_invitations
  add column prepared jsonb;

comment on column public.auction_invitations.prepared is
  'Unsigned bid transactions waiting for the investor signature. Cleared after the offer validates.';
