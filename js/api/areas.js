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
