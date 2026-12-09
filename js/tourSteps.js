import { startTour } from './utils/tour.js';
import { veEntradasSalidas, puedeRadicar, apruebaComunicados } from './api/perfiles.js';

// Súbelo cuando el menú o el flujo cambien lo suficiente como para que valga
// la pena mostrarle el recorrido otra vez a quien ya lo había visto.
const TOUR_VERSION = 'v4';

function storageKey(profile) {
  return `correspondencia-tour-${TOUR_VERSION}-${profile?.id ?? 'anon'}`;
}

export function buildTourSteps(profile) {
  const steps = [
    {
      title: '👋 Bienvenido a Correspondencia',
      text: 'Este recorrido rápido te muestra qué puedes hacer con tu cuenta. Puedes volver a verlo cuando quieras con el botón "❓ Tutorial" de la barra superior.',
    },
  ];

  // Entradas y salidas: solo las cuentas autorizadas (y administración)
  if (veEntradasSalidas(profile)) {
    steps.push(
      {
        selector: 'a[href="#/entradas"]',
        title: 'Entradas',
        text: `Los documentos que RECIBE la empresa. ${puedeRadicar(profile) ? 'Con "+ Radicar entrada" registras uno: escribe el remitente y el destinatario con sus correos y adjunta el archivo (sin archivo no se guarda). Al radicar, al remitente le llega una confirmación con copia al destinatario.' : 'Los radican solo las cuentas autorizadas.'}`,
      },
      {
        selector: 'a[href="#/salidas"]',
        title: 'Salidas',
        text: 'Los documentos que la empresa ENVÍA, con su propia numeración (2026-SAL-0001). Igual que las entradas: con su archivo, sin aprobación, y con la confirmación por correo al remitente con copia al destinatario.',
      },
    );
  }

  steps.push(
    {
      selector: 'a[href="#/comunicados"]',
      title: 'Comunicados',
      text: 'Cualquier área sube aquí el borrador de un comunicado (PDF o Word) y marca las ÁREAS ALCANZADAS: una, varias o todas. Lo aprueba SOLO la Gerencia, que monta la versión final; al aprobarlo, le llega al correo de los directores o jefes de esas áreas. Si lo rechaza, lo corriges y lo reenvías con el mismo número.',
    },
    {
      selector: 'a[href="#/radicados"]',
      title: 'Todos',
      text: 'Aquí ves todos los radicados que te corresponden. Entra a cualquiera para ver sus adjuntos y su historial. Si un correo no salió, aparece "📧 Sin enviar" y desde el radicado lo reenvías.',
    },
  );

  if (apruebaComunicados(profile) && document.getElementById('stat-comunicados-pendientes')) steps.push({
    selector: '#stat-comunicados-pendientes',
    title: 'Aprobar comunicados',
    text: 'Aquí ves cuántos comunicados te toca decidir. Entra a uno pendiente: confirma o cambia las áreas alcanzadas, sube la versión final y aprueba (se envía a los jefes de esas áreas) o rechaza.',
  });

  if (profile?.rol === 'admin') {
    steps.push({
      selector: 'a[href="#/administracion"]',
      title: 'Administración',
      text: 'Aquí administras las áreas y los correos de sus directores o jefes (a ellos les llegan los comunicados aprobados), y quién radica entradas y salidas o aprueba comunicados.',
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
