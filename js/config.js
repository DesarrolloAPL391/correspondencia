// Clave "publishable" (antes llamada anon key): es segura de exponer en el
// cliente porque el control de acceso real lo hacen las políticas RLS en
// Supabase, no el secreto de esta clave. NUNCA pongas aquí un token
// "sbp_..." (Personal Access Token) — ese es de administración de cuenta.
export const SUPABASE_URL = 'https://ggbyeftqatnahlpunqek.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_0F7QGgUjkWBI82qjfutdyQ_wF1e_6Jy';
