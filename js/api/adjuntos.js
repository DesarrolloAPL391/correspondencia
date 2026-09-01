import { supabase } from '../supabaseClient.js';

const BUCKET = 'adjuntos';

export async function subirAdjunto(radicadoId, file, categoria = null) {
  const ruta = `${radicadoId}/${crypto.randomUUID()}-${file.name}`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(ruta, file);
  if (uploadError) throw uploadError;

  const { data, error } = await supabase
    .from('radicado_adjuntos')
    .insert({
      radicado_id: radicadoId,
      nombre_archivo: file.name,
      ruta_storage: ruta,
      tipo_mime: file.type,
      tamano_bytes: file.size,
      categoria,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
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

export async function eliminarAdjunto(id, ruta) {
  const { error: storageError } = await supabase.storage.from(BUCKET).remove([ruta]);
  if (storageError) throw storageError;

  const { error } = await supabase.from('radicado_adjuntos').delete().eq('id', id);
  if (error) throw error;
}
