const routes = [];
let guard = null;

export function registerRoute(pattern, renderFn, opts = {}) {
  const paramNames = [];
  const regexBody = pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment;
    })
    .join('/');
  const regex = new RegExp(`^${regexBody}$`);
  routes.push({
    regex,
    paramNames,
    renderFn,
    requiresAuth: opts.requiresAuth !== false,
    adminOnly: !!opts.adminOnly,
  });
}

export function setAuthGuard(fn) {
  guard = fn;
}

function currentPath() {
  const hash = window.location.hash.slice(1);
  return hash || '/';
}

function playEnterAnimation() {
  const container = document.getElementById('app');
  container.classList.remove('app-enter');
  void container.offsetWidth; // fuerza reflow para poder reiniciar la animación
  container.classList.add('app-enter');
}

export async function resolve() {
  const path = currentPath();
  for (const route of routes) {
    const match = path.match(route.regex);
    if (!match) continue;

    const params = {};
    route.paramNames.forEach((name, i) => {
      params[name] = decodeURIComponent(match[i + 1]);
    });

    if (guard && !guard(route)) return;

    await route.renderFn(params);
    playEnterAnimation();
    return;
  }

  document.getElementById('app').innerHTML = '<p>Página no encontrada.</p>';
  playEnterAnimation();
}

export function navigate(path) {
  if (currentPath() === path) {
    resolve();
    return;
  }
  window.location.hash = path;
}

export function start() {
  window.addEventListener('hashchange', resolve);
  resolve();
}
