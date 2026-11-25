import { listAreas, crearArea, actualizarArea } from '../api/areas.js';
import { listProfiles, updateProfileAdmin } from '../api/perfiles.js';
import { escapeHtml } from '../utils/format.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';

export async function renderAdministracion() {
  getAppContainer().innerHTML = '<p>Cargando administración...</p>';

  let areas, perfiles;
  try {
    [areas, perfiles] = await Promise.all([listAreas(false), listProfiles()]);
  } catch (err) {
    getAppContainer().innerHTML = '<p>No se pudo cargar la administración.</p>';
    showToast(err.message ?? 'Error al cargar administración', 'error');
    return;
  }
  // Puede ser jefe: quien usa la correspondencia (tiene área o es administrador) o ya es jefe de alguien
  const candidatosJefe = perfiles.filter((c) => c.area_id || c.rol === 'admin' || perfiles.some((p) => p.jefe_id === c.id));

  getAppContainer().innerHTML = `
    <h1>Administración</h1>

    <h2>Áreas</h2>
    <ul id="lista-areas">
      ${areas.map((a) => `
        <li data-id="${escapeHtml(a.id)}">
          <span>${escapeHtml(a.nombre)} — ${a.activo ? 'activa' : 'inactiva'}</span>
          <button type="button" class="btn-toggle-area">${a.activo ? 'Desactivar' : 'Activar'}</button>
        </li>
      `).join('')}
    </ul>
    <form id="form-area" novalidate>
      <input type="text" name="nombre" placeholder="Nueva área">
      <button type="submit">Agregar</button>
    </form>

    <h2>Usuarios</h2>
    <div class="table-scroll">
      <table class="tabla-usuarios">
        <thead><tr><th>Nombre</th><th>Área</th><th>Rol</th><th title="Revisa sus comunicados; sin jefe, los revisa administración">Jefe inmediato</th></tr></thead>
        <tbody>
          ${perfiles.map((p) => `
            <tr data-id="${escapeHtml(p.id)}">
              <td>${escapeHtml(p.nombre_completo ?? '')}</td>
              <td>
                <select class="select-area-usuario">
                  ${areas.map((a) => `<option value="${escapeHtml(a.id)}" ${a.id === p.area_id ? 'selected' : ''}>${escapeHtml(a.nombre)}</option>`).join('')}
                </select>
              </td>
              <td>
                <select class="select-rol-usuario">
                  <option value="usuario" ${p.rol === 'usuario' ? 'selected' : ''}>usuario</option>
                  <option value="admin" ${p.rol === 'admin' ? 'selected' : ''}>admin</option>
                </select>
              </td>
              <td>
                <select class="select-jefe-usuario">
                  <option value="">(sin jefe: administración)</option>
                  ${candidatosJefe.filter((c) => c.id !== p.id).map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === p.jefe_id ? 'selected' : ''}>${escapeHtml(c.nombre_completo ?? '')}${c.areas?.nombre ? ` — ${escapeHtml(c.areas.nombre)}` : ''}</option>`).join('')}
                </select>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <p class="auth-card-subtitle" style="text-align:left;">Los comunicados los revisa el <strong>jefe inmediato</strong> de quien los crea (sin jefe, un administrador). En el ERP, «📬 Correspondencia → ⚙️ Áreas y usuarios» sugiere el jefe de cada uno según el cargo y el área del Perfil.</p>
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

  document.querySelectorAll('.btn-toggle-area').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const area = areas.find((a) => a.id === li.dataset.id);
      try {
        await actualizarArea(area.id, { activo: !area.activo });
        renderAdministracion();
      } catch (err) {
        showToast(err.message ?? 'No se pudo actualizar el área', 'error');
      }
    });
  });

  document.querySelectorAll('.select-area-usuario').forEach((select) => {
    select.addEventListener('change', async () => {
      const id = select.closest('tr').dataset.id;
      try {
        await updateProfileAdmin(id, { areaId: select.value });
        showToast('Área actualizada', 'success');
      } catch (err) {
        showToast(err.message ?? 'No se pudo actualizar el área del usuario', 'error');
      }
    });
  });

  document.querySelectorAll('.select-jefe-usuario').forEach((select) => {
    select.addEventListener('change', async () => {
      const id = select.closest('tr').dataset.id;
      try {
        await updateProfileAdmin(id, { jefeId: select.value || null });
        showToast(select.value ? 'Jefe inmediato actualizado' : 'Sin jefe: sus comunicados los revisa administración', 'success');
      } catch (err) {
        showToast(err.message ?? 'No se pudo actualizar el jefe inmediato', 'error');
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
