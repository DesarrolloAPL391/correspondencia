export const rules = {
  required(message = 'Este campo es obligatorio') {
    return (value) => (value.trim() !== '' ? true : message);
  },
  email(message = 'Ingresa un correo válido') {
    return (value) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? true : message);
  },
  minLength(n, message) {
    return (value) => (value.trim().length >= n ? true : message ?? `Debe tener al menos ${n} caracteres`);
  },
};

function fieldWrapper(input) {
  return input.closest('label') ?? input.parentElement;
}

export function setFieldError(input, message) {
  clearFieldError(input);
  input.classList.add('invalid');
  input.setAttribute('aria-invalid', 'true');
  const error = document.createElement('small');
  error.className = 'field-error';
  error.textContent = message;
  fieldWrapper(input).appendChild(error);
}

export function clearFieldError(input) {
  input.classList.remove('invalid');
  input.removeAttribute('aria-invalid');
  const existing = fieldWrapper(input).querySelector('.field-error');
  if (existing) existing.remove();
}

export function validateField(input, fieldRules) {
  const value = input.value ?? '';
  for (const rule of fieldRules) {
    const result = rule(value);
    if (result !== true) {
      setFieldError(input, result);
      return false;
    }
  }
  clearFieldError(input);
  return true;
}

// schema: { fieldName: [rules.required(), rules.email(), ...] }
// Devuelve una función validateAll() para llamar antes de enviar el formulario.
export function setupValidation(form, schema) {
  const entries = Object.entries(schema);

  for (const [name, fieldRules] of entries) {
    const input = form.elements[name];
    if (!input) continue;
    input.addEventListener('blur', () => validateField(input, fieldRules));
    input.addEventListener('input', () => {
      if (input.classList.contains('invalid')) validateField(input, fieldRules);
    });
  }

  return function validateAll() {
    let ok = true;
    for (const [name, fieldRules] of entries) {
      const input = form.elements[name];
      if (!input) continue;
      if (!validateField(input, fieldRules)) ok = false;
    }
    return ok;
  };
}

export function setFormError(form, message) {
  clearFormError(form);
  if (!message) return;
  const error = document.createElement('p');
  error.className = 'form-error-banner';
  error.textContent = message;
  form.prepend(error);
}

export function clearFormError(form) {
  const existing = form.querySelector('.form-error-banner');
  if (existing) existing.remove();
}
