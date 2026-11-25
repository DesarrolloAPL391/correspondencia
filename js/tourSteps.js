import { startTour } from './utils/tour.js';

// Súbelo cuando el menú o el flujo cambien lo suficiente como para que valga
// la pena mostrarle el recorrido otra vez a quien ya lo había visto.
const TOUR_VERSION = 'v3';

function storageKey(profile) {
  return `correspondencia-tour-${TOUR_VERSION}-${profile?.id ?? 'anon'}`;
}

export function buildTourSteps(profile) {
  const steps = [
    {
      title: '👋 Bienvenido a Correspondencia',
      text: 'Este recorrido rápido te muestra qué puedes hacer con tu cuenta. Puedes volver a verlo cuando quieras con el botón "❓ Tutorial" de la barra superior.',
    },
    {
      selector: 'a[href="#/entradas"]',
      title: 'Entradas',
      text: 'Aquí están los documentos que tu área RECIBE. Con el botón "+ Radicar entrada" registras uno nuevo: verás su número consecutivo (2026-ENT-0001) en el formulario antes de guardarlo.',
    },
    {
      selector: 'a[href="#/salidas"]',
      title: 'Salidas',
      text: 'Aquí están los documentos que tu área ENVÍA. Con el botón "+ Radicar salida" registras uno nuevo, con su propia numeración (2026-SAL-0001) y su "Medio de envío" (mensajería, correo, entrega personal).',
    },
    {
      selector: 'a[href="#/comunicados"]',
      title: 'Comunicados',
      text: 'Cualquier área puede subir aquí el borrador de un comunicado (PDF o Word). Se crea con su número consecutivo (2026-COM-0001) y lo revisa tu jefe inmediato (si no tienes, un administrador): lo aprueba o lo rechaza y monta la versión final. Si lo rechaza, lo corriges y lo reenvías con el mismo número.',
    },
    {
      selector: 'a[href="#/radicados"]',
      title: 'Todos',
      text: 'Aquí ves todos los radicados de tu área (o los que tú creaste) mezclados: entradas, salidas y comunicados. Entra a cualquiera para ver sus adjuntos, su historial, o para reasignarlo a otra área y cambiar su estado.',
    },
  ];

  // La tarjeta «Por revisar» solo sale si eres jefe de alguien con comunicados pendientes o administrador
  if (profile?.rol === 'admin' || document.getElementById('stat-comunicados-pendientes')) steps.push({
    selector: '#stat-comunicados-pendientes',
    title: 'Revisar comunicados',
    text: 'Si eres jefe inmediato de alguien, aquí ves cuántos de sus comunicados te toca revisar ("Por revisar"). Entra a uno pendiente: en "Aprobación del comunicado" subes la versión final y decides aprobar o rechazar.',
  });

  if (profile?.rol === 'admin') {
    steps.push({
      selector: 'a[href="#/administracion"]',
      title: 'Administración',
      text: 'Desde aquí administras las áreas de la organización y puedes cambiar el área o el rol de otros usuarios.',
    });
  }

  steps.push({
    title: '¿Necesitas verlo de nuevo?',
    text: 'Este tutorial siempre está disponible desde el botón "❓ Tutorial" en la barra superior, cuando quieras repasarlo.',
  });

  return steps;
}

export function launchTour(profile) {
  startTour(buildTourSteps(profile));
}

export function maybeAutoStartTour(profile) {
  if (!profile) return;
  try {
    const key = storageKey(profile);
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch {
    return;
  }
  setTimeout(() => launchTour(profile), 600);
}
