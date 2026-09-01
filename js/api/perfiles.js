import { supabase } from '../supabaseClient.js';

export async function getMyProfile() {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre_completo, area_id, rol, es_aprobador_comunicados, areas(nombre)')
    .eq('id', user.id)
    .single();
  if (error) throw error;
  return data;
}

export async function updateMyProfile({ nombreCompleto }) {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('profiles')
    .update({ nombre_completo: nombreCompleto })
    .eq('id', user.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre_completo, rol, area_id, areas(nombre)')
    .order('nombre_completo');
  if (error) throw error;
  return data;
}

export async function updateProfileAdmin(id, { rol, areaId } = {}) {
  const cambios = {};
  if (rol !== undefined) cambios.rol = rol;
  if (areaId !== undefined) cambios.area_id = areaId;
  const { data, error } = await supabase.from('profiles').update(cambios).eq('id', id).select().single();
  if (error) throw error;
  return data;
}
