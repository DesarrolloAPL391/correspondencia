import { fileTypeInfo } from './fileType.js';
import { escapeHtml } from './format.js';

// Marcado interno estándar de una zona de arrastre: ícono + texto en dos
// niveles, para que quede claro que se puede soltar el archivo ahí mismo.
export function dropzoneMarkup({ inputId, hint = 'PDF, Word o imágenes' }) {
  return `
    <input type="file" id="${inputId}" multiple hidden>
    <div class="dropzone-icon">⬆</div>
    <p class="dropzone-title">Arrastra tus archivos aquí</p>
    <p class="dropzone-hint">o <span class="dropzone-link">haz clic para explorar</span> · ${escapeHtml(hint)}</p>
  `;
}

// Convierte una zona (zoneEl) + un <input type="file"> oculto (inputEl) en un
// dropzone: se puede arrastrar y soltar archivos, o hacer clic para elegirlos
// del explorador. Mantiene su propia lista de archivos seleccionados (con
// ícono según el tipo) y avisa cada cambio vía onChange.
export function initDropzone({ zoneEl, inputEl, listEl, multiple = true, onChange }) {
  let files = [];

  function render() {
    if (!listEl) return;
    listEl.innerHTML = files.map((file, index) => {
      const { icono, etiqueta } = fileTypeInfo(file.type, file.name);
      return `
        <li data-index="${index}">
          <span>${icono} ${escapeHtml(file.name)} <small>(${etiqueta})</small></span>
          <button type="button" class="btn-quitar-archivo" data-index="${index}" aria-label="Quitar archivo">✕</button>
        </li>
      `;
    }).join('');

    listEl.querySelectorAll('.btn-quitar-archivo').forEach((btn) => {
      btn.addEventListener('click', () => {
        files.splice(Number(btn.dataset.index), 1);
        render();
        onChange?.(files);
      });
    });
  }

  function addFiles(fileListLike) {
    const incoming = Array.from(fileListLike ?? []);
    if (incoming.length === 0) return;
    files = multiple ? [...files, ...incoming] : incoming.slice(0, 1);
    render();
    onChange?.(files);
  }

  inputEl.addEventListener('change', () => {
    addFiles(inputEl.files);
    inputEl.value = '';
  });

  let dragCounter = 0;
  zoneEl.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragCounter += 1;
    zoneEl.classList.add('dropzone--active');
  });
  zoneEl.addEventListener('dragover', (event) => event.preventDefault());
  zoneEl.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) zoneEl.classList.remove('dropzone--active');
  });
  zoneEl.addEventListener('drop', (event) => {
    event.preventDefault();
    dragCounter = 0;
    zoneEl.classList.remove('dropzone--active');
    addFiles(event.dataTransfer?.files);
  });

  zoneEl.addEventListener('click', (event) => {
    if (event.target !== inputEl) inputEl.click();
  });

  return {
    getFiles: () => files,
    reset: () => {
      files = [];
      render();
    },
  };
}
