import { getRadicadoById, listMovimientos, reasignarRadicado, decidirComunicado } from '../api/radicados.js';
import { listAdjuntos, subirAdjunto, getSignedUrl, eliminarAdjunto } from '../api/adjuntos.js';
import { listAreas } from '../api/areas.js';
import { escapeHtml, formatFecha, formatEstado, formatTipo, formatEstadoAprobacion, formatMedio } from '../utils/format.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';
import { setFormError, clearFormError } from '../utils/validation.js';
import { initDropzone, dropzoneMarkup } from '../utils/dropzone.js';
import { fileTypeInfo } from '../utils/fileType.js';
import { getState } from '../state.js';

const CATEGORIA_LABEL = { borrador: 'Borrador', final: 'Versión final aprobada' };

// Cada tipo de radicado cuelga de su propia sección del menú y tiene sus
// propios rótulos (ej. la entrada se "recibe", la salida se "envía").
const SECCION = {
  entrada: { href: '#/entradas', texto: 'Entradas', icono: '📥', medio: 'Medio de recepción' },
  salida: { href: '#/salidas', texto: 'Salidas', icono: '📤', medio: 'Medio de envío' },
  comunicado: { href: '#/comunicados', texto: 'Comunicados', icono: '📣', medio: null },
};

const ESTADOS = ['pendiente', 'en_tramite', 'respondido', 'cerrado'];

export async function renderDetalle({ id }) {
  getAppContainer().innerHTML = '<p>Cargando radicado...</p>';

  const { profile } = getState();
  const puedeAprobar = !!profile?.es_aprobador_comunicados;

  let radicado, movimientos, adjuntos, areas;
  try {
    [radicado, movimientos, adjuntos, areas] = await Promise.all([
      getRadicadoById(id),
      listMovimientos(id),
      listAdjuntos(id),
      listAreas(),
    ]);
  } catch (err) {
    getAppContainer().innerHTML = '<p>No se pudo cargar el radicado.</p>';
    showToast(err.message ?? 'Error al cargar el radicado', 'error');
    return;
  }

  const seccion = SECCION[radicado.tipo] ?? { href: '#/radicados', texto: 'Todos', icono: '', medio: null };
  document.querySelectorAll('#nav a').forEach((link) => {
    link.classList.toggle('active', link.getAttribute('href') === seccion.href);
  });

  getAppContainer().innerHTML = `
    <p><a href="${seccion.href}">← Volver a ${seccion.texto}</a></p>
    <h1>${seccion.icono} ${escapeHtml(radicado.numero_radicado)}
      <span class="badge badge--${radicado.estado}">${formatEstado(radicado.estado)}</span>
      ${radicado.tipo === 'comunicado' ? `<span class="badge badge--aprobacion-${radicado.estado_aprobacion}">${formatEstadoAprobacion(radicado.estado_aprobacion)}</span>` : ''}
    </h1>
    <section class="detalle-grid">
      <div><strong>Tipo:</strong> ${formatTipo(radicado.tipo)}</div>
      <div><strong>Fecha:</strong> ${formatFecha(radicado.fecha_radicado)}</div>
      <div><strong>Área actual:</strong> ${escapeHtml(radicado.area_actual?.nombre ?? '')}</div>
      ${radicado.area_origen ? `<div><strong>Área que radica:</strong> ${escapeHtml(radicado.area_origen.nombre)}</div>` : ''}
      ${radicado.remitente ? `<div><strong>Remitente:</strong> ${escapeHtml(radicado.remitente)}</div>` : ''}
      ${radicado.destinatario ? `<div><strong>Destinatario:</strong> ${escapeHtml(radicado.destinatario)}</div>` : ''}
      ${seccion.medio && radicado.medio_recepcion ? `<div><strong>${seccion.medio}:</strong> ${escapeHtml(formatMedio(radicado.medio_recepcion))}</div>` : ''}
      <div><strong>Asunto:</strong> ${escapeHtml(radicado.asunto)}</div>
      ${radicado.observaciones ? `<div><strong>Observaciones:</strong> ${escapeHtml(radicado.observaciones)}</div>` : ''}
      <div><strong>Creado por:</strong> ${escapeHtml(radicado.creador?.nombre_completo ?? '')}</div>
    </section>

    <h2>Adjuntos</h2>
    <ul id="lista-adjuntos" class="lista-adjuntos">
      ${adjuntos.map((a) => {
        const { icono, etiqueta } = fileTypeInfo(a.tipo_mime, a.nombre_archivo);
        const categoria = CATEGORIA_LABEL[a.categoria];
        return `
        <li data-id="${escapeHtml(a.id)}" data-ruta="${escapeHtml(a.ruta_storage)}">
          <a href="#" class="link-adjunto">${icono} ${escapeHtml(a.nombre_archivo)} <small>(${etiqueta}${categoria ? ` · ${categoria}` : ''})</small></a>
          <button type="button" class="btn-eliminar-adjunto" title="Eliminar">✕</button>
        </li>
      `;
      }).join('') || '<li class="vacio">Sin adjuntos</li>'}
    </ul>
    <form id="form-adjunto" novalidate>
      <div id="dropzone-adjunto" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-adjunto' })}
      </div>
      <ul id="lista-archivos-seleccionados" class="lista-archivos-seleccionados"></ul>
      <button type="submit">Subir adjunto</button>
    </form>

    ${radicado.tipo === 'comunicado' && puedeAprobar ? `
    <h2>Aprobación del comunicado</h2>
    ${radicado.estado_aprobacion === 'pendiente' ? `
    <form id="form-aprobacion" novalidate>
      <label>Versión final del comunicado (PDF o Word)</label>
      <div id="dropzone-final" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-final' })}
      </div>
      <ul id="lista-archivo-final" class="lista-archivos-seleccionados"></ul>
      <label>Comentario (opcional)<textarea name="comentario" rows="2"></textarea></label>
      <div class="quick-actions">
        <button type="submit" name="decision" value="aprobado">Aprobar y montar comunicado</button>
        <button type="submit" name="decision" value="rechazado" class="btn--secondary">Rechazar</button>
      </div>
    </form>
    ` : `<p>Este comunicado ya fue marcado como <strong>${formatEstadoAprobacion(radicado.estado_aprobacion).toLowerCase()}</strong>.</p>`}
    ` : ''}

    <h2>Reasignar / cambiar estado</h2>
    <form id="form-reasignar" novalidate>
      <label>Nueva área
        <select name="area_nueva_id">
          <option value="">(sin cambio)</option>
          ${areas.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}</option>`).join('')}
        </select>
      </label>
      <label>Nuevo estado
        <select name="estado_nuevo">
          <option value="">(sin cambio)</option>
          ${ESTADOS.map((e) => `<option value="${e}">${formatEstado(e)}</option>`).join('')}
        </select>
      </label>
      <label>Comentario<textarea name="comentario" rows="2"></textarea></label>
      <button type="submit">Guardar</button>
    </form>

    <h2>Historial</h2>
    <ul class="historial">
      ${movimientos.map((m) => `
        <li>
          <strong>${formatFecha(m.created_at)}</strong> — ${escapeHtml(m.usuario?.nombre_completo ?? 'Usuario')}:
          ${m.area_anterior_id !== m.area_nueva_id
            ? `área ${escapeHtml(m.area_anterior?.nombre ?? '—')} → ${escapeHtml(m.area_nueva?.nombre ?? '—')}`
            : ''}
          ${m.estado_anterior !== m.estado_nuevo
            ? ` · estado ${formatEstado(m.estado_anterior)} → ${formatEstado(m.estado_nuevo)}`
            : ''}
          ${m.estado_aprobacion_anterior !== m.estado_aprobacion_nuevo
            ? ` · aprobación ${formatEstadoAprobacion(m.estado_aprobacion_anterior)} → ${formatEstadoAprobacion(m.estado_aprobacion_nuevo)}`
            : ''}
          ${m.comentario ? `<div class="comentario">${escapeHtml(m.comentario)}</div>` : ''}
        </li>
      `).join('') || '<li class="vacio">Sin movimientos registrados</li>'}
    </ul>
  `;

  document.querySelectorAll('.link-adjunto').forEach((link) => {
    link.addEventListener('click', async (event) => {
      event.preventDefault();
      const ruta = link.closest('li').dataset.ruta;
      try {
        const url = await getSignedUrl(ruta);
        window.open(url, '_blank', 'noopener');
      } catch (err) {
        showToast(err.message ?? 'No se pudo abrir el adjunto', 'error');
      }
    });
  });

  document.querySelectorAll('.btn-eliminar-adjunto').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      try {
        await eliminarAdjunto(li.dataset.id, li.dataset.ruta);
        li.remove();
      } catch (err) {
        showToast(err.message ?? 'No se pudo eliminar el adjunto', 'error');
      }
    });
  });

  const dropzoneAdjunto = initDropzone({
    zoneEl: document.getElementById('dropzone-adjunto'),
    inputEl: document.getElementById('input-adjunto'),
    listEl: document.getElementById('lista-archivos-seleccionados'),
  });

  document.getElementById('form-adjunto').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    clearFormError(form);
    const archivos = dropzoneAdjunto.getFiles();
    if (archivos.length === 0) {
      setFormError(form, 'Selecciona al menos un archivo primero');
      return;
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Subiendo...';
    try {
      for (const file of archivos) {
        await subirAdjunto(id, file);
      }
      showToast(archivos.length > 1 ? 'Adjuntos subidos' : 'Adjunto subido', 'success');
      renderDetalle({ id });
    } catch (err) {
      setFormError(form, err.message ?? 'No se pudo subir el adjunto');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Subir adjunto';
    }
  });

  if (radicado.tipo === 'comunicado' && puedeAprobar && radicado.estado_aprobacion === 'pendiente') {
    const dropzoneFinal = initDropzone({
      zoneEl: document.getElementById('dropzone-final'),
      inputEl: document.getElementById('input-final'),
      listEl: document.getElementById('lista-archivo-final'),
      multiple: false,
    });

    document.getElementById('form-aprobacion').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      clearFormError(form);
      const decision = event.submitter?.value === 'rechazado' ? 'rechazado' : 'aprobado';
      const archivos = dropzoneFinal.getFiles();

      if (decision === 'aprobado' && archivos.length === 0) {
        setFormError(form, 'Adjunta la versión final del comunicado para aprobarlo');
        return;
      }

      const botones = form.querySelectorAll('button[type="submit"]');
      botones.forEach((b) => { b.disabled = true; });

      try {
        for (const file of archivos) {
          await subirAdjunto(id, file, 'final');
        }
        await decidirComunicado(id, decision, form.comentario.value.trim() || undefined);
        showToast(decision === 'aprobado' ? 'Comunicado aprobado' : 'Comunicado rechazado', 'success');
        renderDetalle({ id });
      } catch (err) {
        setFormError(form, err.message ?? 'No se pudo registrar la decisión');
        botones.forEach((b) => { b.disabled = false; });
      }
    });
  }

  document.getElementById('form-reasignar').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    clearFormError(form);
    if (!form.area_nueva_id.value && !form.estado_nuevo.value) {
      setFormError(form, 'Selecciona una nueva área o un nuevo estado para guardar un cambio');
      return;
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Guardando...';
    try {
      await reasignarRadicado(id, {
        areaNuevaId: form.area_nueva_id.value || undefined,
        estadoNuevo: form.estado_nuevo.value || undefined,
        comentario: form.comentario.value.trim() || undefined,
      });
      showToast('Radicado actualizado', 'success');
      renderDetalle({ id });
    } catch (err) {
      setFormError(form, err.message ?? 'No tienes permisos para modificar este radicado');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Guardar';
    }
  });
}
