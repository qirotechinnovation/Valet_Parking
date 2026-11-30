-- Secure, session-bound customer portal links.
-- Run once in Supabase SQL Editor. Only the backend service role should access
-- token rows; RLS is enabled and no client policies are created.

create table if not exists public.customer_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  customer_id uuid not null references public.customers(id) on delete cascade,
  parking_session_id uuid not null references public.parking_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz
);

create index if not exists idx_customer_portal_tokens_customer
  on public.customer_portal_tokens (customer_id);

create index if not exists idx_customer_portal_tokens_session
  on public.customer_portal_tokens (parking_session_id);

create index if not exists idx_customer_portal_tokens_active_expiry
  on public.customer_portal_tokens (expires_at)
  where revoked_at is null;

alter table public.customer_portal_tokens enable row level security;
