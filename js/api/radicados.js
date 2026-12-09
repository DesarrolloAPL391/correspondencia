import { supabase } from '../supabaseClient.js';
import { apruebaComunicados } from './perfiles.js';

// Los comunicados se crean directo (la base solo deja crear así los comunicados). Las entradas y salidas van por
// radicarConArchivo: sin archivo no se pueden guardar (sql/239).
export async function crearRadicado(payload) {
  const { data, error } = await supabase.from('radicados').insert(payload).select().single();
  if (error) throw error;
  return data;
}

// Entrada o salida: los archivos ya subidos a «<id>/…» y sus enlaces; la base crea el radicado con ellos y envía la
// confirmación al remitente con copia al destinatario, todo en una sola operación. Devuelve { id, numero_radicado, enviado, para, cc }.
export async function radicarConArchivo(id, tipo, datos, adjuntos) {
  const { data, error } = await supabase.rpc('corr_radicar', { p_id: id, p_tipo: tipo, p_datos: datos, p_adjuntos: adjuntos });
  if (error) throw error;
  return data;
}

// Reenviar la confirmación de una entrada o salida, con enlaces nuevos
export async function confirmarEnvio(id, enlaces) {
  const { data, error } = await supabase.rpc('corr_confirmar_envio', { p_id: id, p_enlaces: enlaces });
  if (error) throw error;
  return data;
}

// Enviar (o reenviar) el comunicado aprobado a los jefes de las áreas alcanzadas. Devuelve { enviado, correos, sin_correo }.
export async function enviarComunicado(id, enlaces) {
  const { data, error } = await supabase.rpc('corr_enviar_comunicado', { p_id: id, p_enlaces: enlaces ?? null });
  if (error) throw error;
  return data;
}

export async function proximoNumeroRadicado(tipo) {
  const { data, error } = await supabase.rpc('proximo_numero_radicado', { p_tipo: tipo });
  if (error) throw error;
  return data;
}

export async function listRadicados(filtros = {}) {
  let query = supabase
    .from('radicados')
    .select(`
      id, numero_radicado, tipo, fecha_radicado, remitente, destinatario,
      asunto, estado, estado_aprobacion, area_actual_id, remitente_correo, areas_alcanzadas, correo_enviado_at,
      areas:area_actual_id(nombre)
    `)
    .order('created_at', { ascending: false });

  if (filtros.tipo) query = query.eq('tipo', filtros.tipo);
  if (filtros.estado) query = query.eq('estado', filtros.estado);
  if (filtros.areaId) query = query.eq('area_actual_id', filtros.areaId);
  if (filtros.texto) {
    const texto = `%${filtros.texto.replace(/[,%()*"\\:]/g, ' ').trim()}%`;
    query = query.or(
      `asunto.ilike.${texto},remitente.ilike.${texto},destinatario.ilike.${texto},numero_radicado.ilike.${texto}`
    );
  }

  const desde = filtros.desde ?? 0;
  const hasta = filtros.hasta ?? desde + 24;
  query = query.range(desde, hasta);

  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function getRadicadoById(id) {
  const { data, error } = await supabase
    .from('radicados')
    .select(`
      *,
      area_actual:area_actual_id(id, nombre),
      area_origen:area_origen_id(id, nombre),
      creador:creado_por(id, nombre_completo)
    `)
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

export async function listMovimientos(radicadoId) {
  const { data, error } = await supabase
    .from('radicado_movimientos')
    .select(`
      *,
      area_anterior:area_anterior_id(nombre),
      area_nueva:area_nueva_id(nombre),
      usuario:usuario_id(nombre_completo)
    `)
    .eq('radicado_id', radicadoId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function reasignarRadicado(id, { areaNuevaId, estadoNuevo, comentario } = {}) {
  const { data, error } = await supabase.rpc('reasignar_radicado', {
    p_radicado_id: id,
    p_area_nueva_id: areaNuevaId ?? null,
    p_estado_nuevo: estadoNuevo ?? null,
    p_comentario: comentario ?? null,
  });
  if (error) throw error;
  return data;
}

// La Gerencia decide. Al aprobar: las áreas alcanzadas (una, varias o todas) y los enlaces a la versión final; la base
// lo envía a los jefes de esas áreas y devuelve el radicado (correo_enviado_at dice si salió).
export async function decidirComunicado(id, decision, comentario, { areas, enlaces } = {}) {
  const { data, error } = await supabase.rpc('decidir_comunicado', {
    p_radicado_id: id,
    p_decision: decision,
    p_comentario: comentario ?? null,
    p_areas: areas ?? null,
    p_enlaces: enlaces ?? null,
  });
  if (error) throw error;
  return data;
}

// Devuelve a la Gerencia un comunicado RECHAZADO, con el mismo número (quien lo creó o un administrador)
export async function reenviarComunicado(id, comentario) {
  const { data, error } = await supabase.rpc('reenviar_comunicado', {
    p_radicado_id: id,
    p_comentario: comentario ?? null,
  });
  if (error) throw error;
  return data;
}

// Lo mismo que deja la base (corr_puede_decidir, sql/239): los comunicados solo los aprueba la Gerencia
export function puedeDecidirComunicado(radicado, profile) {
  return !!(radicado && radicado.tipo === 'comunicado' && apruebaComunicados(profile));
}

// El correo que debía salir y no salió: la confirmación de una entrada o salida, o el comunicado aprobado a las áreas.
// Los radicados de antes de sql/239 no tienen correo del remitente ni áreas alcanzadas: a esos no se les pide.
export function correoSinEnviar(r) {
  if (!r || r.correo_enviado_at) return false;
  if (r.tipo === 'comunicado') return r.estado_aprobacion === 'aprobado' && !!r.areas_alcanzadas?.length;
  return !!r.remitente_correo;
}

// Nombres de las áreas alcanzadas («Todas las áreas» si son todas las activas)
export function nombresAreas(ids, areas) {
  const l = (ids ?? []).filter(Boolean);
  if (!l.length) return '';
  const activas = (areas ?? []).filter((a) => a.activo !== false);
  if (activas.length && activas.every((a) => l.includes(a.id))) return 'Todas las áreas';
  return l.map((id) => (areas ?? []).find((a) => a.id === id)?.nombre ?? 'Área').sort((x, y) => x.localeCompare(y, 'es')).join(', ');
}

export async function contarRadicados(profile) {
  const filas = [];
  for (let d = 0; d < 100000; d += 1000) {
    const { data, error } = await supabase.from('radicados')
      .select('id, estado, tipo, estado_aprobacion, creado_por, remitente_correo, areas_alcanzadas, correo_enviado_at')
      .order('id').range(d, d + 999);
    if (error) throw error;
    filas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  const resumen = { total: filas.length, porEstado: {}, porTipo: {}, comunicadosPendientes: 0, porAprobar: 0, misPendientes: 0, sinEnviar: 0 };
  for (const row of filas) {
    resumen.porEstado[row.estado] = (resumen.porEstado[row.estado] ?? 0) + 1;
    resumen.porTipo[row.tipo] = (resumen.porTipo[row.tipo] ?? 0) + 1;
    if (row.tipo === 'comunicado' && row.estado_aprobacion === 'pendiente') {
      resumen.comunicadosPendientes += 1;
      if (puedeDecidirComunicado(row, profile)) resumen.porAprobar += 1;
      if (row.creado_por === profile?.id) resumen.misPendientes += 1;
    }
    if (correoSinEnviar(row)) resumen.sinEnviar += 1;
  }
  return resumen;
}
