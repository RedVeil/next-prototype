-- Signed blobs for closing an expired auction. The unsigned list is what the
-- seller signature is checked against. Neither column changes the round status.

alter table public.auction_rounds
  add column if not exists close_unsigned jsonb,
  add column if not exists close_signed jsonb;

comment on column public.auction_rounds.close_unsigned is
  'Unsigned ticket spends and token destroy waiting for the seller signature.';

comment on column public.auction_rounds.close_signed is
  'Signed close transactions. The round stays open until they validate.';
