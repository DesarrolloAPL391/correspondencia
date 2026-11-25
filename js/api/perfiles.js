import { supabase } from '../supabaseClient.js';

export async function getMyProfile() {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre_completo, area_id, rol, jefe_id, areas:area_id(nombre), jefe:jefe_id(id, nombre_completo)')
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
    .select('id, nombre_completo, rol, area_id, jefe_id, areas:area_id(nombre)')
    .order('nombre_completo');
  if (error) throw error;
  return data;
}

// El jefe inmediato (jefeId) es quien revisa los comunicados de esa persona; null = los revisa administración.
// Solo un administrador puede cambiar rol, área o jefe: si no, la base deja el valor como estaba.
export async function updateProfileAdmin(id, { rol, areaId, jefeId } = {}) {
  const cambios = {};
  if (rol !== undefined) cambios.rol = rol;
  if (areaId !== undefined) cambios.area_id = areaId;
  if (jefeId !== undefined) cambios.jefe_id = jefeId;
  const { data, error } = await supabase.from('profiles').update(cambios).eq('id', id).select().single();
  if (error) throw error;
  for (const [k, v] of Object.entries(cambios)) {
    if ((data?.[k] ?? null) !== (v ?? null)) throw new Error('La base no dejó hacer el cambio (solo un administrador puede hacerlo)');
  }
  return data;
}
