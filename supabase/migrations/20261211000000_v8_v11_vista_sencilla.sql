-- v8–v11 · Vista sencilla (beta): cuotas por meses, grabaciones con quién va, propuestas de días (grabar / cobrar),
-- opinión mensual, campañas con fechas, foro de ideas y personas del equipo del cliente (rol staff).
alter table public.profiles add column if not exists simple boolean not null default false;
alter table public.profiles add column if not exists bill_day int;
alter table public.profiles add column if not exists parent_id uuid references public.profiles(id) on delete cascade;
alter table public.profiles add column if not exists photo_path text;
alter table public.posts add column if not exists ad_spend numeric;
alter table public.bookings add column if not exists who uuid references public.profiles(id) on delete set null;
alter table public.bookings add column if not exists who_name text;
alter table public.bookings add column if not exists content text;
create policy book_ins_adm on public.bookings for insert to authenticated with check (public.is_admin());

create or replace function public.my_client() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select parent_id from public.profiles where id = (select auth.uid()) and role = 'staff'), (select auth.uid()))
$$;

create table if not exists public.cuotas(id uuid primary key default gen_random_uuid(), client_id uuid not null references public.profiles(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'), paid numeric not null default 0, paid_on date, method text default 'efectivo',
  to_campaign text check (to_campaign is null or to_campaign ~ '^\d{4}-\d{2}$'), note text, created_at timestamptz not null default now(), unique(client_id, month));
create table if not exists public.rec_props(id uuid primary key default gen_random_uuid(), client_id uuid not null references public.profiles(id) on delete cascade,
  date date not null, franja text not null default 'Mañana', note text, status text not null default 'pendiente' check (status in ('pendiente','agendada','descartada')),
  kind text not null default 'grabacion' check (kind in ('grabacion','cobro')), hora text, month text, created_at timestamptz not null default now());
create table if not exists public.feedback(id uuid primary key default gen_random_uuid(), client_id uuid not null references public.profiles(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'), gusta text, falta text, mejorar text, evento text, created_at timestamptz not null default now(), unique(client_id, month));
create table if not exists public.campaigns(id uuid primary key default gen_random_uuid(), client_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Campaña', starts date not null, ends date not null, note text, created_at timestamptz not null default now(), check (ends >= starts));
create table if not exists public.ideas(id uuid primary key default gen_random_uuid(), client_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid default auth.uid() references public.profiles(id) on delete set null, author_name text, text text, url text,
  status text not null default 'nueva' check (status in ('nueva','en_plan','hecha','descartada')), reply text, created_at timestamptz not null default now(),
  check (coalesce(text,'') <> '' or coalesce(url,'') <> ''));
-- RLS: cliente ve lo suyo; su equipo (staff) ve calendario, campañas, ideas, resultados y propuestas de grabación (nunca pagos);
-- el equipo de La Muralla (is_admin) lo gestiona todo. Ver políticas cuotas_*, rp_*, fb_*, camp_*, ideas_*, *_staff_sel en la base de datos.
-- Triggers: private.idea_msg y private.prop_msg avisan por el chat cuando el cliente o su equipo deja una idea o propone día.

-- v12–v14 · Foro del cliente (forum_msgs + forum_reads, aviso al móvil), borrar mensajes propios,
-- marca del cliente (profiles.brand), campañas con presupuesto/gasto diario/tareas, lugar de pago (rec_props.place),
-- client_card() para el equipo del cliente y endurecimiento (search_path, sin acceso anónimo a funciones internas).

-- v15 (12 dic 2026): misma app para todos los clientes y logos privados al listar
alter table public.profiles alter column simple set default true;
update public.profiles set simple = true where role = 'client' and simple is distinct from true;
alter policy lm_logos_sel on storage.objects using (bucket_id = 'logos' and (public.is_admin() or (storage.foldername(name))[1] = (select auth.uid())::text));

-- v16 (12 dic 2026): private.daily_reminders ampliada: grabación de mañana al foro si hay equipo;
-- avisos de pago el primer (día X-3) y último día (X) del plazo si no está pagado, salvo brand.payRemind=false
-- (definición completa en la base de datos)
