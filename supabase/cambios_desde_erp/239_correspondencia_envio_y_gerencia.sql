-- 239 · 📬 Correspondencia: ajustes pedidos tras la socialización del módulo (09/12/2026)
--
-- CORRESPONDENCIA DE ENTRADA Y SALIDA
--   1) Por ahora solo la radican (y la ven) las cuentas marcadas «📮 Radica entradas y salidas»
--      (profiles.radica_correspondencia). Se marcan la cuenta de la Gerencia y la de Vinculaciones (abajo, sección 9).
--      El administrador de la correspondencia la ve (no la crea si no tiene la marca). No requiere aprobación.
--   2) Solo se guarda CON archivo adjunto: el archivo se sube primero (a «<id nuevo>/…») y corr_radicar() crea el
--      radicado y sus adjuntos en una sola transacción. Si no hay archivo, no hay radicado (ni número gastado).
--      Insertar una entrada o salida directo en la tabla ya no se puede (radicados_insert solo deja comunicados), y el
--      último adjunto de una entrada o salida no se puede borrar.
--   3) Al radicar, la base envía el correo de CONFIRMACIÓN al remitente con copia al destinatario: «el correo y su
--      archivo adjunto fueron enviados», con el enlace a cada archivo (firmado por la app, dura 30 días).
--      corr_confirmar_envio() lo reenvía. Queda en el historial y en radicados.correo_enviado_at.
-- COMUNICADOS
--   4) Solo la GERENCIA los aprueba o rechaza (profiles.es_aprobador_comunicados = la cuenta de la Gerencia). El jefe
--      inmediato (sql/205) deja de revisar: revisor_id queda vacío y la columna de jefe ya no se usa.
--   5) ÁREAS ALCANZADAS (radicados.areas_alcanzadas): una, varias o todas. Las marca quien crea el comunicado y la
--      Gerencia las confirma o cambia al aprobar (decidir_comunicado(..., p_areas, p_enlaces)).
--   6) Al aprobarlo, la base lo envía a los correos de los directores o jefes de esas áreas (tabla corr_area_correos,
--      la llena el administrador en «Áreas y usuarios»; corr_correos_perfil() sugiere el del Perfil). Sin correo en
--      un área, se avisa en el historial. corr_enviar_comunicado() lo reenvía. Al crear un comunicado, el aviso
--      «por aprobar» va a la Gerencia.
-- CORREO
--   7) Todos los correos salen por el MISMO webhook de Pabbly de la correspondencia, ahora con los campos «para», «cc»,
--      «asunto_correo» y «html» (más «adjunto_url»/«adjuntos»). La URL del webhook y la de la app se pasan de la
--      función viva a Vault (CORR_WEBHOOK_URL, CORR_APP_URL): nunca quedan en este archivo ni en el repositorio.
--      En Pabbly hay que mapear: Para = {{para}}, CC = {{cc}}, Asunto = {{asunto_correo}}, Cuerpo (HTML) = {{html}}.
--
-- Idempotente. No cambia los radicados que ya existen (4 al 09/12).
-- DESHACER (si hiciera falta): ver al final.
set lock_timeout = '5s';

-- 0) Las URL del webhook y de la app, de la función viva a Vault --------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.trg_radicados_notificar_webhook()'::regprocedure);
  v_hook text;
  v_app text;
begin
  if not exists (select 1 from vault.secrets where name = 'CORR_WEBHOOK_URL') then
    if (select count(*) from regexp_matches(v_def, '\murl := ''https://[^'']+''', 'g')) <> 1 then
      raise exception 'No encuentro una sola URL de webhook en trg_radicados_notificar_webhook';
    end if;
    v_hook := substring(v_def from '\murl := ''(https://[^'']+)''');
    perform vault.create_secret(v_hook, 'CORR_WEBHOOK_URL', 'Webhook de Pabbly de la correspondencia (sql/239)');
  end if;
  if not exists (select 1 from vault.secrets where name = 'CORR_APP_URL') then
    if (select count(*) from regexp_matches(v_def, 'v_url := ''https://[^'']+''', 'g')) <> 1 then
      raise exception 'No encuentro una sola URL de la app en trg_radicados_notificar_webhook';
    end if;
    v_app := substring(v_def from 'v_url := ''(https://[^'']+)''');
    perform vault.create_secret(v_app, 'CORR_APP_URL', 'Enlace a un radicado en la app de correspondencia: + id (sql/239)');
  end if;
end $$;

-- 1) Columnas y tabla de correos por área ------------------------------------------------------------------------
alter table public.profiles add column if not exists radica_correspondencia boolean not null default false;
comment on column public.profiles.radica_correspondencia is 'Radica (y ve) la correspondencia de entrada y salida (sql/239). Solo lo cambia un administrador.';
alter table public.radicados add column if not exists remitente_correo text;
alter table public.radicados add column if not exists destinatario_correo text;
alter table public.radicados add column if not exists areas_alcanzadas uuid[];
alter table public.radicados add column if not exists correo_enviado_at timestamptz;
comment on column public.radicados.areas_alcanzadas is 'Comunicado: áreas a las que aplica; al aprobarlo se envía a los correos de sus jefes (sql/239).';
comment on column public.radicados.correo_enviado_at is 'Último correo enviado: confirmación (entrada/salida) o el comunicado a las áreas (sql/239).';

create or replace function public._corr_correo_ok(p text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p, '') ~* '^[^\s@,;<>"'']+@[^\s@,;<>"'']+\.[^\s@,;<>"'']+$' and length(p) <= 254;
$$;
create or replace function public._corr_correos_ok(p text[])
returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_and(public._corr_correo_ok(c)), true) and coalesce(cardinality(p), 0) <= 10 from unnest(p) c;
$$;

create table if not exists public.corr_area_correos (
  area_id uuid primary key references public.areas(id) on delete cascade,
  correos text[] not null default '{}',
  actualizado_por uuid references public.profiles(id) on delete set null,
  actualizado_at timestamptz not null default now(),
  constraint corr_area_correos_validos check (public._corr_correos_ok(correos))
);
comment on table public.corr_area_correos is 'Correos de los directores o jefes de cada área: reciben los comunicados aprobados (sql/239). Solo administración.';
alter table public.corr_area_correos enable row level security;
revoke all on public.corr_area_correos from anon;
grant select, insert, update, delete on public.corr_area_correos to authenticated;
drop policy if exists corr_area_correos_admin on public.corr_area_correos;
create policy corr_area_correos_admin on public.corr_area_correos for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists sin_vigilante on public.corr_area_correos;
create policy sin_vigilante on public.corr_area_correos as restrictive for all to authenticated
  using (not (select public.es_vigilante())) with check (not (select public.es_vigilante()));

create or replace function public.trg_corr_area_correos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.correos := array(select distinct lower(btrim(c)) from unnest(new.correos) c where btrim(c) <> '' order by 1);
  new.actualizado_por := auth.uid();
  new.actualizado_at := now();
  return new;
end $$;
drop trigger if exists trg_corr_area_correos on public.corr_area_correos;
create trigger trg_corr_area_correos before insert or update on public.corr_area_correos
  for each row execute function public.trg_corr_area_correos();

-- 2) Quién radica y quién aprueba -------------------------------------------------------------------------------
create or replace function public.corr_radica()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and radica_correspondencia);
$$;
create or replace function public.corr_aprueba()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and es_aprobador_comunicados);
$$;
-- El nombre viejo vuelve a decir lo que decía antes de sql/205: aprueba la Gerencia
create or replace function public.puede_aprobar_comunicados()
returns boolean language sql stable security definer set search_path = public as $$
  select public.corr_aprueba();
$$;
create or replace function public.corr_puede_decidir(p_radicado_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.corr_aprueba()
     and exists (select 1 from public.radicados r where r.id = p_radicado_id and r.tipo = 'comunicado');
$$;
revoke all on function public.corr_radica() from public, anon;
revoke all on function public.corr_aprueba() from public, anon;
revoke all on function public.corr_puede_decidir(uuid) from public, anon;
grant execute on function public.corr_radica() to authenticated;
grant execute on function public.corr_aprueba() to authenticated;
grant execute on function public.corr_puede_decidir(uuid) to authenticated;

-- Solo un administrador cambia rol, área, jefe, el permiso de aprobar y el de radicar
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.rol := old.rol;
    new.area_id := old.area_id;
    new.es_aprobador_comunicados := old.es_aprobador_comunicados;
    -- «auth.uid() is null» = la base misma (como el jefe, sql/205): así la sección 9 puede marcar las 2 cuentas
    if auth.uid() is not null then
      new.jefe_id := old.jefe_id;
      new.radica_correspondencia := old.radica_correspondencia;
    end if;
  end if;
  return new;
end $$;

-- 3) Quién ve y gestiona cada radicado ------------------------------------------------------------------------
-- Entradas y salidas: quien radica y el administrador. Comunicados: su área, quien lo creó, la Gerencia y el administrador.
create or replace function public.puede_gestionar_radicado(p_radicado_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.radicados r
     where r.id = p_radicado_id
       and (public.is_admin()
            or (r.tipo in ('entrada', 'salida') and public.corr_radica())
            or (r.tipo = 'comunicado' and (r.area_actual_id = public.mi_area_id() or r.creado_por = auth.uid()
                                           or public.corr_aprueba()))));
$$;
alter policy radicados_select on public.radicados
  using (public.is_admin()
         or (tipo in ('entrada', 'salida') and public.corr_radica())
         or (tipo = 'comunicado' and (area_actual_id = public.mi_area_id() or creado_por = auth.uid() or public.corr_aprueba())));
-- Directo en la tabla solo se crean comunicados; las entradas y salidas, con corr_radicar() (que exige el adjunto)
alter policy radicados_insert on public.radicados with check (tipo = 'comunicado');

-- Archivos: además de los de un radicado que se puede gestionar, quien radica sube (y ve o borra los suyos) en la
-- carpeta de un radicado que TODAVÍA NO EXISTE: así el archivo está antes de crear el radicado.
create or replace function public.corr_objeto_nuevo(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.corr_radica() then
    return false;
  end if;
  begin
    v_id := split_part(coalesce(p_name, ''), '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return not exists (select 1 from public.radicados where id = v_id);
end $$;
revoke all on function public.corr_objeto_nuevo(text) from public, anon;
grant execute on function public.corr_objeto_nuevo(text) to authenticated;
alter policy adjuntos_storage_insert on storage.objects
  with check (bucket_id = 'adjuntos' and (public.corr_puede_objeto(name) or public.corr_objeto_nuevo(name)));
alter policy adjuntos_storage_select on storage.objects
  using (bucket_id = 'adjuntos' and (public.corr_puede_objeto(name)
         or (public.corr_objeto_nuevo(name) and owner_id = (select auth.uid())::text)));
alter policy adjuntos_storage_delete on storage.objects
  using (bucket_id = 'adjuntos' and (public.corr_puede_objeto(name)
         or (public.corr_objeto_nuevo(name) and owner_id = (select auth.uid())::text)));

-- El último adjunto de una entrada o salida no se borra (sin adjunto no hay radicado)
create or replace function public.trg_adjuntos_before_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and exists (select 1 from public.radicados r where r.id = old.radicado_id and r.tipo in ('entrada', 'salida'))
     and (select count(*) from public.radicado_adjuntos a where a.radicado_id = old.radicado_id) <= 1 then
    raise exception 'No se puede quitar el único adjunto del radicado: sube primero el que lo reemplaza';
  end if;
  return old;
end $$;
drop trigger if exists trg_adjuntos_before_delete on public.radicado_adjuntos;
create trigger trg_adjuntos_before_delete before delete on public.radicado_adjuntos
  for each row execute function public.trg_adjuntos_before_delete();

-- 4) Al crear y al cambiar un radicado ---------------------------------------------------------------------------
create or replace function public.trg_radicados_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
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
  new.revisor_id := null;                                    -- sql/239: los comunicados los aprueba la Gerencia
  new.correo_enviado_at := null;
  new.areas_alcanzadas := case when new.tipo = 'comunicado'
    then (select array_agg(distinct x) from unnest(new.areas_alcanzadas) x where exists (select 1 from public.areas a where a.id = x)) end;
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;

create or replace function public.trg_radicados_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.numero_radicado := old.numero_radicado;
  new.tipo := old.tipo;
  new.anio := old.anio;
  new.consecutivo := old.consecutivo;
  new.fecha_radicado := old.fecha_radicado;
  new.creado_por := old.creado_por;
  new.created_at := old.created_at;
  new.updated_at := now();
  if auth.uid() is not null then
    -- revisor_id (sql/205) ya no se usa; solo un administrador lo toca
    if new.revisor_id is distinct from old.revisor_id and not public.is_admin() then
      new.revisor_id := old.revisor_id;
    end if;
    -- La hora del último correo la ponen solo las funciones que lo envían
    if new.correo_enviado_at is distinct from old.correo_enviado_at and coalesce(current_setting('app.corr_envio', true), '') <> '1' then
      new.correo_enviado_at := old.correo_enviado_at;
    end if;
    -- Ya aprobado, las áreas alcanzadas solo las cambia la Gerencia
    if new.areas_alcanzadas is distinct from old.areas_alcanzadas and old.estado_aprobacion = 'aprobado' and not public.corr_aprueba() then
      new.areas_alcanzadas := old.areas_alcanzadas;
    end if;
    -- Aprobar o rechazar: solo la Gerencia. Quien lo creó (o un administrador) solo devuelve a revisión uno rechazado.
    if new.estado_aprobacion is distinct from old.estado_aprobacion then
      if public.corr_puede_decidir(old.id) then
        null;
      elsif old.estado_aprobacion = 'rechazado' and new.estado_aprobacion = 'pendiente'
            and (old.creado_por = auth.uid() or public.is_admin()) then
        null;
      else
        new.estado_aprobacion := old.estado_aprobacion;
      end if;
    end if;
  end if;
  return new;
end $$;

-- 5) Correo: piezas ----------------------------------------------------------------------------------------------
create or replace function public._corr_secreto(p text)
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = p limit 1;
$$;
revoke all on function public._corr_secreto(text) from public, anon, authenticated;

create or replace function public._corr_esc(p text)
returns text language sql immutable set search_path = public as $$
  select replace(replace(replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$$;

-- El cuerpo del correo, con el estilo de siempre de la correspondencia. p_filas = [[etiqueta, valor], …];
-- p_enlaces = [{nombre, url}, …] (ya revisados con _corr_enlaces).
create or replace function public._corr_html(p_etiqueta text, p_color text, p_numero text, p_intro text, p_filas jsonb,
                                             p_enlaces jsonb, p_boton_url text, p_boton text, p_nota text)
returns text language plpgsql immutable set search_path = public as $$
declare
  v text;
  f jsonb;
  e jsonb;
begin
  v := '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">'
    || '<div style="background:' || p_color || ';padding:20px 24px;">'
    || '<p style="margin:0;color:#ffffff;font-size:13px;letter-spacing:.05em;text-transform:uppercase;opacity:.85;">' || public._corr_esc(p_etiqueta) || '</p>'
    || '<h1 style="margin:4px 0 0;color:#ffffff;font-size:22px;">' || public._corr_esc(p_numero) || '</h1></div>'
    || '<div style="padding:24px;background:#ffffff;">';
  if p_intro is not null then
    v := v || '<p style="margin:0 0 16px;font-size:15px;line-height:1.45;color:#111827;">' || public._corr_esc(p_intro) || '</p>';
  end if;
  v := v || '<table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">';
  for f in select x from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) x loop
    v := v || '<tr><td style="padding:6px 0;color:#6b7280;width:140px;vertical-align:top;">' || public._corr_esc(f->>0)
      || '</td><td style="padding:6px 0;">' || public._corr_esc(coalesce(nullif(f->>1, ''), '—')) || '</td></tr>';
  end loop;
  v := v || '</table>';
  if jsonb_array_length(coalesce(p_enlaces, '[]'::jsonb)) > 0 then
    v := v || '<p style="margin:20px 0 8px;font-weight:600;color:#111827;">'
      || case when jsonb_array_length(p_enlaces) = 1 then 'Archivo adjunto' else 'Archivos adjuntos' end || '</p>';
    for e in select x from jsonb_array_elements(p_enlaces) x loop
      v := v || '<p style="margin:0 0 8px;"><a href="' || public._corr_esc(e->>'url') || '" style="display:inline-block;background:' || p_color
        || ';color:#ffffff;text-decoration:none;padding:9px 18px;border-radius:8px;font-size:14px;font-weight:600;">📎 '
        || public._corr_esc(e->>'nombre') || '</a></p>';
    end loop;
  end if;
  if p_boton_url is not null then
    v := v || '<div style="margin-top:20px;text-align:center;"><a href="' || public._corr_esc(p_boton_url) || '" style="display:inline-block;background:'
      || p_color || ';color:#ffffff;text-decoration:none;padding:10px 22px;border-radius:8px;font-size:14px;font-weight:600;">'
      || public._corr_esc(p_boton) || '</a></div>';
  end if;
  if p_nota is not null then
    v := v || '<p style="margin:20px 0 0;font-size:12px;line-height:1.4;color:#6b7280;">' || public._corr_esc(p_nota) || '</p>';
  end if;
  return v || '</div></div>';
end $$;

-- Los enlaces a los archivos: solo enlaces firmados del bucket «adjuntos» de ESE radicado (nadie mete otro enlace en
-- un correo de la empresa). Devuelve [{nombre, url}].
create or replace function public._corr_enlaces(p_id uuid, p jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  e jsonb;
  v jsonb := '[]'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' then
    return v;
  end if;
  for e in select x from jsonb_array_elements(p) x loop
    if jsonb_typeof(e) <> 'object'
       or coalesce(e->>'url', '') !~ ('^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/sign/adjuntos/' || p_id::text || '/[^"''<>[:space:]]+$') then
      raise exception 'Enlace de adjunto no válido';
    end if;
    v := v || jsonb_build_array(jsonb_build_object('nombre', left(coalesce(nullif(btrim(e->>'nombre'), ''), 'Adjunto'), 200), 'url', e->>'url'));
  end loop;
  return v;
end $$;

-- Manda el correo por el webhook de Pabbly de la correspondencia. Nunca falla: dice si quedó en cola.
create or replace function public._corr_notificar(p jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_url text := public._corr_secreto('CORR_WEBHOOK_URL');
begin
  if v_url is null then
    return false;
  end if;
  perform net.http_post(url := v_url, body := p, params := '{}'::jsonb,
                        headers := jsonb_build_object('Content-Type', 'application/json'), timeout_milliseconds := 5000);
  return true;
exception when others then
  return false;
end $$;

-- Una línea del historial (sin cambiar área ni estado) y la hora del correo
create or replace function public._corr_registrar_correo(p_id uuid, p_comentario text, p_enviado boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select area_actual_id, estado, estado_aprobacion into r from public.radicados where id = p_id;
  insert into public.radicado_movimientos (radicado_id, area_anterior_id, area_nueva_id, estado_anterior, estado_nuevo,
                                           estado_aprobacion_anterior, estado_aprobacion_nuevo, comentario, usuario_id)
  values (p_id, r.area_actual_id, r.area_actual_id, r.estado, r.estado, r.estado_aprobacion, r.estado_aprobacion, p_comentario, auth.uid());
  if p_enviado then
    perform set_config('app.corr_envio', '1', true);
    update public.radicados set correo_enviado_at = now() where id = p_id;
    perform set_config('app.corr_envio', '', true);
  end if;
end $$;

revoke all on function public._corr_notificar(jsonb) from public, anon, authenticated;
revoke all on function public._corr_registrar_correo(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public._corr_html(text, text, text, text, jsonb, jsonb, text, text, text) from public, anon, authenticated;
revoke all on function public._corr_enlaces(uuid, jsonb) from public, anon, authenticated;
revoke all on function public._corr_esc(text) from public, anon, authenticated;

-- 6) Confirmación de envío (entrada o salida) -------------------------------------------------------------------
create or replace function public._corr_confirmar(p_id uuid, p_enlaces jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_enl jsonb := public._corr_enlaces(p_id, p_enlaces);
  v_area text;
  v_html text;
  v_ok boolean;
  v_medio text;
begin
  select * into r from public.radicados where id = p_id and tipo in ('entrada', 'salida');
  if not found then
    raise exception 'Radicado no encontrado';
  end if;
  if jsonb_array_length(v_enl) = 0 then
    raise exception 'Falta el enlace al archivo adjunto para la confirmación';
  end if;
  if not public._corr_correo_ok(r.remitente_correo) or not public._corr_correo_ok(r.destinatario_correo) then
    raise exception 'El radicado no tiene bien el correo del remitente y del destinatario';
  end if;
  select nombre into v_area from public.areas where id = r.area_actual_id;
  v_medio := case r.medio_recepcion when 'fisico' then 'Físico' when 'mensajeria' then 'Mensajería'
               when 'correo_electronico' then 'Correo electrónico' when 'entrega_personal' then 'Entrega personal' else 'Otro' end;
  v_html := public._corr_html(
    case r.tipo when 'entrada' then 'Confirmación de envío · correspondencia de entrada' else 'Confirmación de envío · correspondencia de salida' end,
    case r.tipo when 'entrada' then '#0f9d58' else '#1a73e8' end,
    r.numero_radicado,
    'El correo y su archivo adjunto fueron enviados a ' || coalesce(nullif(r.destinatario, ''), r.destinatario_correo) || '.',
    jsonb_build_array(
      jsonb_build_array('Asunto', r.asunto),
      jsonb_build_array('Remitente', r.remitente || ' <' || r.remitente_correo || '>'),
      jsonb_build_array('Destinatario', r.destinatario || ' <' || r.destinatario_correo || '>'),
      jsonb_build_array(case r.tipo when 'entrada' then 'Área destino' else 'Área que envía' end, v_area),
      jsonb_build_array(case r.tipo when 'entrada' then 'Medio de recepción' else 'Medio de envío' end, v_medio),
      jsonb_build_array('Fecha', to_char(r.fecha_radicado at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'))),
    v_enl, null, null,
    'Este correo lo envía la correspondencia de Autobuses El Poblado Laureles al remitente, con copia al destinatario. '
    || 'Los enlaces a los archivos sirven 30 días.');
  v_ok := public._corr_notificar(jsonb_build_object(
    'evento', 'confirmacion_envio',
    'para', r.remitente_correo,
    'cc', r.destinatario_correo,
    'asunto_correo', 'Confirmación de envío ' || r.numero_radicado || ' · ' || r.asunto,
    'html', v_html,
    'adjunto_url', v_enl->0->>'url',
    'adjunto_nombre', v_enl->0->>'nombre',
    'adjuntos', v_enl,
    'tipo', r.tipo, 'numero_radicado', r.numero_radicado, 'asunto', r.asunto,
    'contacto_label', case r.tipo when 'entrada' then 'Remitente' else 'Destinatario' end,
    'contacto_valor', case r.tipo when 'entrada' then r.remitente else r.destinatario end,
    'area', v_area, 'fecha', to_char(r.fecha_radicado at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'), 'estado', r.estado));
  perform public._corr_registrar_correo(p_id,
    case when v_ok then '📧 Confirmación de envío a ' || r.remitente_correo || ' con copia a ' || r.destinatario_correo
                        || ' (' || jsonb_array_length(v_enl) || ' archivo' || case when jsonb_array_length(v_enl) = 1 then '' else 's' end || ')'
         else '⚠️ No se pudo enviar la confirmación por correo (el servicio de correo no respondió): reenviarla' end,
    v_ok);
  return jsonb_build_object('enviado', v_ok, 'para', r.remitente_correo, 'cc', r.destinatario_correo);
end $$;
revoke all on function public._corr_confirmar(uuid, jsonb) from public, anon, authenticated;

-- 7) Radicar una entrada o una salida: con sus archivos (ya subidos) y la confirmación, todo junto -----------------
-- p_datos: {asunto, remitente, remitente_correo, destinatario, destinatario_correo, medio, area_id, observaciones}
-- p_adjuntos: [{ruta, nombre, mime, tamano, url}] — ruta «<p_id>/…», subida por quien radica; url = enlace firmado.
create or replace function public.corr_radicar(p_id uuid, p_tipo text, p_datos jsonb, p_adjuntos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_asunto text := btrim(coalesce(p_datos->>'asunto', ''));
  v_rem text := btrim(coalesce(p_datos->>'remitente', ''));
  v_rem_c text := lower(btrim(coalesce(p_datos->>'remitente_correo', '')));
  v_des text := btrim(coalesce(p_datos->>'destinatario', ''));
  v_des_c text := lower(btrim(coalesce(p_datos->>'destinatario_correo', '')));
  v_medio text := nullif(btrim(coalesce(p_datos->>'medio', '')), '');
  v_obs text := nullif(btrim(coalesce(p_datos->>'observaciones', '')), '');
  v_area uuid;
  v_num text;
  a jsonb;
  v_env jsonb;
begin
  if auth.uid() is null or not public.corr_radica() then
    raise exception 'Solo las personas autorizadas radican la correspondencia de entrada y salida' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('entrada', 'salida') then
    raise exception 'Tipo de radicado no válido';
  end if;
  if p_id is null then
    raise exception 'Falta el identificador del radicado';
  end if;
  if exists (select 1 from public.radicados where id = p_id) then
    raise exception 'Ese radicado ya existe';
  end if;
  if length(v_asunto) < 3 then
    raise exception 'Escribe el asunto (al menos 3 caracteres)';
  end if;
  if length(v_rem) < 2 then
    raise exception 'Escribe el nombre del remitente';
  end if;
  if not public._corr_correo_ok(v_rem_c) then
    raise exception 'El correo del remitente no es válido';
  end if;
  if length(v_des) < 2 then
    raise exception 'Escribe el nombre del destinatario';
  end if;
  if not public._corr_correo_ok(v_des_c) then
    raise exception 'El correo del destinatario no es válido';
  end if;
  if v_medio is null or not (v_medio = any (case when p_tipo = 'entrada' then array['fisico', 'correo_electronico', 'otro']
                                                 else array['fisico', 'mensajeria', 'correo_electronico', 'entrega_personal', 'otro'] end)) then
    raise exception 'Elige el medio de %', case when p_tipo = 'entrada' then 'recepción' else 'envío' end;
  end if;
  begin
    v_area := (p_datos->>'area_id')::uuid;
  exception when others then
    v_area := null;
  end;
  if v_area is null or not exists (select 1 from public.areas where id = v_area and activo) then
    raise exception 'Elige un área activa';
  end if;
  if p_adjuntos is null or jsonb_typeof(p_adjuntos) <> 'array' or jsonb_array_length(p_adjuntos) = 0 then
    raise exception 'Adjunta al menos un archivo: sin archivo adjunto no se puede guardar el radicado';
  end if;
  if jsonb_array_length(p_adjuntos) > 20 then
    raise exception 'Máximo 20 archivos por radicado';
  end if;
  for a in select x from jsonb_array_elements(p_adjuntos) x loop
    if jsonb_typeof(a) <> 'object' or coalesce(a->>'ruta', '') not like p_id::text || '/_%' or position('..' in a->>'ruta') > 0 then
      raise exception 'Ruta de archivo no válida';
    end if;
    if not exists (select 1 from storage.objects o
                    where o.bucket_id = 'adjuntos' and o.name = a->>'ruta' and o.owner_id = auth.uid()::text) then
      raise exception 'El archivo «%» no terminó de subir: vuelve a intentarlo', left(coalesce(a->>'nombre', ''), 100);
    end if;
  end loop;

  insert into public.radicados (id, tipo, asunto, remitente, remitente_correo, destinatario, destinatario_correo,
                                medio_recepcion, area_actual_id, area_origen_id, observaciones)
  values (p_id, p_tipo, left(v_asunto, 500), left(v_rem, 300), v_rem_c, left(v_des, 300), v_des_c,
          v_medio, v_area, case when p_tipo = 'salida' then v_area end, left(v_obs, 2000))
  returning numero_radicado into v_num;

  insert into public.radicado_adjuntos (radicado_id, nombre_archivo, ruta_storage, tipo_mime, tamano_bytes, categoria)
  select p_id, left(coalesce(nullif(btrim(x->>'nombre'), ''), 'archivo'), 255), x->>'ruta', left(nullif(x->>'mime', ''), 150),
         case when coalesce(x->>'tamano', '') ~ '^[0-9]{1,15}$' then (x->>'tamano')::bigint end, null
    from jsonb_array_elements(p_adjuntos) x;

  v_env := public._corr_confirmar(p_id,
    (select jsonb_agg(jsonb_build_object('nombre', x->>'nombre', 'url', x->>'url')) from jsonb_array_elements(p_adjuntos) x));
  return jsonb_build_object('id', p_id, 'numero_radicado', v_num) || v_env;
end $$;
revoke all on function public.corr_radicar(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.corr_radicar(uuid, text, jsonb, jsonb) to authenticated;

-- Reenviar la confirmación (quien radica o el administrador), con enlaces nuevos
create or replace function public.corr_confirmar_envio(p_id uuid, p_enlaces jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.corr_radica() or public.is_admin()) then
    raise exception 'Solo quien radica la correspondencia (o un administrador) reenvía la confirmación' using errcode = '42501';
  end if;
  return public._corr_confirmar(p_id, p_enlaces);
end $$;
revoke all on function public.corr_confirmar_envio(uuid, jsonb) from public, anon;
grant execute on function public.corr_confirmar_envio(uuid, jsonb) to authenticated;

-- 8) Comunicados: Gerencia, áreas alcanzadas y envío a los jefes -------------------------------------------------
create or replace function public.corr_enviar_comunicado(p_id uuid, p_enlaces jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_enl jsonb;
  v_para text[];
  v_con text;
  v_sin text;
  v_todas text;
  v_area text;
  v_html text;
  v_ok boolean;
  v_url text;
begin
  if auth.uid() is null or not (public.corr_aprueba() or public.is_admin()) then
    raise exception 'Solo la Gerencia (o un administrador) envía el comunicado a las áreas' using errcode = '42501';
  end if;
  select * into r from public.radicados where id = p_id and tipo = 'comunicado';
  if not found then
    raise exception 'Comunicado no encontrado';
  end if;
  if r.estado_aprobacion is distinct from 'aprobado' then
    raise exception 'Solo se envía un comunicado aprobado';
  end if;
  if coalesce(cardinality(r.areas_alcanzadas), 0) = 0 then
    raise exception 'El comunicado no tiene áreas alcanzadas';
  end if;
  v_enl := public._corr_enlaces(p_id, p_enlaces);
  select array(select distinct c from public.corr_area_correos ac, unnest(ac.correos) c
                where ac.area_id = any (r.areas_alcanzadas) order by c) into v_para;
  select string_agg(a.nombre, ', ' order by a.nombre) filter (where coalesce(cardinality(ac.correos), 0) > 0),
         string_agg(a.nombre, ', ' order by a.nombre) filter (where coalesce(cardinality(ac.correos), 0) = 0),
         string_agg(a.nombre, ', ' order by a.nombre)
    into v_con, v_sin, v_todas
    from public.areas a left join public.corr_area_correos ac on ac.area_id = a.id
   where a.id = any (r.areas_alcanzadas);
  if coalesce(cardinality(v_para), 0) = 0 then
    perform public._corr_registrar_correo(p_id, '⚠️ No se envió el comunicado: ninguna de las áreas alcanzadas (' || coalesce(v_todas, '—')
      || ') tiene el correo de su director o jefe. Se registra en Administración → Áreas y se reenvía.', false);
    return jsonb_build_object('enviado', false, 'correos', 0, 'sin_correo', coalesce(v_sin, ''));
  end if;
  select nombre into v_area from public.areas where id = r.area_actual_id;
  v_url := public._corr_secreto('CORR_APP_URL');
  v_html := public._corr_html('Comunicado aprobado por la Gerencia', '#d81e2c', r.numero_radicado,
    'La Gerencia aprobó este comunicado para su área. ' || case when jsonb_array_length(v_enl) > 0 then 'Lo encuentra en el enlace de abajo.' else '' end,
    jsonb_build_array(
      jsonb_build_array('Asunto', r.asunto),
      jsonb_build_array('Área que emite', v_area),
      jsonb_build_array('Áreas alcanzadas', v_todas),
      jsonb_build_array('Fecha', to_char(now() at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'))),
    v_enl, null, null,
    'Lo envía la correspondencia de Autobuses El Poblado Laureles a los directores o jefes de las áreas alcanzadas. '
    || 'Los enlaces a los archivos sirven 30 días.');
  v_ok := public._corr_notificar(jsonb_build_object(
    'evento', 'comunicado_aprobado',
    'para', array_to_string(v_para, ', '),
    'cc', '',
    'asunto_correo', 'Comunicado ' || r.numero_radicado || ' · ' || r.asunto,
    'html', v_html,
    'adjunto_url', v_enl->0->>'url',
    'adjunto_nombre', v_enl->0->>'nombre',
    'adjuntos', v_enl,
    'tipo', r.tipo, 'numero_radicado', r.numero_radicado, 'asunto', r.asunto,
    'contacto_label', 'Área que emite', 'contacto_valor', v_area, 'area', v_area,
    'fecha', to_char(r.fecha_radicado at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'), 'estado', r.estado,
    'url', case when v_url is not null then v_url || r.id::text end));
  perform public._corr_registrar_correo(p_id,
    case when v_ok then '📧 Comunicado enviado a ' || cardinality(v_para) || ' correo' || case when cardinality(v_para) = 1 then '' else 's' end
                        || ' de: ' || v_con || coalesce('. Sin correo registrado (no les llegó): ' || v_sin, '')
         else '⚠️ No se pudo enviar el comunicado por correo (el servicio de correo no respondió): reenviarlo' end,
    v_ok);
  return jsonb_build_object('enviado', v_ok, 'correos', cardinality(v_para), 'sin_correo', coalesce(v_sin, ''));
end $$;
revoke all on function public.corr_enviar_comunicado(uuid, jsonb) from public, anon;
grant execute on function public.corr_enviar_comunicado(uuid, jsonb) to authenticated;

drop function if exists public.decidir_comunicado(uuid, text, text);
create or replace function public.decidir_comunicado(p_radicado_id uuid, p_decision text, p_comentario text default null,
                                                     p_areas uuid[] default null, p_enlaces jsonb default null)
returns public.radicados language plpgsql set search_path = public as $$
declare
  v_row public.radicados;
  v_ant record;
  v_areas uuid[];
begin
  if p_decision not in ('aprobado', 'rechazado') then
    raise exception 'Decisión inválida: %', p_decision;
  end if;
  if not public.corr_aprueba() then
    raise exception 'Solo la Gerencia aprueba o rechaza los comunicados';
  end if;
  select tipo, estado_aprobacion, areas_alcanzadas into v_ant from public.radicados where id = p_radicado_id;
  if not found or v_ant.tipo is distinct from 'comunicado' then
    raise exception 'Comunicado no encontrado';
  end if;
  if v_ant.estado_aprobacion is distinct from 'pendiente' then
    raise exception 'Este comunicado ya no está pendiente (está %)', coalesce(v_ant.estado_aprobacion, 'sin estado');
  end if;
  v_areas := v_ant.areas_alcanzadas;
  if p_areas is not null then
    if exists (select 1 from unnest(p_areas) x where not exists (select 1 from public.areas a where a.id = x)) then
      raise exception 'Una de las áreas alcanzadas no existe';
    end if;
    v_areas := (select array_agg(distinct x) from unnest(p_areas) x);
  end if;
  if p_decision = 'aprobado' and coalesce(cardinality(v_areas), 0) = 0 then
    raise exception 'Elige al menos un área alcanzada antes de aprobar el comunicado';
  end if;

  perform set_config('app.movimiento_comentario', coalesce(p_comentario, ''), true);
  update public.radicados
     set estado_aprobacion = p_decision, areas_alcanzadas = v_areas
   where id = p_radicado_id and tipo = 'comunicado'
  returning * into v_row;
  if not found or v_row.estado_aprobacion is distinct from p_decision then
    raise exception 'No se pudo registrar la decisión';
  end if;
  if p_decision = 'aprobado' then
    perform public.corr_enviar_comunicado(p_radicado_id, p_enlaces);
    select * into v_row from public.radicados where id = p_radicado_id;
  end if;
  return v_row;
end $$;
revoke all on function public.decidir_comunicado(uuid, text, text, uuid[], jsonb) from public, anon;
grant execute on function public.decidir_comunicado(uuid, text, text, uuid[], jsonb) to authenticated;

-- Cuántos correos tiene cada área (sin decir cuáles): para avisar antes de aprobar
create or replace function public.corr_areas_correo()
returns table (area_id uuid, correos int) language sql stable security definer set search_path = public as $$
  select a.id, coalesce(cardinality(ac.correos), 0)::int
    from public.areas a left join public.corr_area_correos ac on ac.area_id = a.id
   where auth.uid() is not null;
$$;
revoke all on function public.corr_areas_correo() from public, anon;
grant execute on function public.corr_areas_correo() to authenticated;

-- El correo que sugiere el Perfil para cada área: el de mayor cargo (gerente, director, coordinador/líder/jefe) de esa
-- área del Perfil (Gestión Humana = RECURSO HUMANO; «Control y Despacho» = CONTROL) o, si no hay, el coordinador cuyo
-- cargo nombra el área. Solo sugiere: el correo lo guarda el administrador.
create or replace function public.corr_correos_perfil()
returns table (area_id uuid, cargo text, correo text) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador de la correspondencia ve los correos del Perfil' using errcode = '42501';
  end if;
  return query
  with ps as (
    select s.cargo, lower(btrim(s.correo)) as correo, public._corr_norm(s.area) as narea, public._corr_norm(s.cargo) as ncargo,
           case when public._corr_norm(s.cargo) ~ '\mGERENTE\M' then 1
                when public._corr_norm(s.cargo) ~ '\mDIRECTOR' then 2
                when public._corr_norm(s.cargo) ~ '^(COORDINADOR|LIDER|JEFE)\M' then 3
                else 5 end as nivel
      from public.perfilsociodemografico s
     where s.tipo = 'ADMINISTRATIVO' and s.estado = 'ACTIVO' and public._corr_correo_ok(lower(btrim(s.correo)))),
  ar as (
    select a.id, public._corr_norm(a.nombre) as n,
           case public._corr_norm(a.nombre) when 'GESTION HUMANA' then 'RECURSO HUMANO' else public._corr_norm(a.nombre) end as n1
      from public.areas a),
  cand as (
    select ar.id, ps.cargo, ps.correo, ps.nivel, 1 as via
      from ar join ps on ps.nivel <= 3 and (ps.narea = ar.n1 or ps.narea = split_part(ar.n, ' ', 1))
    union all
    select ar.id, ps.cargo, ps.correo, ps.nivel, 2
      from ar join ps on ps.nivel <= 3 and ps.ncargo like '%' || ar.n || '%'),
  mejor as (select c.id, min(c.via) as via from cand c group by c.id),
  nivel as (select c.id, min(c.nivel) as nivel from cand c join mejor m on m.id = c.id and m.via = c.via group by c.id)
  select distinct c.id, c.cargo, c.correo
    from cand c join mejor m on m.id = c.id and m.via = c.via join nivel n on n.id = c.id and n.nivel = c.nivel;
end $$;
revoke all on function public.corr_correos_perfil() from public, anon;
grant execute on function public.corr_correos_perfil() to authenticated;

-- El aviso al crear: un comunicado nuevo va a la Gerencia para su aprobación. Las entradas y salidas ya no avisan
-- aquí: su correo es la confirmación que envía corr_radicar con los archivos.
create or replace function public.trg_radicados_notificar_webhook()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_area text;
  v_para text;
  v_app text;
  v_url text;
  v_alc text;
  v_html text;
begin
  if new.tipo <> 'comunicado' then
    return new;
  end if;
  select nombre into v_area from public.areas where id = new.area_actual_id;
  select string_agg(a.nombre, ', ' order by a.nombre) into v_alc from public.areas a where a.id = any (new.areas_alcanzadas);
  select string_agg(distinct lower(u.email), ', ') into v_para
    from public.profiles p join auth.users u on u.id = p.id
   where p.es_aprobador_comunicados and u.email is not null;
  v_app := public._corr_secreto('CORR_APP_URL');
  v_url := case when v_app is not null then v_app || new.id::text end;
  v_html := public._corr_html('Nuevo comunicado para aprobación de la Gerencia', '#d81e2c', new.numero_radicado, null,
    jsonb_build_array(
      jsonb_build_array('Asunto', new.asunto),
      jsonb_build_array('Área que emite', v_area),
      jsonb_build_array('Áreas alcanzadas', coalesce(v_alc, 'Sin marcar: las elige la Gerencia al aprobar')),
      jsonb_build_array('Fecha', to_char(new.fecha_radicado at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI')),
      jsonb_build_array('Estado', 'Pendiente de aprobación')),
    null, v_url, 'Revisar y decidir en la app', null);
  perform public._corr_notificar(jsonb_build_object(
    'evento', 'comunicado_por_aprobar',
    'para', coalesce(v_para, ''),
    'cc', '',
    'asunto_correo', 'Comunicado por aprobar ' || new.numero_radicado || ' · ' || new.asunto,
    'html', v_html,
    'tipo', new.tipo, 'numero_radicado', new.numero_radicado, 'asunto', new.asunto,
    'contacto_label', 'Área que emite', 'contacto_valor', coalesce(v_area, '—'), 'area', v_area,
    'fecha', to_char(new.fecha_radicado at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'), 'estado', new.estado, 'url', v_url));
  return new;
exception when others then
  -- Un fallo del correo nunca impide crear el comunicado
  return new;
end $$;

-- 9) Quién radica por ahora: la cuenta de la Gerencia (la que está en permiso_gerencia) y la de Vinculaciones --------
do $$
declare
  n int;
begin
  -- Solo la primera vez (después se cambia desde «Áreas y usuarios»)
  if exists (select 1 from public.profiles where radica_correspondencia) then
    return;
  end if;
  update public.profiles p set radica_correspondencia = true
   where p.id in (select u.id from auth.users u join public.permiso_gerencia g on lower(g.email) = lower(u.email))
      or p.id in (select u.id from auth.users u where lower(u.email) like '%vincul%');
  get diagnostics n = row_count;
  if n <> 2 then
    raise exception 'Esperaba 2 cuentas (Gerencia y Vinculaciones) y encontré %', n;
  end if;
end $$;

notify pgrst, 'reload schema';

-- DESHACER (si hiciera falta):
--   alter policy radicados_insert on public.radicados with check (true);
--   alter policy radicados_select on public.radicados using ((area_actual_id = mi_area_id()) or (creado_por = auth.uid())
--     or (revisor_id = auth.uid()) or is_admin());
--   las 3 políticas adjuntos_storage_* con solo «bucket_id = 'adjuntos' and corr_puede_objeto(name)»;
--   drop trigger trg_adjuntos_before_delete on public.radicado_adjuntos;
--   y volver a las funciones de sql/205 (puede_gestionar_radicado, corr_puede_decidir, puede_aprobar_comunicados,
--   protect_profile_fields, trg_radicados_before_insert/update, decidir_comunicado de 3 argumentos). El webhook viejo
--   (trg_radicados_notificar_webhook) llevaba la URL escrita: se arma con las de Vault CORR_WEBHOOK_URL y CORR_APP_URL.
--   Las columnas nuevas y corr_area_correos se pueden dejar (vacías no hacen nada).
