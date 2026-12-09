import {
  getRadicadoById, listMovimientos, reasignarRadicado, decidirComunicado, reenviarComunicado, puedeDecidirComunicado,
  confirmarEnvio, enviarComunicado, correoSinEnviar, nombresAreas,
} from '../api/radicados.js';
import { listAdjuntos, subirAdjunto, getSignedUrl, eliminarAdjunto, enlacesFirmados, ENLACE_DIAS } from '../api/adjuntos.js';
import { listAreas, cuantosCorreosPorArea } from '../api/areas.js';
import { esAdmin, puedeRadicar, apruebaComunicados } from '../api/perfiles.js';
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

  let radicado, movimientos, adjuntos, areas;
  try {
    [radicado, movimientos, adjuntos, areas] = await Promise.all([
      getRadicadoById(id),
      listMovimientos(id),
      listAdjuntos(id),
      listAreas(false),
    ]);
  } catch (err) {
    getAppContainer().innerHTML = '<p>No se pudo cargar el radicado.</p>';
    showToast(err.message ?? 'Error al cargar el radicado', 'error');
    return;
  }
  const activas = areas.filter((a) => a.activo);

  // sql/239: los comunicados solo los aprueba la Gerencia; entradas y salidas las manejan quienes radican
  const esComunicado = radicado.tipo === 'comunicado';
  const puedeAprobar = puedeDecidirComunicado(radicado, profile) && radicado.estado_aprobacion === 'pendiente';
  const esMio = radicado.creado_por === profile?.id;
  const puedeReenviar = esComunicado && radicado.estado_aprobacion === 'rechazado' && (esMio || esAdmin(profile));
  const puede = esAdmin(profile) || (!esComunicado && puedeRadicar(profile))
    || (esComunicado && (radicado.area_actual_id === profile?.area_id || esMio || apruebaComunicados(profile)));
  const puedeConfirmar = !esComunicado && radicado.remitente_correo && (puedeRadicar(profile) || esAdmin(profile));
  const puedeEnviarAreas = esComunicado && radicado.estado_aprobacion === 'aprobado' && radicado.areas_alcanzadas?.length
    && (apruebaComunicados(profile) || esAdmin(profile));
  // De una entrada o salida, el único archivo no se borra: sin archivo no hay radicado
  const borrable = puede && (esComunicado || adjuntos.length > 1);

  // Cuántos correos tiene cada área: para que la Gerencia sepa a quién le llega
  let nCorreos = null;
  if (puedeAprobar) {
    try { nCorreos = await cuantosCorreosPorArea(); } catch { nCorreos = null; }
  }
  const nTxt = (aid) => (!nCorreos ? '' : nCorreos[aid] ? ` <small class="n-correos">✉️ ${nCorreos[aid]}</small>` : ' <small class="sin-correo">sin correo</small>');

  const seccion = SECCION[radicado.tipo] ?? { href: '#/radicados', texto: 'Todos', icono: '', medio: null };
  document.querySelectorAll('#nav a').forEach((link) => {
    link.classList.toggle('active', link.getAttribute('href') === seccion.href);
  });

  const conCorreo = (nombre, correo) => `${escapeHtml(nombre ?? '—')}${correo ? ` <small>&lt;${escapeHtml(correo)}&gt;</small>` : ''}`;
  const estadoCorreo = radicado.correo_enviado_at ? `✅ Enviado el ${formatFecha(radicado.correo_enviado_at)}`
    : correoSinEnviar(radicado) ? '⚠️ <strong>No ha salido</strong>: reenvíalo abajo' : '';
  const marcadas = new Set(radicado.areas_alcanzadas ?? []);

  getAppContainer().innerHTML = `
    <p><a href="${seccion.href}">← Volver a ${seccion.texto}</a></p>
    <h1>${seccion.icono} ${escapeHtml(radicado.numero_radicado)}
      <span class="badge badge--${radicado.estado}">${formatEstado(radicado.estado)}</span>
      ${esComunicado ? `<span class="badge badge--aprobacion-${radicado.estado_aprobacion}">${formatEstadoAprobacion(radicado.estado_aprobacion)}</span>` : ''}
      ${correoSinEnviar(radicado) ? '<span class="badge badge--sin-enviar">📧 Sin enviar</span>' : ''}
    </h1>
    <section class="detalle-grid">
      <div><strong>Tipo:</strong> ${formatTipo(radicado.tipo)}</div>
      <div><strong>Fecha:</strong> ${formatFecha(radicado.fecha_radicado)}</div>
      <div><strong>Área actual:</strong> ${escapeHtml(radicado.area_actual?.nombre ?? '')}</div>
      ${radicado.area_origen ? `<div><strong>Área que envía:</strong> ${escapeHtml(radicado.area_origen.nombre)}</div>` : ''}
      ${radicado.remitente || radicado.remitente_correo ? `<div><strong>Remitente:</strong> ${conCorreo(radicado.remitente, radicado.remitente_correo)}</div>` : ''}
      ${radicado.destinatario || radicado.destinatario_correo ? `<div><strong>Destinatario:</strong> ${conCorreo(radicado.destinatario, radicado.destinatario_correo)}</div>` : ''}
      ${seccion.medio && radicado.medio_recepcion ? `<div><strong>${seccion.medio}:</strong> ${escapeHtml(formatMedio(radicado.medio_recepcion))}</div>` : ''}
      <div><strong>Asunto:</strong> ${escapeHtml(radicado.asunto)}</div>
      ${radicado.observaciones ? `<div><strong>Observaciones:</strong> ${escapeHtml(radicado.observaciones)}</div>` : ''}
      <div><strong>Creado por:</strong> ${escapeHtml(radicado.creador?.nombre_completo ?? '')}</div>
      ${esComunicado ? '<div><strong>Lo aprueba:</strong> La Gerencia</div>' : ''}
      ${esComunicado ? `<div><strong>Áreas alcanzadas:</strong> ${escapeHtml(nombresAreas(radicado.areas_alcanzadas, areas) || 'Sin marcar: las elige la Gerencia al aprobar')}</div>` : ''}
      ${estadoCorreo ? `<div><strong>${esComunicado ? 'Envío a las áreas' : 'Confirmación por correo'}:</strong> ${estadoCorreo}</div>` : ''}
    </section>

    ${puedeConfirmar ? `
    <h2>📧 Confirmación por correo</h2>
    <div class="aviso-corr" id="caja-confirmacion">
      Va a <strong>${escapeHtml(radicado.remitente_correo)}</strong> con copia a <strong>${escapeHtml(radicado.destinatario_correo ?? '—')}</strong>:
      «el correo y su archivo adjunto fueron enviados», con el enlace a ${adjuntos.length === 1 ? 'el archivo' : `los ${adjuntos.length} archivos`}
      (sirve ${ENLACE_DIAS} días). ${radicado.correo_enviado_at ? `Último envío: ${formatFecha(radicado.correo_enviado_at)}.` : '<strong>Todavía no ha salido.</strong>'}
      <div class="quick-actions"><button type="button" id="btn-confirmacion"${radicado.correo_enviado_at ? ' class="btn--secondary"' : ''}>📧 ${radicado.correo_enviado_at ? 'Reenviar' : 'Enviar'} la confirmación</button></div>
    </div>` : ''}

    ${esComunicado ? '<h2>🖊️ Aprobación de la Gerencia</h2>' : ''}
    ${puedeReenviar ? `
    <form id="form-reenviar" novalidate>
      <p>La Gerencia lo rechazó (el motivo está en el historial). Sube el borrador corregido y reenvíalo: conserva el mismo número.</p>
      <label>Borrador corregido (opcional)</label>
      <div id="dropzone-reenviar" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-reenviar', hint: 'PDF o Word' })}
      </div>
      <ul id="lista-archivo-reenviar" class="lista-archivos-seleccionados"></ul>
      <label>Comentario (opcional)<textarea name="comentario" rows="2"></textarea></label>
      <button type="submit">↩️ Reenviar a la Gerencia</button>
    </form>
    ` : ''}
    ${esComunicado && !puedeReenviar && radicado.estado_aprobacion === 'pendiente' && !puedeAprobar ? `
    <p>${esMio ? 'Está esperando la aprobación de la Gerencia.' : 'Está pendiente: lo aprueba la Gerencia.'}</p>
    ` : ''}
    ${esComunicado && radicado.estado_aprobacion === 'aprobado' ? `
    <p>La Gerencia lo aprobó.${radicado.correo_enviado_at ? ` Se envió a las áreas alcanzadas el ${formatFecha(radicado.correo_enviado_at)}.`
      : radicado.areas_alcanzadas?.length ? ' <strong>No ha salido a las áreas</strong> (mira el historial: puede faltar el correo del jefe de alguna área).' : ''}</p>
    ${puedeEnviarAreas ? `<div class="quick-actions"><button type="button" id="btn-enviar-areas"${radicado.correo_enviado_at ? ' class="btn--secondary"' : ''}>📧 ${radicado.correo_enviado_at ? 'Reenviar' : 'Enviar'} a las áreas</button></div>` : ''}
    ` : ''}
    ${esComunicado && !puedeReenviar && radicado.estado_aprobacion === 'rechazado' ? `
    <p>Este comunicado ya quedó: <strong>rechazado</strong>.</p>
    ` : ''}
    ${puedeAprobar ? `
    <p>Te toca decidir. Confirma o cambia las áreas alcanzadas: al aprobarlo, el comunicado sale al correo de sus directores o jefes.</p>
    <form id="form-aprobacion" novalidate>
      <fieldset class="areas-alcanzadas" id="areas-aprobacion">
        <legend>Áreas alcanzadas * <small>(a qué áreas aplica: una, varias o todas)</small></legend>
        <label class="check check--todas"><input type="checkbox" data-todas> <strong>Todas las áreas</strong></label>
        <div class="check-grid">
          ${activas.map((a) => `<label class="check"><input type="checkbox" value="${escapeHtml(a.id)}"${marcadas.has(a.id) ? ' checked' : ''}> ${escapeHtml(a.nombre)}${nTxt(a.id)}</label>`).join('')}
        </div>
      </fieldset>
      <label>Versión final del comunicado (PDF o Word) — para aprobarlo</label>
      <div id="dropzone-final" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-final', hint: 'PDF o Word' })}
      </div>
      <ul id="lista-archivo-final" class="lista-archivos-seleccionados"></ul>
      <label>Comentario (opcional)<textarea name="comentario" rows="2"></textarea></label>
      <div class="quick-actions">
        <button type="submit" name="decision" value="aprobado">Aprobar y enviar a las áreas</button>
        <button type="submit" name="decision" value="rechazado" class="btn--secondary">Rechazar</button>
      </div>
    </form>
    ` : ''}

    <h2>Adjuntos</h2>
    <ul id="lista-adjuntos" class="lista-adjuntos">
      ${adjuntos.map((a) => {
        const { icono, etiqueta } = fileTypeInfo(a.tipo_mime, a.nombre_archivo);
        const categoria = CATEGORIA_LABEL[a.categoria];
        return `
        <li data-id="${escapeHtml(a.id)}" data-ruta="${escapeHtml(a.ruta_storage)}">
          <a href="#" class="link-adjunto">${icono} ${escapeHtml(a.nombre_archivo)} <small>(${etiqueta}${categoria ? ` · ${categoria}` : ''})</small></a>
          ${borrable ? '<button type="button" class="btn-eliminar-adjunto" title="Eliminar">✕</button>' : ''}
        </li>
      `;
      }).join('') || '<li class="vacio">Sin adjuntos</li>'}
    </ul>
    ${puede ? `
    <form id="form-adjunto" novalidate>
      <div id="dropzone-adjunto" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-adjunto' })}
      </div>
      <ul id="lista-archivos-seleccionados" class="lista-archivos-seleccionados"></ul>
      <button type="submit">Subir adjunto</button>
    </form>

    <h2>Reasignar / cambiar estado</h2>
    <form id="form-reasignar" novalidate>
      <label>Nueva área
        <select name="area_nueva_id">
          <option value="">(sin cambio)</option>
          ${activas.filter((a) => a.id !== radicado.area_actual_id).map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}</option>`).join('')}
        </select>
      </label>
      <label>Nuevo estado
        <select name="estado_nuevo">
          <option value="">(sin cambio)</option>
          ${ESTADOS.filter((e) => e !== radicado.estado).map((e) => `<option value="${e}">${formatEstado(e)}</option>`).join('')}
        </select>
      </label>
      <label>Comentario<textarea name="comentario" rows="2"></textarea></label>
      <button type="submit">Guardar</button>
    </form>` : ''}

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

  // Enlaces de los archivos para un correo
  const enlacesDe = (lista) => enlacesFirmados(lista.map((a) => ({ ruta: a.ruta_storage, nombre: a.nombre_archivo })));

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
      if (!window.confirm('¿Eliminar este adjunto? No se puede deshacer.')) return;
      btn.disabled = true;
      try {
        await eliminarAdjunto(li.dataset.id, li.dataset.ruta);
        showToast('Adjunto eliminado', 'success');
        renderDetalle({ id });
      } catch (err) {
        showToast(err.message ?? 'No se pudo eliminar el adjunto', 'error');
        btn.disabled = false;
      }
    });
  });

  document.getElementById('btn-confirmacion')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    if (!adjuntos.length) { showToast('El radicado no tiene archivo adjunto', 'error'); return; }
    if (!window.confirm(`Se envía a ${radicado.remitente_correo} con copia a ${radicado.destinatario_correo}, con enlaces nuevos a los archivos. ¿Enviar?`)) return;
    btn.disabled = true;
    try {
      const res = await confirmarEnvio(id, await enlacesDe(adjuntos));
      showToast(res?.enviado ? 'Confirmación enviada' : 'El servicio de correo no respondió: inténtalo de nuevo', res?.enviado ? 'success' : 'error');
      renderDetalle({ id });
    } catch (err) {
      showToast(`No se pudo enviar: ${err.message ?? err}`, 'error');
      btn.disabled = false;
    }
  });

  document.getElementById('btn-enviar-areas')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    if (!window.confirm(`Se envía a los directores o jefes de: ${nombresAreas(radicado.areas_alcanzadas, areas)}, con el enlace a la versión final. ¿Enviar?`)) return;
    btn.disabled = true;
    try {
      const finales = adjuntos.filter((a) => a.categoria === 'final');
      const res = await enviarComunicado(id, await enlacesDe(finales.length ? finales : adjuntos));
      showToast(res?.enviado ? `Enviado a ${res.correos} correo(s)${res.sin_correo ? `. Sin correo: ${res.sin_correo}` : ''}`
        : `No salió: ${res?.sin_correo ? 'ninguna área tiene correo registrado' : 'el servicio de correo no respondió'}`, res?.enviado ? 'success' : 'error');
      renderDetalle({ id });
    } catch (err) {
      showToast(`No se pudo enviar: ${err.message ?? err}`, 'error');
      btn.disabled = false;
    }
  });

  if (puede) {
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

  if (puedeAprobar) {
    const dropzoneFinal = initDropzone({
      zoneEl: document.getElementById('dropzone-final'),
      inputEl: document.getElementById('input-final'),
      listEl: document.getElementById('lista-archivo-final'),
      multiple: false,
    });
    const alc = document.getElementById('areas-aprobacion');
    const todas = alc.querySelector('[data-todas]');
    const cajas = () => [...alc.querySelectorAll('.check-grid input')];
    todas.checked = cajas().length > 0 && cajas().every((x) => x.checked);
    todas.addEventListener('change', () => cajas().forEach((x) => { x.checked = todas.checked; }));
    alc.querySelector('.check-grid').addEventListener('change', () => { todas.checked = cajas().every((x) => x.checked); });
    alc.addEventListener('change', () => { alc.classList.remove('invalida'); alc.querySelector('.field-error')?.remove(); });

    document.getElementById('form-aprobacion').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      clearFormError(form);
      const decision = event.submitter?.value === 'rechazado' ? 'rechazado' : 'aprobado';
      const archivos = dropzoneFinal.getFiles();
      const sel = cajas().filter((x) => x.checked).map((x) => x.value);

      if (decision === 'aprobado' && !sel.length) {
        alc.classList.add('invalida');
        alc.querySelector('.field-error')?.remove();
        alc.insertAdjacentHTML('beforeend', '<small class="field-error">Marca al menos un área alcanzada (o «Todas las áreas»)</small>');
        return;
      }
      if (decision === 'aprobado' && archivos.length === 0) {
        setFormError(form, 'Adjunta la versión final del comunicado para aprobarlo');
        return;
      }
      const sinCorreo = nCorreos ? activas.filter((a) => sel.includes(a.id) && !nCorreos[a.id]).map((a) => a.nombre) : [];
      const pregunta = decision === 'aprobado'
        ? `Se sube la versión final, queda aprobado y se envía a los directores o jefes de: ${nombresAreas(sel, areas)}.`
          + (sinCorreo.length ? ` Ojo: ${sinCorreo.join(', ')} no tiene(n) correo registrado y no le(s) llega.` : '') + ' ¿Aprobar?'
        : 'El comunicado queda rechazado y vuelve a quien lo creó. ¿Rechazar?';
      if (!window.confirm(pregunta)) return;

      const botones = form.querySelectorAll('button[type="submit"]');
      botones.forEach((b) => { b.disabled = true; });

      try {
        // Rechazar no sube nada como «versión final»
        let enlaces = null;
        if (decision === 'aprobado') {
          const subidos = [];
          for (const file of archivos) {
            const adj = await subirAdjunto(id, file, 'final');
            subidos.push({ ruta: adj.ruta_storage, nombre: adj.nombre_archivo });
          }
          enlaces = await enlacesFirmados(subidos);
        }
        const res = await decidirComunicado(id, decision, form.comentario.value.trim() || undefined,
          decision === 'aprobado' ? { areas: sel, enlaces } : {});
        showToast(decision === 'rechazado' ? 'Comunicado rechazado'
          : res?.correo_enviado_at ? 'Comunicado aprobado y enviado a las áreas' : 'Comunicado aprobado, pero no salió a las áreas: mira el historial',
          decision === 'aprobado' && !res?.correo_enviado_at ? 'error' : 'success');
        renderDetalle({ id });
      } catch (err) {
        setFormError(form, err.message ?? 'No se pudo registrar la decisión');
        botones.forEach((b) => { b.disabled = false; });
      }
    });
  }

  if (puedeReenviar) {
    const dropzoneReenviar = initDropzone({
      zoneEl: document.getElementById('dropzone-reenviar'),
      inputEl: document.getElementById('input-reenviar'),
      listEl: document.getElementById('lista-archivo-reenviar'),
      multiple: false,
    });

    document.getElementById('form-reenviar').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      clearFormError(form);
      const boton = form.querySelector('button[type="submit"]');
      boton.disabled = true;
      try {
        for (const file of dropzoneReenviar.getFiles()) {
          await subirAdjunto(id, file, 'borrador');
        }
        await reenviarComunicado(id, form.comentario.value.trim() || undefined);
        showToast('Comunicado reenviado a la Gerencia', 'success');
        renderDetalle({ id });
      } catch (err) {
        setFormError(form, err.message ?? 'No se pudo reenviar el comunicado');
        boton.disabled = false;
      }
    });
  }
}
