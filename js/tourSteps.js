import { startTour } from './utils/tour.js';

const TOUR_VERSION = 'v1';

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
      selector: 'a[href="#/radicar/entrada"]',
      title: 'Radicar entrada',
      text: 'Regístralo cuando tu área RECIBE un documento (de otra área o de afuera). Queda con un número consecutivo automático, por ejemplo 2026-ENT-0001.',
    },
    {
      selector: 'a[href="#/radicar/salida"]',
      title: 'Radicar salida',
      text: 'Regístralo cuando tu área ENVÍA un documento. Tiene su propia numeración (2026-SAL-0001) y su propio "Medio de envío" (mensajería, correo, entrega personal).',
    },
    {
      selector: 'a[href="#/radicar/comunicado"]',
      title: 'Comunicado',
      text: 'Cualquier área puede subir aquí el borrador de un comunicado (PDF o Word) para que Gerencia lo revise. Gerencia lo aprueba o lo rechaza y monta la versión final.',
    },
    {
      selector: 'a[href="#/radicados"]',
      title: 'Listado',
      text: 'Aquí ves los radicados de tu área (o los que tú creaste). Entra a cualquiera para ver sus adjuntos, su historial, o para reasignarlo a otra área y cambiar su estado.',
    },
  ];

  if (profile?.es_aprobador_comunicados) {
    steps.push({
      selector: '#stat-comunicados-pendientes',
      title: 'Aprobar comunicados',
      text: 'Como Gerencia, aquí ves cuántos comunicados están "Por aprobar". Entra a uno pendiente para ver la sección "Aprobación del comunicado", donde subes la versión final y decides aprobar o rechazar.',
    });
  }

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
