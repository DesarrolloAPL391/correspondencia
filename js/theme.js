const STORAGE_KEY = 'correspondencia-theme';

export function getTheme() {
  return localStorage.getItem(STORAGE_KEY) || 'light';
}

export function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEY, theme);
}

export function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  return next;
}

export function setupThemeToggle() {
  const button = document.getElementById('theme-toggle');
  if (!button) return;

  const render = () => {
    const isDark = getTheme() === 'dark';
    button.textContent = isDark ? '☀️' : '🌙';
    button.title = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  };

  applyTheme(getTheme());
  render();

  button.addEventListener('click', () => {
    toggleTheme();
    render();
  });
}
