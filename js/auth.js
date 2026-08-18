import { supabase } from './supabaseClient.js';

export async function signUp(email, password, nombreCompleto, areaId) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { nombre_completo: nombreCompleto, area_id: areaId } },
  });
  if (error) throw error;
  return data;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    // Una sesión guardada inválida o vencida no debe bloquear el arranque de
    // la app: se trata como "sin sesión" y se muestra el login normalmente.
    console.error('No se pudo restaurar la sesión:', error);
    return null;
  }
  return data.session;
}

export function onAuthStateChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => callback(event, session));
  return () => data.subscription.unsubscribe();
}
