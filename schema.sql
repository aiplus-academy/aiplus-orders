-- نظام الطلبات — سكيما Supabase (نسخة الأمان)
-- شغّلها مرة واحدة في SQL Editor.
-- القاعدة: anon مالوش أي صلاحية. كل وصول بيعدّي على Pages Function بالمفتاح السري.

create table if not exists public.orders (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        text not null check (char_length(name) between 2 and 80),
  phone       text not null check (phone ~ '^[0-9+\s-]{8,20}$'),
  item        text not null check (char_length(item) between 2 and 200),
  notes       text default '' check (char_length(notes) <= 500),
  status      text not null default 'new' check (status in ('new','done','cancelled')),
  ip_hash     text
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_ip_hash_idx    on public.orders (ip_hash, created_at desc);

alter table public.orders enable row level security;

-- مفيش policies للـanon خالص: أي محاولة قراءة أو كتابة من المتصفح بترجع فاضي أو مرفوضة.
-- الـservice_role بيتخطى RLS، وهو الوحيد اللي بيستخدمه الـFunction (في السيرفر).
revoke all on public.orders from anon, authenticated;

-- تحديث قاعدة موجودة من النسخة الأولى (لو الجدول اتعمل قبل كده):
-- alter table public.orders add column if not exists ip_hash text;
-- drop policy if exists "anyone can place an order" on public.orders;
-- drop policy if exists "staff can read orders" on public.orders;
-- drop policy if exists "staff can update order status" on public.orders;
-- revoke all on public.orders from anon, authenticated;
