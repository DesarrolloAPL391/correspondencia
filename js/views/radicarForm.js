import { crearRadicado } from '../api/radicados.js';
import { subirAdjunto } from '../api/adjuntos.js';
import { listAreas } from '../api/areas.js';
import { navigate } from '../router.js';
import { showToast } from '../utils/toast.js';
import { escapeHtml } from '../utils/format.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';
import { initDropzone, dropzoneMarkup } from '../utils/dropzone.js';

export async function renderRadicarForm({ tipo }) {
  if (tipo !== 'entrada' && tipo !== 'salida') {
    getAppContainer().innerHTML = '<p>Tipo de radicado no válido.</p>';
    return;
  }

  const titulo = tipo === 'entrada' ? 'Radicar entrada' : 'Radicar salida';
  const etiquetaContacto = tipo === 'entrada' ? 'Remitente' : 'Destinatario';
  const etiquetaArea = tipo === 'entrada' ? 'Área destino' : 'Área que radica';

  let areas = [];
  try {
    areas = await listAreas();
  } catch (err) {
    showToast(err.message ?? 'No se pudieron cargar las áreas', 'error');
  }

  getAppContainer().innerHTML = `
    <h1>${titulo}</h1>
    <form id="form-radicar" novalidate>
      <label>Asunto<input type="text" name="asunto"></label>
      <label>${etiquetaContacto}<input type="text" name="contacto"></label>
      <label>Medio de recepción
        <select name="medio_recepcion">
          <option value="fisico">Físico</option>
          <option value="correo_electronico">Correo electrónico</option>
          <option value="otro">Otro</option>
        </select>
      </label>
      <label>${etiquetaArea}
        <select name="area_id">
          <option value="">Selecciona un área</option>
          ${areas.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}</option>`).join('')}
        </select>
      </label>
      <label>Observaciones<textarea name="observaciones" rows="3"></textarea></label>
      <label>Adjuntos</label>
      <div id="dropzone-adjuntos" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-adjuntos' })}
      </div>
      <ul id="lista-archivos-seleccionados" class="lista-archivos-seleccionados"></ul>
      <button type="submit">Radicar</button>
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

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Radicando...';

    const areaId = form.area_id.value;
    const payload = {
      tipo,
      asunto: form.asunto.value.trim(),
      medio_recepcion: form.medio_recepcion.value,
      area_actual_id: areaId,
      area_origen_id: tipo === 'salida' ? areaId : null,
      observaciones: form.observaciones.value.trim() || null,
    };
    if (tipo === 'entrada') payload.remitente = form.contacto.value.trim() || null;
    else payload.destinatario = form.contacto.value.trim() || null;

    try {
      const radicado = await crearRadicado(payload);
      for (const file of dropzone.getFiles()) {
        await subirAdjunto(radicado.id, file);
      }
      showToast(`Radicado ${radicado.numero_radicado} creado`, 'success');
      navigate(`/radicados/${radicado.id}`);
    } catch (err) {
      setFormError(form, err.message ?? 'No se pudo crear el radicado');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Radicar';
    }
  });
}
