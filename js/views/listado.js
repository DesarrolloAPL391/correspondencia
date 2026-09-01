import { listRadicados } from '../api/radicados.js';
import { listAreas } from '../api/areas.js';
import { escapeHtml, formatFecha, formatEstado, formatTipo, formatEstadoAprobacion } from '../utils/format.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';

const PAGE_SIZE = 25;

export async function renderListado() {
  let areas = [];
  try {
    areas = await listAreas();
  } catch (err) {
    showToast(err.message ?? 'No se pudieron cargar las áreas', 'error');
  }

  getAppContainer().innerHTML = `
    <h1>Radicados</h1>
    <form id="filtros" class="filtros">
      <input type="text" name="texto" placeholder="Buscar por asunto, remitente, destinatario o número">
      <select name="tipo">
        <option value="">Todos los tipos</option>
        <option value="entrada">Entrada</option>
        <option value="salida">Salida</option>
        <option value="comunicado">Comunicado</option>
      </select>
      <select name="estado">
        <option value="">Todos los estados</option>
        <option value="pendiente">Pendiente</option>
        <option value="en_tramite">En trámite</option>
        <option value="respondido">Respondido</option>
        <option value="cerrado">Cerrado</option>
      </select>
      <select name="area_id">
        <option value="">Todas las áreas</option>
        ${areas.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}</option>`).join('')}
      </select>
      <button type="submit">Filtrar</button>
    </form>
    <div class="table-scroll">
      <table class="tabla-radicados">
        <thead>
          <tr><th>Número</th><th>Tipo</th><th>Fecha</th><th>Asunto</th><th>Área actual</th><th>Estado</th></tr>
        </thead>
        <tbody id="tbody-radicados">
          <tr><td colspan="6">Cargando radicados...</td></tr>
        </tbody>
      </table>
    </div>
    <button id="btn-cargar-mas" type="button" style="display:none">Cargar más</button>
  `;

  let offset = 0;
  let filtros = {};

  async function cargar(reset) {
    if (reset) {
      offset = 0;
      document.getElementById('tbody-radicados').innerHTML = '';
    }
    try {
      const datos = await listRadicados({ ...filtros, desde: offset, hasta: offset + PAGE_SIZE - 1 });
      const tbody = document.getElementById('tbody-radicados');
      if (reset && datos.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6">No se encontraron radicados con esos filtros.</td></tr>';
      } else {
        tbody.insertAdjacentHTML('beforeend', datos.map((r) => `
          <tr>
            <td><a href="#/radicados/${r.id}">${escapeHtml(r.numero_radicado)}</a></td>
            <td>${formatTipo(r.tipo)}</td>
            <td>${formatFecha(r.fecha_radicado)}</td>
            <td>${escapeHtml(r.asunto)}</td>
            <td>${escapeHtml(r.areas?.nombre ?? '')}</td>
            <td>
              <span class="badge badge--${r.estado}">${formatEstado(r.estado)}</span>
              ${r.tipo === 'comunicado' ? `<span class="badge badge--aprobacion-${r.estado_aprobacion}">${formatEstadoAprobacion(r.estado_aprobacion)}</span>` : ''}
            </td>
          </tr>
        `).join(''));
      }
      offset += datos.length;
      document.getElementById('btn-cargar-mas').style.display = datos.length < PAGE_SIZE ? 'none' : '';
    } catch (err) {
      showToast(err.message ?? 'No se pudo cargar el listado', 'error');
    }
  }

  document.getElementById('filtros').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    filtros = {
      texto: form.texto.value.trim() || undefined,
      tipo: form.tipo.value || undefined,
      estado: form.estado.value || undefined,
      areaId: form.area_id.value || undefined,
    };
    cargar(true);
  });

  document.getElementById('btn-cargar-mas').addEventListener('click', () => cargar(false));

  cargar(true);
}
