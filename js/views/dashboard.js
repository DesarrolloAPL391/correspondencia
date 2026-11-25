import { contarRadicados } from '../api/radicados.js';
import { getState } from '../state.js';
import { escapeHtml, formatEstado } from '../utils/format.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';
import { maybeAutoStartTour } from '../tourSteps.js';

const ESTADOS = [
  { valor: 'pendiente', icono: '⏳' },
  { valor: 'en_tramite', icono: '🔄' },
  { valor: 'respondido', icono: '✅' },
  { valor: 'cerrado', icono: '📁' },
];

export async function renderDashboard() {
  const { profile } = getState();
  const saludo = profile?.nombre_completo ? `, ${escapeHtml(profile.nombre_completo)}` : '';

  getAppContainer().innerHTML = `<h1>Bienvenido${saludo}</h1><p>Cargando resumen...</p>`;

  try {
    const resumen = await contarRadicados(profile);
    getAppContainer().innerHTML = `
      <h1>Bienvenido${saludo}</h1>
      <div class="quick-actions">
        <a class="btn" href="#/radicar/entrada">+ Radicar entrada</a>
        <a class="btn" href="#/radicar/salida">+ Radicar salida</a>
        <a class="btn" href="#/radicar/comunicado">+ Nuevo comunicado</a>
        <a class="btn btn--secondary" href="#/radicados">Ver todos</a>
      </div>
      <h2>Resumen</h2>
      <div class="stat-grid">
        <div class="stat-card">
          <span class="stat-icon">📊</span>
          <span class="stat-num">${resumen.total}</span>
          <span class="stat-label">Total</span>
        </div>
        <div class="stat-card">
          <span class="stat-icon">📥</span>
          <span class="stat-num">${resumen.porTipo.entrada ?? 0}</span>
          <span class="stat-label">Entrada</span>
        </div>
        <div class="stat-card">
          <span class="stat-icon">📤</span>
          <span class="stat-num">${resumen.porTipo.salida ?? 0}</span>
          <span class="stat-label">Salida</span>
        </div>
        <div class="stat-card">
          <span class="stat-icon">📣</span>
          <span class="stat-num">${resumen.porTipo.comunicado ?? 0}</span>
          <span class="stat-label">Comunicados</span>
        </div>
        ${resumen.porRevisar || profile?.rol === 'admin' ? `
        <div class="stat-card" id="stat-comunicados-pendientes" title="Comunicados que te toca revisar como jefe inmediato${profile?.rol === 'admin' ? ' o como administrador' : ''}">
          <span class="stat-icon">🖊️</span>
          <span class="stat-num">${resumen.porRevisar}</span>
          <span class="stat-label">Por revisar</span>
        </div>` : ''}
        ${ESTADOS.map(({ valor, icono }) => `
          <div class="stat-card">
            <span class="stat-icon">${icono}</span>
            <span class="stat-num">${resumen.porEstado[valor] ?? 0}</span>
            <span class="stat-label">${formatEstado(valor)}</span>
          </div>
        `).join('')}
      </div>
    `;
    maybeAutoStartTour(profile);
  } catch (err) {
    showToast(err.message ?? 'No se pudo cargar el resumen', 'error');
  }
}
