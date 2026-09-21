import { supabase } from '../supabaseClient.js';

export async function crearRadicado(payload) {
  const { data, error } = await supabase.from('radicados').insert(payload).select().single();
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
      asunto, estado, estado_aprobacion, area_actual_id, areas:area_actual_id(nombre)
    `)
    .order('created_at', { ascending: false });

  if (filtros.tipo) query = query.eq('tipo', filtros.tipo);
  if (filtros.estado) query = query.eq('estado', filtros.estado);
  if (filtros.areaId) query = query.eq('area_actual_id', filtros.areaId);
  if (filtros.texto) {
    const texto = `%${filtros.texto.replace(/[,%]/g, ' ').trim()}%`;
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

export async function decidirComunicado(id, decision, comentario) {
  const { data, error } = await supabase.rpc('decidir_comunicado', {
    p_radicado_id: id,
    p_decision: decision,
    p_comentario: comentario ?? null,
  });
  if (error) throw error;
  return data;
}

export async function contarRadicados() {
  const { data, error } = await supabase.from('radicados').select('estado, tipo, estado_aprobacion').limit(1000);
  if (error) throw error;

  const resumen = { total: data.length, porEstado: {}, porTipo: {}, comunicadosPendientes: 0 };
  for (const row of data) {
    resumen.porEstado[row.estado] = (resumen.porEstado[row.estado] ?? 0) + 1;
    resumen.porTipo[row.tipo] = (resumen.porTipo[row.tipo] ?? 0) + 1;
    if (row.tipo === 'comunicado' && row.estado_aprobacion === 'pendiente') {
      resumen.comunicadosPendientes += 1;
    }
  }
  return resumen;
}
