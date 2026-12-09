import { listRadicados, correoSinEnviar, nombresAreas } from '../api/radicados.js';
import { puedeRadicar, veEntradasSalidas } from '../api/perfiles.js';
import { getState } from '../state.js';
import { listAreas } from '../api/areas.js';
import { escapeHtml, formatFecha, formatEstado, formatTipo, formatEstadoAprobacion } from '../utils/format.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';

const PAGE_SIZE = 25;

// Configuración de cada sección (entrada / salida / comunicado). Sin `tipo`,
// se muestra el listado general con todos los tipos mezclados.
const SECCIONES = {
  entrada: {
    titulo: '📥 Radicados de entrada',
    crear: { href: '#/radicar/entrada', texto: '+ Radicar entrada' },
    contacto: { label: 'Remitente', campo: 'remitente' },
    placeholder: 'Buscar por asunto, remitente o número',
    vacio: 'No hay radicados de entrada con esos filtros.',
  },
  salida: {
    titulo: '📤 Radicados de salida',
    crear: { href: '#/radicar/salida', texto: '+ Radicar salida' },
    contacto: { label: 'Destinatario', campo: 'destinatario' },
    placeholder: 'Buscar por asunto, destinatario o número',
    vacio: 'No hay radicados de salida con esos filtros.',
  },
  comunicado: {
    titulo: '📣 Comunicados',
    crear: { href: '#/radicar/comunicado', texto: '+ Nuevo comunicado' },
    contacto: null,
    placeholder: 'Buscar por asunto o número',
    vacio: 'No hay comunicados con esos filtros.',
  },
};

function columnasPara(conf, areas) {
  return [
    { th: 'Número', td: (r) => `<a href="#/radicados/${r.id}">${escapeHtml(r.numero_radicado)}</a>` },
    ...(conf ? [] : [{ th: 'Tipo', td: (r) => formatTipo(r.tipo) }]),
    { th: 'Fecha', td: (r) => formatFecha(r.fecha_radicado) },
    ...(conf?.contacto
      ? [{ th: conf.contacto.label, td: (r) => escapeHtml(r[conf.contacto.campo] ?? '') }]
      : []),
    { th: 'Asunto', td: (r) => escapeHtml(r.asunto) },
    { th: 'Área actual', td: (r) => escapeHtml(r.areas?.nombre ?? '') },
    ...(conf === SECCIONES.comunicado ? [{ th: 'Áreas alcanzadas', td: (r) => escapeHtml(nombresAreas(r.areas_alcanzadas, areas) || '—') }] : []),
    {
      th: 'Estado',
      td: (r) => `
        <span class="badge badge--${r.estado}">${formatEstado(r.estado)}</span>
        ${r.tipo === 'comunicado' ? `<span class="badge badge--aprobacion-${r.estado_aprobacion}">${formatEstadoAprobacion(r.estado_aprobacion)}</span>` : ''}
        ${correoSinEnviar(r) ? '<span class="badge badge--sin-enviar" title="El correo no ha salido: ábrelo para reenviarlo">📧 Sin enviar</span>' : ''}
      `,
    },
  ];
}

export async function renderListado({ tipo } = {}) {
  const conf = SECCIONES[tipo] ?? null;
  const { profile } = getState();
  // Entradas y salidas: solo quien radica (y administración) las ve (sql/239)
  if ((tipo === 'entrada' || tipo === 'salida') && !veEntradasSalidas(profile)) {
    getAppContainer().innerHTML = `<h1>${conf.titulo}</h1>
      <p class="aviso-corr aviso-corr--alerta"><strong>📮 La correspondencia de entrada y salida la manejan solo las personas autorizadas.</strong>
      Tu cuenta no la tiene.</p><p><a href="#/">← Volver al inicio</a></p>`;
    return;
  }

  let areas = [];
  try {
    areas = await listAreas(false);
  } catch (err) {
    showToast(err.message ?? 'No se pudieron cargar las áreas', 'error');
  }
  const columnas = columnasPara(conf, areas);
  const puedeCrear = conf && (tipo === 'comunicado' || puedeRadicar(profile));

  getAppContainer().innerHTML = `
    <div class="seccion-header">
      <h1>${conf ? conf.titulo : 'Radicados'}</h1>
      ${puedeCrear ? `<a class="btn" href="${conf.crear.href}">${conf.crear.texto}</a>` : ''}
    </div>
    <form id="filtros" class="filtros">
      <input type="text" name="texto" placeholder="${conf ? conf.placeholder : 'Buscar por asunto, remitente, destinatario o número'}">
      ${conf ? '' : `
      <select name="tipo">
        <option value="">Todos los tipos</option>
        <option value="entrada">Entrada</option>
        <option value="salida">Salida</option>
        <option value="comunicado">Comunicado</option>
      </select>`}
      <select name="estado">
        <option value="">Todos los estados</option>
        <option value="pendiente">Pendiente</option>
        <option value="en_tramite">En trámite</option>
        <option value="respondido">Respondido</option>
        <option value="cerrado">Cerrado</option>
      </select>
      <select name="area_id">
        <option value="">Todas las áreas</option>
        ${areas.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}${a.activo ? '' : ' (inactiva)'}</option>`).join('')}
      </select>
      <button type="submit">Filtrar</button>
    </form>
    <div class="table-scroll">
      <table class="tabla-radicados">
        <thead>
          <tr>${columnas.map((c) => `<th>${c.th}</th>`).join('')}</tr>
        </thead>
        <tbody id="tbody-radicados">
          <tr><td colspan="${columnas.length}">Cargando radicados...</td></tr>
        </tbody>
      </table>
    </div>
    <button id="btn-cargar-mas" type="button" style="display:none">Cargar más</button>
  `;

  let offset = 0;
  let filtros = { tipo };

  async function cargar(reset) {
    if (reset) {
      offset = 0;
      document.getElementById('tbody-radicados').innerHTML = '';
    }
    try {
      const datos = await listRadicados({ ...filtros, desde: offset, hasta: offset + PAGE_SIZE - 1 });
      const tbody = document.getElementById('tbody-radicados');
      if (reset && datos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${columnas.length}">${conf ? conf.vacio : 'No se encontraron radicados con esos filtros.'}</td></tr>`;
      } else {
        tbody.insertAdjacentHTML('beforeend', datos.map((r) => `
          <tr>${columnas.map((c) => `<td>${c.td(r)}</td>`).join('')}</tr>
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
      tipo: tipo ?? (form.tipo?.value || undefined),
      estado: form.estado.value || undefined,
      areaId: form.area_id.value || undefined,
    };
    cargar(true);
  });

  document.getElementById('btn-cargar-mas').addEventListener('click', () => cargar(false));

  cargar(true);
}
