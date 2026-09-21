-- ============================================================
-- Esquema de base de datos: PWA de Correspondencia (Radicados)
-- Ejecutar completo, una sola vez, en el SQL Editor de Supabase.
-- ============================================================

-- ============ Extensiones y tablas base ============
create extension if not exists pgcrypto;

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  nombre text unique not null,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre_completo text,
  area_id uuid references public.areas(id) on delete restrict,
  rol text not null default 'usuario' check (rol in ('admin','usuario')),
  -- Permiso independiente del rol admin: solo quien lo tenga puede aprobar o
  -- rechazar comunicados y montar su versión final (ver decidir_comunicado).
  es_aprobador_comunicados boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.contadores_radicado (
  id bigserial primary key,
  tipo text not null check (tipo in ('entrada','salida','comunicado')),
  anio int not null,
  ultimo_numero int not null default 0,
  unique (tipo, anio)
);

create table public.radicados (
  id uuid primary key default gen_random_uuid(),
  numero_radicado text unique,
  tipo text not null check (tipo in ('entrada','salida','comunicado')),
  anio int,
  consecutivo int,
  fecha_radicado timestamptz not null default now(),
  remitente text,
  destinatario text,
  asunto text not null,
  medio_recepcion text,
  area_origen_id uuid references public.areas(id) on delete restrict,
  area_actual_id uuid not null references public.areas(id) on delete restrict,
  estado text not null default 'pendiente' check (estado in ('pendiente','en_tramite','respondido','cerrado')),
  -- Solo aplica a tipo='comunicado': nulo para entrada/salida, 'pendiente' al
  -- crearse un comunicado, y luego 'aprobado'/'rechazado' vía decidir_comunicado().
  estado_aprobacion text check (estado_aprobacion in ('pendiente','aprobado','rechazado')),
  observaciones text,
  creado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tipo, anio, consecutivo)
);

create table public.radicado_movimientos (
  id uuid primary key default gen_random_uuid(),
  radicado_id uuid not null references public.radicados(id) on delete cascade,
  area_anterior_id uuid references public.areas(id),
  area_nueva_id uuid references public.areas(id),
  estado_anterior text,
  estado_nuevo text,
  estado_aprobacion_anterior text,
  estado_aprobacion_nuevo text,
  comentario text,
  usuario_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.radicado_adjuntos (
  id uuid primary key default gen_random_uuid(),
  radicado_id uuid not null references public.radicados(id) on delete cascade,
  nombre_archivo text not null,
  ruta_storage text not null,
  tipo_mime text,
  tamano_bytes bigint,
  -- Solo se usa en comunicados: 'borrador' (lo sube quien radica) o 'final'
  -- (la versión aprobada, solo la puede subir quien tiene es_aprobador_comunicados).
  categoria text check (categoria in ('borrador','final')),
  subido_por uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index idx_radicados_area_actual on public.radicados(area_actual_id);
create index idx_radicados_estado on public.radicados(estado);
create index idx_radicados_tipo_anio on public.radicados(tipo, anio);
create index idx_movimientos_radicado on public.radicado_movimientos(radicado_id);
create index idx_adjuntos_radicado on public.radicado_adjuntos(radicado_id);

insert into public.areas (nombre) values
  ('Gerencia'), ('Gestión Humana'), ('Contabilidad'), ('Operaciones'), ('Taller'),
  ('Seguridad Vial'), ('Seguridad y Salud en el Trabajo'), ('Procesos Disciplinarios'),
  ('Recepción'), ('Desarrollo Tecnológico'), ('Control y Despacho');

-- ============ Funciones auxiliares (evitan recursión RLS) ============
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and rol = 'admin');
$$;

create or replace function public.mi_area_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select area_id from public.profiles where id = auth.uid();
$$;

create or replace function public.puede_gestionar_radicado(p_radicado_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.radicados r
    where r.id = p_radicado_id
      and (r.area_actual_id = public.mi_area_id()
           or r.creado_por = auth.uid()
           or public.is_admin())
  );
$$;

-- Solo Gerencia (u otra cuenta a la que se le active este permiso) puede
-- aprobar/rechazar comunicados y montar su versión final.
create or replace function public.puede_aprobar_comunicados()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and es_aprobador_comunicados
  );
$$;

-- ============ Alta automática de perfil al registrarse ============
-- NOTA: este proyecto Supabase es compartido con otra aplicación (flota/despachos)
-- que ya define public.handle_new_user() y el trigger on_auth_user_created sobre
-- auth.users. Se usan nombres propios (sufijo _correspondencia) para coexistir sin
-- tocar ni reemplazar los objetos de la otra app; ambos triggers se ejecutan de
-- forma independiente en cada alta de usuario.
create or replace function public.handle_new_user_correspondencia()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, nombre_completo, area_id, rol)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nombre_completo', new.email),
    nullif(new.raw_user_meta_data->>'area_id', '')::uuid,
    'usuario'
  );
  return new;
end;
$$;

create trigger on_auth_user_created_correspondencia
after insert on auth.users
for each row execute function public.handle_new_user_correspondencia();

-- ============ Numeración atómica ============
create or replace function public.generar_numero_radicado(p_tipo text, p_anio int)
returns table(numero int, numero_formateado text)
language plpgsql security definer set search_path = public
as $$
declare
  v_numero int;
  v_prefijo text;
begin
  if p_tipo not in ('entrada','salida','comunicado') then
    raise exception 'Tipo de radicado inválido: %', p_tipo;
  end if;

  insert into public.contadores_radicado (tipo, anio, ultimo_numero)
  values (p_tipo, p_anio, 1)
  on conflict (tipo, anio)
  do update set ultimo_numero = public.contadores_radicado.ultimo_numero + 1
  returning ultimo_numero into v_numero;

  v_prefijo := case p_tipo when 'entrada' then 'ENT' when 'salida' then 'SAL' else 'COM' end;
  return query select v_numero, format('%s-%s-%s', p_anio, v_prefijo, lpad(v_numero::text, 4, '0'));
end;
$$;

revoke execute on function public.generar_numero_radicado(text, int) from public;

-- Vista previa del número que recibirá el próximo radicado de un tipo, para
-- mostrarlo en el formulario ANTES de guardar. NO consume el contador (solo lo
-- lee): el número definitivo lo asigna siempre el trigger al insertar, así que
-- si dos personas radican a la vez el definitivo puede diferir de la vista previa.
create or replace function public.proximo_numero_radicado(p_tipo text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_anio int := extract(year from now())::int;
  v_ultimo int;
  v_prefijo text;
begin
  if p_tipo not in ('entrada','salida','comunicado') then
    raise exception 'Tipo de radicado inválido: %', p_tipo;
  end if;

  select ultimo_numero into v_ultimo
  from public.contadores_radicado
  where tipo = p_tipo and anio = v_anio;

  v_prefijo := case p_tipo when 'entrada' then 'ENT' when 'salida' then 'SAL' else 'COM' end;
  return format('%s-%s-%s', v_anio, v_prefijo, lpad((coalesce(v_ultimo, 0) + 1)::text, 4, '0'));
end;
$$;

revoke execute on function public.proximo_numero_radicado(text) from public, anon;
grant execute on function public.proximo_numero_radicado(text) to authenticated;

-- ============ Triggers de radicados (numeración + inmutabilidad + historial) ============
create or replace function public.trg_radicados_before_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_anio int;
  v_numero int;
  v_formateado text;
begin
  new.fecha_radicado := coalesce(new.fecha_radicado, now());
  v_anio := extract(year from new.fecha_radicado)::int;

  select numero, numero_formateado into v_numero, v_formateado
  from public.generar_numero_radicado(new.tipo, v_anio);

  new.anio := v_anio;
  new.consecutivo := v_numero;
  new.numero_radicado := v_formateado;
  new.estado := 'pendiente';
  new.estado_aprobacion := case when new.tipo = 'comunicado' then 'pendiente' else null end;
  new.creado_por := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_radicados_before_insert
before insert on public.radicados
for each row execute function public.trg_radicados_before_insert();

create or replace function public.trg_radicados_before_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.numero_radicado := old.numero_radicado;
  new.tipo := old.tipo;
  new.anio := old.anio;
  new.consecutivo := old.consecutivo;
  new.fecha_radicado := old.fecha_radicado;
  new.creado_por := old.creado_por;
  new.created_at := old.created_at;
  new.updated_at := now();
  -- Nadie puede aprobar/rechazar su propio comunicado ni el de nadie más
  -- editando la fila directamente: solo decidir_comunicado() (que exige
  -- puede_aprobar_comunicados()) puede mover este campo.
  if new.estado_aprobacion is distinct from old.estado_aprobacion
     and not public.puede_aprobar_comunicados() then
    new.estado_aprobacion := old.estado_aprobacion;
  end if;
  return new;
end;
$$;

create trigger trg_radicados_before_update
before update on public.radicados
for each row execute function public.trg_radicados_before_update();

create or replace function public.trg_radicados_historial()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_comentario text;
begin
  if (new.area_actual_id is distinct from old.area_actual_id)
     or (new.estado is distinct from old.estado)
     or (new.estado_aprobacion is distinct from old.estado_aprobacion) then
    v_comentario := nullif(current_setting('app.movimiento_comentario', true), '');
    insert into public.radicado_movimientos
      (radicado_id, area_anterior_id, area_nueva_id, estado_anterior, estado_nuevo,
       estado_aprobacion_anterior, estado_aprobacion_nuevo, comentario, usuario_id)
    values
      (new.id, old.area_actual_id, new.area_actual_id, old.estado, new.estado,
       old.estado_aprobacion, new.estado_aprobacion, v_comentario, auth.uid());
    perform set_config('app.movimiento_comentario', '', true);
  end if;
  return new;
end;
$$;

create trigger trg_radicados_after_update
after update on public.radicados
for each row execute function public.trg_radicados_historial();

-- ============ RPC para reasignar/cambiar estado (con comentario) ============
create or replace function public.reasignar_radicado(
  p_radicado_id uuid,
  p_area_nueva_id uuid default null,
  p_estado_nuevo text default null,
  p_comentario text default null
)
returns public.radicados
language plpgsql security invoker set search_path = public
as $$
declare
  v_row public.radicados;
begin
  perform set_config('app.movimiento_comentario', coalesce(p_comentario, ''), true);

  update public.radicados
  set area_actual_id = coalesce(p_area_nueva_id, area_actual_id),
      estado = coalesce(p_estado_nuevo, estado)
  where id = p_radicado_id
  returning * into v_row;

  if not found then
    raise exception 'Radicado no encontrado o sin permisos para modificarlo';
  end if;

  return v_row;
end;
$$;

grant execute on function public.reasignar_radicado(uuid, uuid, text, text) to authenticated;

-- ============ RPC para aprobar/rechazar un comunicado ============
create or replace function public.decidir_comunicado(
  p_radicado_id uuid,
  p_decision text,
  p_comentario text default null
)
returns public.radicados
language plpgsql security invoker set search_path = public
as $$
declare
  v_row public.radicados;
begin
  if p_decision not in ('aprobado','rechazado') then
    raise exception 'Decisión inválida: %', p_decision;
  end if;
  if not public.puede_aprobar_comunicados() then
    raise exception 'No tienes permiso para aprobar comunicados';
  end if;

  perform set_config('app.movimiento_comentario', coalesce(p_comentario, ''), true);

  update public.radicados
  set estado_aprobacion = p_decision
  where id = p_radicado_id and tipo = 'comunicado'
  returning * into v_row;

  if not found then
    raise exception 'Comunicado no encontrado';
  end if;

  return v_row;
end;
$$;

grant execute on function public.decidir_comunicado(uuid, text, text) to authenticated;

-- ============ RLS ============
alter table public.areas enable row level security;
alter table public.profiles enable row level security;
alter table public.contadores_radicado enable row level security;
alter table public.radicados enable row level security;
alter table public.radicado_movimientos enable row level security;
alter table public.radicado_adjuntos enable row level security;

-- select abierto también a "anon": el formulario de registro necesita listar
-- las áreas ANTES de que el usuario tenga sesión; el nombre de un área no es
-- información sensible.
create policy areas_select on public.areas for select to authenticated, anon using (true);
create policy areas_admin_write on public.areas for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create or replace function public.protect_profile_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    new.rol := old.rol;
    new.area_id := old.area_id;
    new.es_aprobador_comunicados := old.es_aprobador_comunicados;
  end if;
  return new;
end;
$$;

create trigger trg_protect_profile_fields
before update on public.profiles
for each row execute function public.protect_profile_fields();

revoke all on public.contadores_radicado from authenticated, anon;

-- SELECT restringido: cada quien ve solo los radicados de su propia área o
-- que haya creado; los admins ven todo. IMPORTANTE: esta condición se escribe
-- inline (no como puede_gestionar_radicado(id), que vuelve a consultar
-- public.radicados por id) porque un INSERT ... RETURNING sobre esta misma
-- tabla no ve todavía la fila recién insertada si la política la re-consulta
-- — Postgres rechaza el RETURNING con "new row violates row-level security
-- policy" aunque la fila sí cumpliría la condición.
create policy radicados_select on public.radicados for select to authenticated
  using (
    area_actual_id = public.mi_area_id()
    or creado_por = auth.uid()
    or public.is_admin()
  );
create policy radicados_insert on public.radicados for insert to authenticated with check (true);
create policy radicados_update on public.radicados for update to authenticated
  using (public.puede_gestionar_radicado(id))
  with check (true);

create policy movimientos_select on public.radicado_movimientos for select to authenticated
  using (public.puede_gestionar_radicado(radicado_id));

create policy adjuntos_select on public.radicado_adjuntos for select to authenticated
  using (public.puede_gestionar_radicado(radicado_id));
-- La categoría 'final' (versión aprobada de un comunicado) solo la puede
-- subir quien tiene permiso de aprobar comunicados; cualquier otra categoría
-- (o ninguna) sigue las reglas normales de gestión del radicado.
create policy adjuntos_insert on public.radicado_adjuntos for insert to authenticated
  with check (
    public.puede_gestionar_radicado(radicado_id)
    and (categoria is distinct from 'final' or public.puede_aprobar_comunicados())
  );
create policy adjuntos_delete on public.radicado_adjuntos for delete to authenticated
  using (public.puede_gestionar_radicado(radicado_id));

create or replace function public.trg_adjuntos_before_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.subido_por := auth.uid();
  new.created_at := now();
  return new;
end;
$$;

create trigger trg_adjuntos_before_insert
before insert on public.radicado_adjuntos
for each row execute function public.trg_adjuntos_before_insert();

-- ============ Storage: bucket privado + políticas ============
insert into storage.buckets (id, name, public)
values ('adjuntos', 'adjuntos', false)
on conflict (id) do nothing;

create policy adjuntos_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'adjuntos');
create policy adjuntos_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'adjuntos');
create policy adjuntos_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'adjuntos');

-- ============================================================
-- Promoción manual del primer administrador (ejecutar aparte,
-- DESPUÉS de que ese usuario se haya registrado en la app):
--
--   alter table public.profiles disable trigger trg_protect_profile_fields;
--   update public.profiles set rol = 'admin'
--   where id = (select id from auth.users where email = 'correo-del-admin@empresa.com');
--   alter table public.profiles enable trigger trg_protect_profile_fields;
--
-- (el trigger trg_protect_profile_fields revierte cambios de rol/área hechos
-- por alguien que no es admin; como todavía no existe ningún admin, hay que
-- desactivarlo temporalmente solo para esta promoción inicial).
-- ============================================================

-- ============================================================
-- Habilitar la aprobación de comunicados para una cuenta (ejecutar aparte,
-- normalmente solo para la Gerencia). Mismo motivo para desactivar el
-- trigger que en la promoción de admin de arriba:
--
--   alter table public.profiles disable trigger trg_protect_profile_fields;
--   update public.profiles set es_aprobador_comunicados = true
--   where id = (select id from auth.users where email = 'gerente@empresa.com');
--   alter table public.profiles enable trigger trg_protect_profile_fields;
-- ============================================================

-- ============================================================
-- Notificación por webhook (opcional) al crear un radicado.
-- Envía un POST con un payload JSON (incluye un campo "html" ya formateado,
-- listo para usar como cuerpo de un correo) a un webhook externo, por
-- ejemplo un escenario de Pabbly Connect que reenvía el aviso por correo.
--
-- IMPORTANTE: reemplaza 'REEMPLAZA_CON_TU_WEBHOOK_URL' por tu URL real solo
-- en el proyecto de Supabase (SQL Editor), nunca la subas a este repositorio
-- público — por eso aquí queda solo el placeholder. Requiere la extensión
-- pg_net (créala una vez con: create extension if not exists pg_net;).
-- ============================================================
create or replace function public.trg_radicados_notificar_webhook()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_area text;
  v_contacto_label text;
  v_contacto_valor text;
  v_color text;
  v_tipo_label text;
  v_url text;
  v_html text;
  v_payload jsonb;
begin
  select nombre into v_area from public.areas where id = new.area_actual_id;

  if new.tipo = 'entrada' then
    v_tipo_label := 'Nuevo radicado de entrada';
    v_color := '#0f9d58';
    v_contacto_label := 'Remitente';
    v_contacto_valor := coalesce(new.remitente, '—');
  elsif new.tipo = 'salida' then
    v_tipo_label := 'Nuevo radicado de salida';
    v_color := '#1a73e8';
    v_contacto_label := 'Destinatario';
    v_contacto_valor := coalesce(new.destinatario, '—');
  else
    v_tipo_label := 'Nuevo comunicado para aprobación';
    v_color := '#d81e2c';
    v_contacto_label := 'Área que emite';
    v_contacto_valor := coalesce(v_area, '—');
  end if;

  v_url := 'https://desarrolloapl391.github.io/correspondencia/#/radicados/' || new.id::text;

  v_html :=
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">' ||
      '<div style="background:' || v_color || ';padding:20px 24px;">' ||
        '<p style="margin:0;color:#ffffff;font-size:13px;letter-spacing:.05em;text-transform:uppercase;opacity:.85;">' || v_tipo_label || '</p>' ||
        '<h1 style="margin:4px 0 0;color:#ffffff;font-size:22px;">' || new.numero_radicado || '</h1>' ||
      '</div>' ||
      '<div style="padding:24px;background:#ffffff;">' ||
        '<table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">' ||
          '<tr><td style="padding:6px 0;color:#6b7280;width:140px;">Asunto</td><td style="padding:6px 0;font-weight:600;">' || coalesce(new.asunto,'—') || '</td></tr>' ||
          '<tr><td style="padding:6px 0;color:#6b7280;">' || v_contacto_label || '</td><td style="padding:6px 0;">' || v_contacto_valor || '</td></tr>' ||
          '<tr><td style="padding:6px 0;color:#6b7280;">Área</td><td style="padding:6px 0;">' || coalesce(v_area,'—') || '</td></tr>' ||
          '<tr><td style="padding:6px 0;color:#6b7280;">Fecha</td><td style="padding:6px 0;">' || to_char(new.fecha_radicado, 'DD/MM/YYYY HH24:MI') || '</td></tr>' ||
          '<tr><td style="padding:6px 0;color:#6b7280;">Estado</td><td style="padding:6px 0;"><span style="background:#fef3c7;color:#92400e;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;">Pendiente</span></td></tr>' ||
        '</table>' ||
        '<div style="margin-top:20px;text-align:center;">' ||
          '<a href="' || v_url || '" style="display:inline-block;background:' || v_color || ';color:#ffffff;text-decoration:none;padding:10px 22px;border-radius:8px;font-size:14px;font-weight:600;">Ver radicado</a>' ||
        '</div>' ||
      '</div>' ||
    '</div>';

  v_payload := jsonb_build_object(
    'tipo', new.tipo,
    'numero_radicado', new.numero_radicado,
    'asunto', new.asunto,
    'contacto_label', v_contacto_label,
    'contacto_valor', v_contacto_valor,
    'area', v_area,
    'fecha', to_char(new.fecha_radicado, 'DD/MM/YYYY HH24:MI'),
    'estado', new.estado,
    'url', v_url,
    'html', v_html
  );

  perform net.http_post(
    url := 'REEMPLAZA_CON_TU_WEBHOOK_URL',
    body := v_payload,
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 5000
  );

  return new;
exception when others then
  -- Cualquier fallo (webhook caído, red, etc.) NUNCA debe impedir crear el radicado.
  return new;
end;
$$;

drop trigger if exists trg_radicados_notificar_webhook on public.radicados;
create trigger trg_radicados_notificar_webhook
after insert on public.radicados
for each row execute function public.trg_radicados_notificar_webhook();
