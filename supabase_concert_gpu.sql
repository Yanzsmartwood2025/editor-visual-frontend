-- Private lease ledger; run before enabling the paid rehearsal endpoint.
create table if not exists public.concert_gpu_leases (
  id uuid primary key,
  user_id text not null,
  label text unique not null,
  offer_id bigint not null,
  instance_id bigint unique,
  status text not null check(status in ('renting','active','cleanup_pending','deleted')),
  hourly_usd numeric not null,
  estimated_usd numeric not null check(estimated_usd between 0 and 1),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  deleted_at timestamptz,
  check ((status = 'deleted') = (deleted_at is not null))
);
-- A pending allocation or failed cleanup holds the lock; no second paid desktop.
create unique index if not exists concert_gpu_single_open_idx
  on public.concert_gpu_leases ((true)) where deleted_at is null;
alter table public.concert_gpu_leases enable row level security;
revoke all on public.concert_gpu_leases from public, anon, authenticated;
grant select, insert, update on public.concert_gpu_leases to service_role;

create table if not exists public.concert_gpu_watchdog (
  id integer primary key check(id = 1),
  checked_at timestamptz not null
);
alter table public.concert_gpu_watchdog enable row level security;
revoke all on public.concert_gpu_watchdog from public, anon, authenticated;
grant select, insert, update on public.concert_gpu_watchdog to service_role;
