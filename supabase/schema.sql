-- QUEST FORGE 3: Supabase schema
-- Supabase SQL Editorで一度実行してください。

create extension if not exists pgcrypto;

create table if not exists public.app_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null default 'Asia/Tokyo',
  morning_enabled boolean not null default true,
  evening_enabled boolean not null default true,
  due_enabled boolean not null default true,
  last_morning_date date,
  last_evening_date date,
  updated_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions(user_id);

create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  model text not null,
  response_id text,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_date_idx on public.ai_usage(user_id, created_at desc);

alter table public.app_states enable row level security;
alter table public.notification_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.ai_usage enable row level security;

-- app_states: 本人の行だけ読み書き可能
create policy "app_states_select_own" on public.app_states for select using (auth.uid() = user_id);
create policy "app_states_insert_own" on public.app_states for insert with check (auth.uid() = user_id);
create policy "app_states_update_own" on public.app_states for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "app_states_delete_own" on public.app_states for delete using (auth.uid() = user_id);

-- notification_settings: 本人の行だけ読み書き可能
create policy "notification_settings_select_own" on public.notification_settings for select using (auth.uid() = user_id);
create policy "notification_settings_insert_own" on public.notification_settings for insert with check (auth.uid() = user_id);
create policy "notification_settings_update_own" on public.notification_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "notification_settings_delete_own" on public.notification_settings for delete using (auth.uid() = user_id);

-- push_subscriptions: 本人の購読だけ読み書き可能
create policy "push_subscriptions_select_own" on public.push_subscriptions for select using (auth.uid() = user_id);
create policy "push_subscriptions_insert_own" on public.push_subscriptions for insert with check (auth.uid() = user_id);
create policy "push_subscriptions_update_own" on public.push_subscriptions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "push_subscriptions_delete_own" on public.push_subscriptions for delete using (auth.uid() = user_id);

-- ai_usageはサーバー側Service Roleのみが扱うため、クライアント向けpolicyは作成しません。

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.app_states to authenticated;
grant select, insert, update, delete on public.notification_settings to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Realtime同期を使うため、app_statesをpublicationへ追加します。
do $$
begin
  alter publication supabase_realtime add table public.app_states;
exception
  when duplicate_object then null;
end $$;
