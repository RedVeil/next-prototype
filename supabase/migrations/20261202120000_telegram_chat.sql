alter table public.identities
  add column telegram_chat_id text,
  add column telegram_notifications boolean not null default false;

alter table public.identities
  add constraint identities_telegram_chat_id_check
  check (telegram_chat_id is null or telegram_chat_id ~ '^-?[0-9]{1,20}$');

comment on column public.identities.telegram_chat_id is
  'Telegram chat id for auction notices. Null until the member saves one.';

comment on column public.identities.telegram_notifications is
  'When true, auction notices are sent to telegram_chat_id. The bot token stays in the server environment.';
