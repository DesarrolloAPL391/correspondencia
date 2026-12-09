import { listAreas, crearArea, actualizarArea, listCorreosAreas, guardarCorreosArea, sugerenciasCorreos } from '../api/areas.js';
import { listProfiles, updateProfileAdmin } from '../api/perfiles.js';
import { escapeHtml } from '../utils/format.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';
import { getState } from '../state.js';

const correoValido = (s) => /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(s) && s.length <= 254;
const leerLista = (txt) => String(txt ?? '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

export async function renderAdministracion() {
  getAppContainer().innerHTML = '<p>Cargando administración...</p>';

  let areas, perfiles, correos, sug = [];
  try {
    [areas, perfiles, correos] = await Promise.all([listAreas(false), listProfiles(), listCorreosAreas()]);
  } catch (err) {
    getAppContainer().innerHTML = '<p>No se pudo cargar la administración.</p>';
    showToast(err.message ?? 'Error al cargar administración', 'error');
    return;
  }
  // El correo del director o jefe que sugiere el Perfil (por el cargo). Si no llega, se escriben a mano.
  try { sug = await sugerenciasCorreos(); } catch { sug = []; }
  const { profile } = getState();
  const faltan = (aid) => sug.filter((s) => s.area_id === aid && s.correo && !(correos[aid] ?? []).includes(s.correo));

  const filaArea = (a) => {
    const lista = correos[a.id] ?? [];
    return `
      <li data-id="${escapeHtml(a.id)}" class="area-admin">
        <div class="area-admin-h">
          <span><strong>${escapeHtml(a.nombre)}</strong> — ${a.activo ? 'activa' : 'inactiva'}</span>
          <button type="button" class="btn-toggle-area btn--secondary">${a.activo ? 'Desactivar' : 'Activar'}</button>
        </div>
        <div class="correos-area">
          <input type="text" class="input-correos" value="${escapeHtml(lista.join(', '))}" maxlength="2600"
            placeholder="${a.activo ? 'Correos del director o jefe (separados por coma)' : ''}" aria-label="Correos del director o jefe de ${escapeHtml(a.nombre)}">
          <button type="button" class="btn-guardar-correos">Guardar</button>
        </div>
        ${faltan(a.id).map((s) => `<small class="sugerencia">Perfil: ${escapeHtml(s.cargo ?? 'sin cargo')} →
          <button type="button" class="btn-usar-correo" data-correo="${escapeHtml(s.correo)}">Usar ${escapeHtml(s.correo)}</button></small>`).join('')}
        ${!lista.length && a.activo ? '<small class="sin-correo">⚠️ Sin correo: los comunicados aprobados no le llegan.</small>' : ''}
      </li>`;
  };

  getAppContainer().innerHTML = `
    <h1>Administración</h1>

    <h2>Áreas</h2>
    <p class="auth-card-subtitle" style="text-align:left;">Un área inactiva no sale para radicar. <strong>Correos del director o jefe</strong>:
      a ellos les llega el comunicado que la Gerencia aprueba para su área (varios separados por coma). Debajo sale el que sugiere el Perfil.</p>
    <ul id="lista-areas" class="lista-areas-admin">
      ${areas.map(filaArea).join('')}
    </ul>
    <form id="form-area" novalidate>
      <input type="text" name="nombre" placeholder="Nueva área">
      <button type="submit">Agregar</button>
    </form>

    <h2>Usuarios</h2>
    <p class="auth-card-subtitle" style="text-align:left;"><strong>📮 Radica</strong>: solo esas cuentas radican y ven la correspondencia de entrada y salida.
      <strong>🖊️ Aprueba</strong>: la Gerencia, la única que aprueba o rechaza los comunicados. Los cambios se guardan al marcarlos.</p>
    <div class="table-scroll">
      <table class="tabla-usuarios">
        <thead><tr><th>Nombre</th><th>Área</th><th>Rol</th><th>📮 Radica entradas y salidas</th><th>🖊️ Aprueba comunicados</th></tr></thead>
        <tbody>
          ${perfiles.map((p) => `
            <tr data-id="${escapeHtml(p.id)}">
              <td>${escapeHtml(p.nombre_completo ?? '')}</td>
              <td>
                <select class="select-area-usuario">
                  <option value="">(sin área)</option>
                  ${areas.map((a) => `<option value="${escapeHtml(a.id)}" ${a.id === p.area_id ? 'selected' : ''}>${escapeHtml(a.nombre)}</option>`).join('')}
                </select>
              </td>
              <td>
                <select class="select-rol-usuario"${p.id === profile?.id ? ' disabled title="No puedes quitarte a ti mismo el rol de administrador"' : ''}>
                  <option value="usuario" ${p.rol === 'usuario' ? 'selected' : ''}>usuario</option>
                  <option value="admin" ${p.rol === 'admin' ? 'selected' : ''}>admin</option>
                </select>
              </td>
              <td><label class="check"><input type="checkbox" class="chk-permiso" data-campo="radica"${p.radica_correspondencia ? ' checked' : ''}> Radica</label></td>
              <td><label class="check"><input type="checkbox" class="chk-permiso" data-campo="aprueba"${p.es_aprobador_comunicados ? ' checked' : ''}> Aprueba</label></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  const formArea = document.getElementById('form-area');
  const validateArea = setupValidation(formArea, {
    nombre: [rules.required('Escribe el nombre del área'), rules.minLength(2)],
  });

  formArea.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(formArea);
    if (!validateArea()) return;

    const submitBtn = formArea.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Agregando...';
    try {
      await crearArea(formArea.nombre.value.trim());
      renderAdministracion();
    } catch (err) {
      setFormError(formArea, err.message ?? 'No se pudo crear el área');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Agregar';
    }
  });

  const listaAreas = document.getElementById('lista-areas');
  const guardar = async (li, lista) => {
    const malos = lista.filter((c) => !correoValido(c));
    if (malos.length) { showToast(`Ese correo no es válido: ${malos.join(', ')}`, 'error'); return; }
    lista = [...new Set(lista)];
    if (lista.length > 10) { showToast('Máximo 10 correos por área', 'error'); return; }
    li.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      correos[li.dataset.id] = await guardarCorreosArea(li.dataset.id, lista);
      showToast(lista.length ? `${lista.length} correo(s) guardado(s)` : 'El área queda sin correo', 'success');
      const a = areas.find((x) => x.id === li.dataset.id);
      li.outerHTML = filaArea(a);
    } catch (err) {
      showToast(err.message ?? 'No se pudieron guardar los correos', 'error');
      li.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  };
  listaAreas.addEventListener('click', async (event) => {
    const li = event.target.closest('li[data-id]');
    if (!li) return;
    if (event.target.closest('.btn-guardar-correos')) {
      await guardar(li, leerLista(li.querySelector('.input-correos').value));
    } else if (event.target.closest('.btn-usar-correo')) {
      await guardar(li, [...leerLista(li.querySelector('.input-correos').value), event.target.closest('.btn-usar-correo').dataset.correo]);
    } else if (event.target.closest('.btn-toggle-area')) {
      const area = areas.find((a) => a.id === li.dataset.id);
      try {
        await actualizarArea(area.id, { activo: !area.activo });
        renderAdministracion();
      } catch (err) {
        showToast(err.message ?? 'No se pudo actualizar el área', 'error');
      }
    }
  });
  listaAreas.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('.input-correos')) return;
    event.preventDefault();
    event.target.closest('li').querySelector('.btn-guardar-correos').click();
  });

  document.querySelectorAll('.select-area-usuario').forEach((select) => {
    select.addEventListener('change', async () => {
      const id = select.closest('tr').dataset.id;
      try {
        await updateProfileAdmin(id, { areaId: select.value || null });
        showToast('Área actualizada', 'success');
      } catch (err) {
        showToast(err.message ?? 'No se pudo actualizar el área del usuario', 'error');
      }
    });
  });

  document.querySelectorAll('.chk-permiso').forEach((chk) => {
    chk.addEventListener('change', async () => {
      const tr = chk.closest('tr');
      const p = perfiles.find((x) => x.id === tr.dataset.id);
      const radica = chk.dataset.campo === 'radica';
      const valor = chk.checked;
      if (valor && !window.confirm(radica
        ? `${p?.nombre_completo ?? 'Esta persona'} va a radicar y ver TODA la correspondencia de entrada y salida. ¿Darle el permiso?`
        : `${p?.nombre_completo ?? 'Esta persona'} va a aprobar o rechazar los comunicados y elegir a qué áreas llegan (permiso de la Gerencia). ¿Darle el permiso?`)) {
        chk.checked = !valor;
        return;
      }
      chk.disabled = true;
      try {
        await updateProfileAdmin(tr.dataset.id, radica ? { radica: valor } : { aprueba: valor });
        showToast(`${p?.nombre_completo ?? 'Usuario'}: ${valor ? 'ya' : 'ya no'} ${radica ? 'radica entradas y salidas' : 'aprueba comunicados'}`, 'success');
      } catch (err) {
        chk.checked = !valor;
        showToast(err.message ?? 'No se pudo guardar el permiso', 'error');
      } finally {
        chk.disabled = false;
      }
    });
  });

  document.querySelectorAll('.select-rol-usuario').forEach((select) => {
    select.addEventListener('change', async () => {
      const id = select.closest('tr').dataset.id;
      try {
        await updateProfileAdmin(id, { rol: select.value });
        showToast('Rol actualizado', 'success');
      } catch (err) {
        showToast(err.message ?? 'No se pudo actualizar el rol', 'error');
      }
    });
  });
}
