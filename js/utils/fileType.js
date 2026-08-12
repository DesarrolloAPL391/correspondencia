const WORD_MIME_TYPES = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const WORD_EXTENSIONS = new Set(['doc', 'docx']);
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg']);

function extensionOf(fileName) {
  return (fileName || '').split('.').pop()?.toLowerCase() ?? '';
}

// Identifica el tipo de archivo por MIME (prioridad) o por extensión (respaldo,
// útil para archivos ya guardados donde a veces el navegador no reportó el MIME).
export function fileTypeInfo(mimeType, fileName) {
  const ext = extensionOf(fileName);

  if (mimeType === 'application/pdf' || ext === 'pdf') {
    return { tipo: 'pdf', etiqueta: 'PDF', icono: '📄' };
  }
  if (WORD_MIME_TYPES.has(mimeType) || WORD_EXTENSIONS.has(ext)) {
    return { tipo: 'word', etiqueta: 'Word', icono: '📝' };
  }
  if ((mimeType || '').startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    return { tipo: 'imagen', etiqueta: 'Imagen', icono: '🖼️' };
  }
  return { tipo: 'otro', etiqueta: 'Archivo', icono: '📎' };
}
