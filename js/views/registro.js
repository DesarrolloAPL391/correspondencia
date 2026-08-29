import { signUp } from '../auth.js';
import { refreshSession } from '../session.js';
import { getState } from '../state.js';
import { listAreas } from '../api/areas.js';
import { navigate } from '../router.js';
import { showToast } from '../utils/toast.js';
import { escapeHtml } from '../utils/format.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';

export async function renderRegistro() {
  getAppContainer().innerHTML = '<div class="auth-card"><div class="auth-card-icon">📬</div><h1>Crear cuenta</h1><p>Cargando áreas...</p></div>';

  let areas = [];
  try {
    areas = await listAreas();
  } catch (err) {
    showToast(err.message ?? 'No se pudieron cargar las áreas', 'error');
  }

  getAppContainer().innerHTML = `
    <div class="auth-card">
      <div class="auth-card-icon">📬</div>
      <h1>Crear cuenta</h1>
      <p class="auth-card-subtitle">Regístrate con tu área de trabajo</p>
      <form id="form-registro" novalidate>
        <label>Nombre completo<input type="text" name="nombre"></label>
        <label>Área
          <select name="area_id">
            <option value="">Selecciona un área</option>
            ${areas.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.nombre)}</option>`).join('')}
          </select>
        </label>
        <label>Correo<input type="email" name="email" autocomplete="username"></label>
        <label>Contraseña<input type="password" name="password" autocomplete="new-password"></label>
        <button type="submit">Crear cuenta</button>
      </form>
      <p>¿Ya tienes cuenta? <a href="#/login">Ingresa</a></p>
    </div>
  `;

  const form = document.getElementById('form-registro');
  const validateAll = setupValidation(form, {
    nombre: [rules.required('Ingresa tu nombre'), rules.minLength(2)],
    area_id: [rules.required('Selecciona tu área')],
    email: [rules.required('Ingresa tu correo'), rules.email()],
    password: [rules.required('Crea una contraseña'), rules.minLength(6)],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(form);
    if (!validateAll()) return;

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creando cuenta...';
    try {
      await signUp(form.email.value.trim(), form.password.value, form.nombre.value.trim(), form.area_id.value);
      await refreshSession();
      if (getState().session) {
        showToast('Cuenta creada correctamente', 'success');
        navigate('/');
      } else {
        showToast('Cuenta creada. Revisa tu correo para confirmarla antes de ingresar.', 'success');
        navigate('/login');
      }
    } catch (err) {
      setFormError(form, err.message ?? 'No se pudo crear la cuenta');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Crear cuenta';
    }
  });
}
