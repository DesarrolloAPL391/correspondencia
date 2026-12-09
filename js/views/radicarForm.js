import { crearRadicado, proximoNumeroRadicado, radicarConArchivo, nombresAreas } from '../api/radicados.js';
import { subirAdjunto, subirArchivo, enlacesFirmados, borrarArchivos, nuevoId, ENLACE_DIAS } from '../api/adjuntos.js';
import { listAreas } from '../api/areas.js';
import { puedeRadicar } from '../api/perfiles.js';
import { navigate } from '../router.js';
import { showToast } from '../utils/toast.js';
import { escapeHtml } from '../utils/format.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';
import { initDropzone, dropzoneMarkup } from '../utils/dropzone.js';
import { getState } from '../state.js';

// Mismo patrón que la base (_corr_correo_ok)
const correoValido = (s) => /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(s) && s.length <= 254;

export async function renderRadicarForm({ tipo }) {
  if (tipo !== 'entrada' && tipo !== 'salida' && tipo !== 'comunicado') {
    getAppContainer().innerHTML = '<p>Tipo de radicado no válido.</p>';
    return;
  }

  const esComunicado = tipo === 'comunicado';
  const esSalida = tipo === 'salida';
  const { profile } = getState();
  const titulo = tipo === 'entrada' ? '📥 Radicar entrada' : esSalida ? '📤 Radicar salida' : '📣 Nuevo comunicado';

  // Entradas y salidas: solo las cuentas autorizadas (sql/239). La base tampoco deja.
  if (!esComunicado && !puedeRadicar(profile)) {
    getAppContainer().innerHTML = `
      <h1>${titulo}</h1>
      <p class="aviso-corr aviso-corr--alerta"><strong>📮 Solo las personas autorizadas radican entradas y salidas.</strong>
      Por ahora la correspondencia de entrada y salida la radican las cuentas que administración marcó. La tuya no lo tiene.</p>
      <p><a href="#/">← Volver al inicio</a></p>`;
    return;
  }

  const etiquetaArea = tipo === 'entrada' ? 'Área destino' : esSalida ? 'Área que envía' : 'Área que emite el comunicado';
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
  const textoBoton = esComunicado ? 'Enviar a la Gerencia' : 'Radicar y enviar';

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
      <p class="aviso-corr">${esComunicado
        ? '🖊️ Lo aprueba <strong>la Gerencia</strong>. Al aprobarlo, se envía al correo de los directores o jefes de las <strong>áreas alcanzadas</strong>.'
        : `📧 Al radicar se envía un correo de <strong>confirmación al remitente, con copia al destinatario</strong>: «el correo y su
          archivo adjunto fueron enviados», con el enlace al archivo (sirve ${ENLACE_DIAS} días). No requiere aprobación.
          <strong>Sin archivo adjunto no se puede guardar.</strong>`}</p>
      <label>Asunto *<input type="text" name="asunto" maxlength="500"></label>
      ${esComunicado ? '' : `
      <div class="form-2col">
        <label>Remitente (quién envía) *<input type="text" name="remitente" maxlength="300"></label>
        <label>Correo del remitente *<input type="email" name="remitente_correo" maxlength="254" inputmode="email" autocomplete="off"></label>
        <label>Destinatario (a quién va) *<input type="text" name="destinatario" maxlength="300"></label>
        <label>Correo del destinatario *<input type="email" name="destinatario_correo" maxlength="254" inputmode="email" autocomplete="off"></label>
      </div>
      <label>${etiquetaMedio}
        <select name="medio_recepcion">
          ${opcionesMedio.map(([valor, texto]) => `<option value="${valor}">${texto}</option>`).join('')}
        </select>
      </label>`}
      <label>${etiquetaArea} *
        <select name="area_id">
          <option value="">Selecciona un área</option>
          ${areas.map((a) => `<option value="${escapeHtml(a.id)}"${a.id === profile?.area_id ? ' selected' : ''}>${escapeHtml(a.nombre)}</option>`).join('')}
        </select>
      </label>
      ${esComunicado ? `
      <fieldset class="areas-alcanzadas" id="areas-alcanzadas">
        <legend>Áreas alcanzadas * <small>(a qué áreas aplica: una, varias o todas)</small></legend>
        <label class="check check--todas"><input type="checkbox" data-todas> <strong>Todas las áreas</strong></label>
        <div class="check-grid">
          ${areas.map((a) => `<label class="check"><input type="checkbox" value="${escapeHtml(a.id)}"> ${escapeHtml(a.nombre)}</label>`).join('')}
        </div>
      </fieldset>` : ''}
      <label>Observaciones<textarea name="observaciones" rows="3" maxlength="2000"></textarea></label>
      <label>${esComunicado ? 'Borrador del comunicado (PDF o Word) *' : 'Archivo adjunto * (el documento que se radica)'}</label>
      <div id="dropzone-adjuntos" class="dropzone">
        ${dropzoneMarkup({ inputId: 'input-adjuntos', hint: esComunicado ? 'PDF o Word' : 'PDF, Word o imágenes' })}
      </div>
      <ul id="lista-archivos-seleccionados" class="lista-archivos-seleccionados"></ul>
      <button type="submit">${textoBoton}</button>
    </form>
  `;

  const form = document.getElementById('form-radicar');
  const correo = (msgVacio) => (v) => (!v.trim() ? msgVacio : correoValido(v.trim()) ? true : 'Ese correo no es válido');
  const validateAll = setupValidation(form, {
    asunto: [rules.required('Escribe el asunto del radicado'), rules.minLength(3)],
    area_id: [rules.required('Selecciona un área')],
    ...(esComunicado ? {} : {
      remitente: [rules.required('Escribe quién envía'), rules.minLength(2)],
      remitente_correo: [correo('Escribe el correo del remitente: a él le llega la confirmación')],
      destinatario: [rules.required('Escribe a quién va'), rules.minLength(2)],
      destinatario_correo: [correo('Escribe el correo del destinatario: le llega la copia')],
    }),
  });

  const zona = document.getElementById('dropzone-adjuntos');
  const dropzone = initDropzone({
    zoneEl: zona,
    inputEl: document.getElementById('input-adjuntos'),
    listEl: document.getElementById('lista-archivos-seleccionados'),
    onChange: (files) => {
      if (!files.length || !zona.classList.contains('dropzone--invalida')) return;
      zona.classList.remove('dropzone--invalida');
      clearFormError(form);
    },
  });

  // Áreas alcanzadas: «Todas» marca o desmarca todas; si se marcan todas a mano, queda marcada
  const alc = document.getElementById('areas-alcanzadas');
  const cajas = () => (alc ? [...alc.querySelectorAll('.check-grid input')] : []);
  const marcadas = () => cajas().filter((x) => x.checked).map((x) => x.value);
  if (alc) {
    const todas = alc.querySelector('[data-todas]');
    todas.addEventListener('change', () => cajas().forEach((x) => { x.checked = todas.checked; }));
    alc.querySelector('.check-grid').addEventListener('change', () => { todas.checked = cajas().every((x) => x.checked); });
    alc.addEventListener('change', () => { alc.classList.remove('invalida'); alc.querySelector('.field-error')?.remove(); });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(form);
    let ok = validateAll();
    if (alc && !marcadas().length) {
      alc.classList.add('invalida');
      alc.querySelector('.field-error')?.remove();
      alc.insertAdjacentHTML('beforeend', '<small class="field-error">Marca al menos un área alcanzada (o «Todas las áreas»)</small>');
      ok = false;
    }
    const archivos = dropzone.getFiles();
    if (archivos.length === 0) {
      zona.classList.add('dropzone--invalida');
      setFormError(form, esComunicado ? 'Adjunta el borrador del comunicado antes de enviarlo' : 'Adjunta el archivo: sin archivo adjunto no se puede guardar');
      ok = false;
    }
    if (!ok) {
      form.querySelector('.invalid, .invalida input, .dropzone--invalida')?.focus?.();
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    const areaId = form.area_id.value;
    const asunto = form.asunto.value.trim();
    const observaciones = form.observaciones.value.trim() || null;

    if (esComunicado) {
      submitBtn.textContent = 'Enviando...';
      let radicado;
      try {
        radicado = await crearRadicado({ tipo, asunto, area_actual_id: areaId, areas_alcanzadas: marcadas(), observaciones });
      } catch (err) {
        setFormError(form, err.message ?? 'No se pudo crear el comunicado');
        submitBtn.disabled = false;
        submitBtn.textContent = textoBoton;
        return;
      }
      // El comunicado YA existe: si un archivo falla, se sigue a él (volver a enviar el formulario crearía otro)
      const fallas = [];
      for (const file of archivos) {
        try { await subirAdjunto(radicado.id, file, 'borrador'); } catch { fallas.push(file.name); }
      }
      showToast(fallas.length ? `Comunicado ${radicado.numero_radicado} creado, pero no se subió: ${fallas.join(', ')}. Súbelo desde ahí.`
        : `Comunicado ${radicado.numero_radicado} enviado a la Gerencia (áreas: ${nombresAreas(radicado.areas_alcanzadas, areas)})`, fallas.length ? 'error' : 'success');
      navigate(`/radicados/${radicado.id}`);
      return;
    }

    // Entrada o salida: primero los archivos (a la carpeta del radicado nuevo) y sus enlaces; luego el radicado con todo,
    // en una sola operación de la base. Si algo falla no queda radicado ni número gastado, y se borra lo subido.
    const id = nuevoId();
    const subidos = [];
    submitBtn.textContent = 'Subiendo archivos...';
    try {
      for (const file of archivos) {
        subidos.push({ ruta: await subirArchivo(id, file), nombre: file.name, mime: file.type || null, tamano: file.size });
      }
      submitBtn.textContent = 'Radicando y enviando...';
      const enlaces = await enlacesFirmados(subidos);
      const res = await radicarConArchivo(id, tipo, {
        asunto,
        remitente: form.remitente.value.trim(),
        remitente_correo: form.remitente_correo.value.trim(),
        destinatario: form.destinatario.value.trim(),
        destinatario_correo: form.destinatario_correo.value.trim(),
        medio: form.medio_recepcion.value,
        area_id: areaId,
        observaciones,
      }, subidos.map((s, i) => ({ ...s, url: enlaces[i].url })));
      showToast(res.enviado
        ? `Radicado ${res.numero_radicado}: confirmación enviada a ${res.para} con copia a ${res.cc}`
        : `Radicado ${res.numero_radicado}, pero la confirmación no salió: reenvíala desde el radicado`, res.enviado ? 'success' : 'error');
      navigate(`/radicados/${id}`);
    } catch (err) {
      await borrarArchivos(subidos.map((s) => s.ruta));
      setFormError(form, `No se pudo radicar: ${err.message ?? 'la base no respondió'}`);
      submitBtn.disabled = false;
      submitBtn.textContent = textoBoton;
    }
  });
}
