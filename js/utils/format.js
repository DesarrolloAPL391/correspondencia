export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFecha(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
}

const ESTADOS = {
  pendiente: 'Pendiente',
  en_tramite: 'En trámite',
  respondido: 'Respondido',
  cerrado: 'Cerrado',
};

export function formatEstado(estado) {
  return ESTADOS[estado] ?? estado ?? '';
}

const TIPOS = { entrada: 'Entrada', salida: 'Salida', comunicado: 'Comunicado' };

export function formatTipo(tipo) {
  return TIPOS[tipo] ?? tipo ?? '';
}

const MEDIOS = {
  fisico: 'Físico',
  mensajeria: 'Mensajería',
  correo_electronico: 'Correo electrónico',
  entrega_personal: 'Entrega personal',
  otro: 'Otro',
};

export function formatMedio(medio) {
  return MEDIOS[medio] ?? medio ?? '';
}

const ESTADOS_APROBACION = {
  pendiente: 'Pendiente de aprobación',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
};

export function formatEstadoAprobacion(estado) {
  return ESTADOS_APROBACION[estado] ?? estado ?? '';
}
