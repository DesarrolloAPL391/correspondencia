import { supabase } from '../supabaseClient.js';

export async function listAreas(soloActivas = true) {
  let query = supabase.from('areas').select('*').order('nombre');
  if (soloActivas) query = query.eq('activo', true);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function crearArea(nombre) {
  const { data, error } = await supabase.from('areas').insert({ nombre }).select().single();
  if (error) throw error;
  return data;
}

export async function actualizarArea(id, cambios) {
  const { data, error } = await supabase.from('areas').update(cambios).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

// Correos de los directores o jefes de cada área: a ellos les llega el comunicado aprobado (sql/239). Solo administración.
export async function listCorreosAreas() {
  const { data, error } = await supabase.from('corr_area_correos').select('area_id, correos');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((x) => [x.area_id, x.correos ?? []]));
}

// La base los deja en minúsculas, sin repetidos y ordenados; devuelve lo que quedó
export async function guardarCorreosArea(areaId, correos) {
  const { data, error } = await supabase.from('corr_area_correos')
    .upsert({ area_id: areaId, correos }, { onConflict: 'area_id' }).select('area_id, correos').single();
  if (error) throw error;
  return data.correos ?? [];
}

// El correo que sugiere el Perfil para cada área (el de mayor cargo). Solo administración.
export async function sugerenciasCorreos() {
  const { data, error } = await supabase.rpc('corr_correos_perfil');
  if (error) throw error;
  return data ?? [];
}

// Cuántos correos tiene cada área (sin decir cuáles): para la Gerencia al aprobar
export async function cuantosCorreosPorArea() {
  const { data, error } = await supabase.rpc('corr_areas_correo');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((x) => [x.area_id, x.correos]));
}
