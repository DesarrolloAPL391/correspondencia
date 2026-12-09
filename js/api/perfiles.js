import { supabase } from '../supabaseClient.js';

const CAMPOS = 'id, nombre_completo, area_id, rol, radica_correspondencia, es_aprobador_comunicados, areas:area_id(nombre)';

export async function getMyProfile() {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select(CAMPOS)
    .eq('id', user.id)
    .single();
  if (error) throw error;
  return data;
}

// Lo mismo que deja la base (sql/239): entradas y salidas solo las radican (y ven) las cuentas marcadas;
// los comunicados solo los aprueba la Gerencia (es_aprobador_comunicados).
export const esAdmin = (profile) => profile?.rol === 'admin';
export const puedeRadicar = (profile) => !!profile?.radica_correspondencia;
export const veEntradasSalidas = (profile) => esAdmin(profile) || puedeRadicar(profile);
export const apruebaComunicados = (profile) => !!profile?.es_aprobador_comunicados;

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
    .select('id, nombre_completo, rol, area_id, radica_correspondencia, es_aprobador_comunicados, areas:area_id(nombre)')
    .order('nombre_completo');
  if (error) throw error;
  return data;
}

// Solo un administrador cambia rol, área y los permisos de radicar y aprobar: si no, la base deja el valor como estaba.
export async function updateProfileAdmin(id, { rol, areaId, radica, aprueba } = {}) {
  const cambios = {};
  if (rol !== undefined) cambios.rol = rol;
  if (areaId !== undefined) cambios.area_id = areaId;
  if (radica !== undefined) cambios.radica_correspondencia = radica;
  if (aprueba !== undefined) cambios.es_aprobador_comunicados = aprueba;
  const { data, error } = await supabase.from('profiles').update(cambios).eq('id', id).select().single();
  if (error) throw error;
  for (const [k, v] of Object.entries(cambios)) {
    if ((data?.[k] ?? null) !== (v ?? null)) throw new Error('La base no dejó hacer el cambio (solo un administrador puede hacerlo)');
  }
  return data;
}
