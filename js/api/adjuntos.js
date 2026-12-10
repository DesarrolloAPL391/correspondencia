import { supabase } from '../supabaseClient.js';

const BUCKET = 'adjuntos';
// Lo que dura el enlace a un archivo en los correos de confirmación y de comunicados (sql/239)
export const ENLACE_DIAS = 30;

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
export const nuevoId = uuid;

// La ruta en el almacenamiento va sin tildes ni símbolos (los rechaza); el nombre real queda en la tabla.
// Los puntos seguidos («incapacidades..pdf») quedan en uno: corr_radicar rechaza toda ruta con «..»
export async function subirArchivo(radicadoId, file) {
  const limpio = String(file.name || 'archivo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/\.{2,}/g, '.').slice(-80) || 'archivo';
  const ruta = `${radicadoId}/${uuid()}-${limpio}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, file, { contentType: file.type || 'application/octet-stream' });
  if (error) throw error;
  return ruta;
}

export async function subirAdjunto(radicadoId, file, categoria = null) {
  const ruta = await subirArchivo(radicadoId, file);
  const { data, error } = await supabase
    .from('radicado_adjuntos')
    .insert({
      radicado_id: radicadoId,
      nombre_archivo: file.name,
      ruta_storage: ruta,
      tipo_mime: file.type || null,
      tamano_bytes: file.size,
      categoria,
    })
    .select()
    .single();
  if (error) {
    await borrarArchivos([ruta]);
    throw error;
  }
  return data;
}

export async function borrarArchivos(rutas) {
  if (!rutas.length) return;
  try { await supabase.storage.from(BUCKET).remove(rutas); } catch { /* quedan sueltos, sin fila */ }
}

export async function listAdjuntos(radicadoId) {
  const { data, error } = await supabase
    .from('radicado_adjuntos')
    .select('*')
    .eq('radicado_id', radicadoId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function getSignedUrl(ruta) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(ruta, 60 * 5);
  if (error) throw error;
  return data.signedUrl;
}

// Enlaces firmados para los correos (la base solo acepta enlaces a archivos de ESE radicado): [{ nombre, url }]
export async function enlacesFirmados(archivos) {
  const out = [];
  for (const a of archivos) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.ruta, ENLACE_DIAS * 86400);
    if (error || !data?.signedUrl) throw error ?? new Error('No se pudo preparar el enlace al archivo');
    out.push({ nombre: a.nombre, url: data.signedUrl });
  }
  return out;
}

// Primero la fila (ahí la base revisa el permiso y que una entrada o salida no quede sin archivo); después el archivo
export async function eliminarAdjunto(id, ruta) {
  const { data, error } = await supabase.from('radicado_adjuntos').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('No tienes permiso para eliminar ese adjunto');
  await borrarArchivos([ruta]);
}
