import { signIn } from '../auth.js';
import { refreshSession } from '../session.js';
import { navigate } from '../router.js';
import { showToast } from '../utils/toast.js';
import { getAppContainer } from '../utils/dom.js';
import { rules, setupValidation, setFormError, clearFormError } from '../utils/validation.js';

export async function renderLogin() {
  getAppContainer().innerHTML = `
    <div class="auth-card">
      <div class="auth-card-icon">📬</div>
      <h1>Ingresar</h1>
      <p class="auth-card-subtitle">Radicados de entrada y salida</p>
      <form id="form-login" novalidate>
        <label>Correo<input type="email" name="email" autocomplete="username"></label>
        <label>Contraseña<input type="password" name="password" autocomplete="current-password"></label>
        <button type="submit">Ingresar</button>
      </form>
      <p>¿No tienes cuenta? <a href="#/registro">Regístrate</a></p>
    </div>
  `;

  const form = document.getElementById('form-login');
  const validateAll = setupValidation(form, {
    email: [rules.required('Ingresa tu correo'), rules.email()],
    password: [rules.required('Ingresa tu contraseña')],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(form);
    if (!validateAll()) return;

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Ingresando...';
    try {
      await signIn(form.email.value.trim(), form.password.value);
      await refreshSession();
      navigate('/');
    } catch (err) {
      setFormError(form, err.message ?? 'No se pudo iniciar sesión');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Ingresar';
    }
  });
}
