import { crearRadicado, proximoNumeroRadicado } from '../api/radicados.js';
import { subirAdjunto } from '../api/adjuntos.js';
import { listAreas } from '../api/areas.js';
import { navigate } from '../router.js';
import { showToast } from '../utils/toast.js';
import { escapeHtml } from '../utils/format.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';
import { initDropzone, dropzoneMarkup } from '../utils/dropzone.js';
import { getState } from '../state.js';

export async function renderRadicarForm({ tipo }) {
  if (tipo !== 'entrada' && tipo !== 'salida' && tipo !== 'comunicado') {
    getAppContainer().innerHTML = '<p>Tipo de radicado no válido.</p>';
    return;
  }

  const esComunicado = tipo === 'comunicado';
  const esSalida = tipo === 'salida';
  // Quién revisa el comunicado: el jefe inmediato de quien lo crea (lo fija la base al guardar; sin jefe, administración)
  const { profile } = getState();
  const revisa = profile?.jefe ? (profile.jefe.nombre_completo || 'tu jefe inmediato') : '';
  const titulo = tipo === 'entrada' ? '📥 Radicar entrada' : esSalida ? '📤 Radicar salida' : '📣 Nuevo comunicado';
  const etiquetaContacto = tipo === 'entrada' ? 'Remitente' : 'Destinatario';
  const etiquetaArea = tipo === 'entrada' ? 'Área destino' : esSalida ? 'Área que radica' : 'Área que emite el comunicado';
  const etiquetaMedio = esSalida ? 'Medio de envío' : 'Medio de recepción';
  const opcionesMedio = esSalida
    ? [
        ['fisico', 'Físico'],
        ['mensajeria', 'Mensajería'],
        ['correo_electronico', 'Correo electrónico'],
        ['entrega_personal', 'Entrega personal'],
        ['otro', 'Otro'],
      ]
    : [
        ['fisico', 'Físico'],
        ['correo_electronico', 'Correo electrónico'],
        ['otro', 'Otro'],
      ];

  const [areas, numeroPrevio] = await Promise.all([
    listAreas().catch((err) => {
      showToast(err.message ?? 'No se pudieron cargar las áreas', 'error');
      return [];
    }),
    proximoNumeroRadicado(tipo).catch(() => ''),
  ]);

  getAppContainer().innerHTML = `
    <h1>${titulo}</h1>
    <form id="form-radicar" novalidate>
      <div class="numero-radicado-preview numero-radicado-preview--${tipo}">
        <span class="numero-radicado-label">Número de radicado</span>
        <strong class="numero-radicado-valor">${escapeHtml(numeroPrevio || 'Se asigna al guardar')}</strong>
        <small>Se asigna automáticamente al guardar el radicado</small>
      </div>
      <label>Asunto<input type="text" name="asunto"></label>
      ${esComunicado ? '' : `<label>${etiquetaContacto}<input type="text" name="contacto"></label>`}
      ${esComunicado ? '' : `
      <label>${etiquetaMedio}
        <select name="medio_recepcion">
          ${opcionesMedio.map(([valor, texto]) => `<option value="${valor}">${texto}</option>`).join('')}
        </select>
      </label>`}
      <label>${etiquetaArea}
        <select name="area_id">
          <option value="">Selecciona un área</option>
          ${areas.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}</option>`).join('')}
        </select>
      </label>
      <label>Observaciones<textarea name="observaciones" rows="3"></textarea></label>
      <label>${esComunicado ? 'Borrador del comunicado (PDF o Word)' : 'Adjuntos'}</label>
      <div id="dropzone-adjuntos" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-adjuntos' })}
      </div>
      <ul id="lista-archivos-seleccionados" class="lista-archivos-seleccionados"></ul>
      ${esComunicado ? `<p class="auth-card-subtitle" style="text-align:left;margin:0;">${revisa
        ? `Lo revisa tu jefe inmediato: <strong>${escapeHtml(revisa)}</strong>. Aprueba o rechaza el borrador y monta la versión final.`
        : 'No tienes jefe inmediato asignado: lo revisa <strong>un administrador de la correspondencia</strong>.'} Nadie aprueba su propio comunicado.</p>` : ''}
      <button type="submit">${esComunicado ? 'Enviar para aprobación' : 'Radicar'}</button>
    </form>
  `;

  const form = document.getElementById('form-radicar');
  const validateAll = setupValidation(form, {
    asunto: [rules.required('Escribe el asunto del radicado'), rules.minLength(3)],
    area_id: [rules.required('Selecciona un área')],
  });

  const dropzone = initDropzone({
    zoneEl: document.getElementById('dropzone-adjuntos'),
    inputEl: document.getElementById('input-adjuntos'),
    listEl: document.getElementById('lista-archivos-seleccionados'),
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(form);
    if (!validateAll()) return;

    const archivos = dropzone.getFiles();
    if (esComunicado && archivos.length === 0) {
      setFormError(form, 'Adjunta el borrador del comunicado antes de enviarlo');
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = esComunicado ? 'Enviando...' : 'Radicando...';

    const areaId = form.area_id.value;
    const payload = {
      tipo,
      asunto: form.asunto.value.trim(),
      area_actual_id: areaId,
      area_origen_id: tipo === 'salida' ? areaId : null,
      observaciones: form.observaciones.value.trim() || null,
    };
    if (!esComunicado) {
      payload.medio_recepcion = form.medio_recepcion.value;
      if (tipo === 'entrada') payload.remitente = form.contacto.value.trim() || null;
      else payload.destinatario = form.contacto.value.trim() || null;
    }

    try {
      const radicado = await crearRadicado(payload);
      for (const file of archivos) {
        await subirAdjunto(radicado.id, file, esComunicado ? 'borrador' : null);
      }
      showToast(`Radicado ${radicado.numero_radicado} creado`, 'success');
      navigate(`/radicados/${radicado.id}`);
    } catch (err) {
      setFormError(form, err.message ?? 'No se pudo crear el radicado');
      submitBtn.disabled = false;
      submitBtn.textContent = esComunicado ? 'Enviar para aprobación' : 'Radicar';
    }
  });
}
