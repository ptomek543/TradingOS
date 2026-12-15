-- App keys use camelCase (e.g. tos.toolStyles.v1).
alter table public.user_settings drop constraint user_settings_key_check;
alter table public.user_settings add constraint user_settings_key_check check (key ~ '^[A-Za-z0-9._-]{1,64}$');
