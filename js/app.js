import { signOut } from './auth.js';
import { refreshSession, watchSession } from './session.js';
import { setupThemeToggle } from './theme.js';
import { getState, subscribe } from './state.js';
import { registerRoute, setAuthGuard, start, navigate } from './router.js';
import { showToast } from './utils/toast.js';
import { escapeHtml } from './utils/format.js';
import { renderLogin } from './views/login.js';
import { renderRegistro } from './views/registro.js';
import { renderDashboard } from './views/dashboard.js';
import { renderRadicarForm } from './views/radicarForm.js';
import { renderListado } from './views/listado.js';
import { renderDetalle } from './views/detalle.js';
import { renderAdministracion } from './views/administracion.js';
import { launchTour } from './tourSteps.js';
import { veEntradasSalidas } from './api/perfiles.js';

function renderNav() {
  const nav = document.getElementById('nav');
  const { session, profile } = getState();

  if (!session) {
    nav.innerHTML = '';
    return;
  }

  nav.innerHTML = `
    <a href="#/">Inicio</a>
    ${veEntradasSalidas(profile) ? '<a href="#/entradas">Entradas</a> <a href="#/salidas">Salidas</a>' : ''}
    <a href="#/comunicados">Comunicados</a>
    <a href="#/radicados">Todos</a>
    ${profile?.rol === 'admin' ? '<a href="#/administracion">Administración</a>' : ''}
    <span class="nav-user">${escapeHtml(profile?.nombre_completo ?? '')} · ${escapeHtml(profile?.areas?.nombre ?? '')}</span>
    <button id="btn-tutorial" type="button" class="btn-tutorial" title="Ver tutorial de la app">❓ Tutorial</button>
    <button id="btn-logout" type="button">Salir</button>
  `;

  document.getElementById('btn-tutorial').addEventListener('click', () => {
    navigate('/');
    launchTour(getState().profile);
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await signOut();
    navigate('/login');
  });

  updateActiveNavLink();
}

// Las pantallas de crear un radicado cuelgan de su sección: estando en
// "#/radicar/salida" el enlace resaltado del menú debe ser "Salidas".
const SECCION_DE_RUTA = {
  '#/radicar/entrada': '#/entradas',
  '#/radicar/salida': '#/salidas',
  '#/radicar/comunicado': '#/comunicados',
};

function updateActiveNavLink() {
  const hash = window.location.hash || '#/';
  const current = SECCION_DE_RUTA[hash] ?? hash;
  document.querySelectorAll('#nav a').forEach((link) => {
    link.classList.toggle('active', link.getAttribute('href') === current);
  });
}

function renderOfflineBanner() {
  let banner = document.getElementById('offline-banner');
  if (!navigator.onLine) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'offline-banner';
      banner.className = 'offline-banner';
      banner.textContent = 'Sin conexión: puedes navegar, pero radicar, listar y adjuntar requieren internet.';
      document.body.insertBefore(banner, document.body.firstChild);
    }
  } else if (banner) {
    banner.remove();
  }
}

function showUpdateBanner() {
  if (document.getElementById('update-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'update-banner';
  banner.className = 'update-banner';
  banner.innerHTML = `
    <span>Hay una nueva versión de la app disponible.</span>
    <button type="button" id="btn-actualizar-app">Actualizar</button>
  `;
  document.body.insertBefore(banner, document.body.firstChild);
  document.getElementById('btn-actualizar-app').addEventListener('click', () => {
    window.location.reload();
  });
}

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  // Si ya había un service worker controlando esta página antes de registrar,
  // cualquier "controllerchange" posterior es una actualización real (no la
  // primera instalación), y ahí sí avisamos.
  const hadControllerAlready = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.register('./service-worker.js').catch(() => {});

  // No recargamos solos: así no se pierde nada si el usuario está a mitad de
  // llenar un formulario. Solo mostramos el aviso y dejamos que decida cuándo.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadControllerAlready) showUpdateBanner();
  });
}

setAuthGuard((route) => {
  const { session, profile } = getState();
  if (route.requiresAuth && !session) {
    navigate('/login');
    return false;
  }
  if (route.adminOnly && profile?.rol !== 'admin') {
    showToast('No tienes permisos de administrador', 'error');
    navigate('/');
    return false;
  }
  return true;
});

registerRoute('/login', renderLogin, { requiresAuth: false });
registerRoute('/registro', renderRegistro, { requiresAuth: false });
registerRoute('/', renderDashboard);
registerRoute('/radicar/:tipo', renderRadicarForm);
registerRoute('/entradas', () => renderListado({ tipo: 'entrada' }));
registerRoute('/salidas', () => renderListado({ tipo: 'salida' }));
registerRoute('/comunicados', () => renderListado({ tipo: 'comunicado' }));
registerRoute('/radicados', () => renderListado());
registerRoute('/radicados/:id', renderDetalle);
registerRoute('/administracion', renderAdministracion, { adminOnly: true });

async function bootstrap() {
  setupThemeToggle();

  try {
    await refreshSession();
  } catch (err) {
    // Nunca dejar la app en blanco por un fallo al restaurar sesión/perfil:
    // en el peor caso, se sigue como si no hubiera sesión.
    console.error('No se pudo restaurar la sesión:', err);
  }
  renderNav();
  subscribe(renderNav);

  watchSession();

  window.addEventListener('hashchange', updateActiveNavLink);

  window.addEventListener('online', renderOfflineBanner);
  window.addEventListener('offline', renderOfflineBanner);
  renderOfflineBanner();

  start();

  setupServiceWorker();
}

bootstrap();
