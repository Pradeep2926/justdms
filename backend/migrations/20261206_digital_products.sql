-- Digital products: creators sell a PDF from a shareable checkout link.
-- Phase 1 payments go straight to the creator's UPI; the buyer submits a UTR or
-- screenshot and the creator marks the order paid, which unlocks the download.
-- Additive and safe to run while the app is live.

create table if not exists public.product_seller_settings (
  owner_id text primary key,
  display_name text,
  upi_id text,
  upi_name text,
  updated_at timestamptz not null default now()
);

create table if not exists public.digital_products (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  owner_email text,
  slug text not null unique,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  button_text text not null default 'Buy now' check (char_length(button_text) between 1 and 30),
  price_paise integer not null default 0 check (price_paise between 0 and 5000000),
  cover_path text,
  file_path text,
  file_name text,
  file_size integer,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists digital_products_owner_idx on public.digital_products (owner_id, created_at desc);

create table if not exists public.product_orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.digital_products(id) on delete cascade,
  owner_id text not null,
  buyer_name text not null check (char_length(buyer_name) between 1 and 120),
  buyer_email text not null,
  amount_paise integer not null check (amount_paise >= 0),
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'payment_review', 'paid', 'rejected')),
  payment_reference text,
  screenshot_path text,
  submitted_at timestamptz,
  paid_at timestamptz,
  lookup_token_hash text not null unique,
  email_token_hash text unique,
  download_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists product_orders_owner_idx on public.product_orders (owner_id, created_at desc);
create index if not exists product_orders_product_idx on public.product_orders (product_id);

-- Private bucket for PDFs, covers and payment screenshots. Files are only
-- reachable through short-lived signed links the backend creates.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('digital-products', 'digital-products', false, 26214400,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 26214400,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- Backend-only tables: browsers use the application API.
alter table public.product_seller_settings enable row level security;
alter table public.digital_products enable row level security;
alter table public.product_orders enable row level security;
revoke all privileges on table
  public.product_seller_settings,
  public.digital_products,
  public.product_orders
from anon, authenticated;
