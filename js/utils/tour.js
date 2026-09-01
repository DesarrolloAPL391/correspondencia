let current = null;

function query(selector) {
  return selector ? document.querySelector(selector) : null;
}

function waitForElement(selector, timeout = 4000) {
  return new Promise((resolve) => {
    if (!selector) { resolve(null); return; }
    const existing = query(selector);
    if (existing) { resolve(existing); return; }
    const start = Date.now();
    const interval = setInterval(() => {
      const el = query(selector);
      if (el) {
        clearInterval(interval);
        resolve(el);
      } else if (Date.now() - start > timeout) {
        clearInterval(interval);
        resolve(null);
      }
    }, 100);
  });
}

function buildOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'tour-overlay';
  overlay.innerHTML = `
    <div class="tour-highlight" id="tour-highlight" hidden></div>
    <div class="tour-tooltip" id="tour-tooltip" role="dialog" aria-live="polite">
      <button type="button" class="tour-close" id="tour-close" aria-label="Cerrar tutorial">✕</button>
      <p class="tour-step-count" id="tour-step-count"></p>
      <h3 id="tour-title"></h3>
      <p id="tour-text"></p>
      <div class="tour-actions">
        <button type="button" class="btn--secondary" id="tour-prev">Anterior</button>
        <button type="button" class="btn" id="tour-next">Siguiente</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  return overlay;
}

function positionFor(el) {
  const highlight = document.getElementById('tour-highlight');
  const tooltip = document.getElementById('tour-tooltip');
  if (!highlight || !tooltip) return;

  if (!el) {
    highlight.hidden = true;
    tooltip.classList.add('tour-tooltip--center');
    tooltip.style.top = '';
    tooltip.style.left = '';
    tooltip.style.opacity = '1';
    return;
  }

  tooltip.classList.remove('tour-tooltip--center');
  const pad = 8;
  const rect = el.getBoundingClientRect();
  highlight.hidden = false;
  highlight.style.top = `${rect.top - pad}px`;
  highlight.style.left = `${rect.left - pad}px`;
  highlight.style.width = `${rect.width + pad * 2}px`;
  highlight.style.height = `${rect.height + pad * 2}px`;

  const tipRect = tooltip.getBoundingClientRect();
  let top = rect.bottom + pad + 12;
  let left = rect.left;
  if (top + tipRect.height > window.innerHeight - 12) {
    top = rect.top - tipRect.height - pad - 12;
  }
  top = Math.max(8, top);
  if (left + tipRect.width > window.innerWidth - 12) {
    left = window.innerWidth - tipRect.width - 12;
  }
  left = Math.max(12, left);
  tooltip.style.top = `${top}px`;
  tooltip.style.left = `${left}px`;
  tooltip.style.opacity = '1';
}

async function renderStep() {
  if (!current) return;
  const { steps, index } = current;
  const step = steps[index];
  const el = await waitForElement(step.selector);

  if (!current || current.index !== index) return; // el usuario avanzó/cerró mientras esperábamos

  if (!el && step.selector) {
    if (index < steps.length - 1) {
      current.index += 1;
      renderStep();
    } else {
      stopTour();
    }
    return;
  }

  if (el?.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });

  document.getElementById('tour-step-count').textContent = `Paso ${index + 1} de ${steps.length}`;
  document.getElementById('tour-title').textContent = step.title;
  document.getElementById('tour-text').textContent = step.text;
  document.getElementById('tour-prev').style.visibility = index === 0 ? 'hidden' : 'visible';
  document.getElementById('tour-next').textContent = index === steps.length - 1 ? 'Entendido' : 'Siguiente';

  const tooltip = document.getElementById('tour-tooltip');
  tooltip.style.opacity = '0';
  setTimeout(() => positionFor(el), el ? 260 : 0);
}

function nextStep() {
  if (!current) return;
  if (current.index >= current.steps.length - 1) {
    stopTour();
    return;
  }
  current.index += 1;
  renderStep();
}

function prevStep() {
  if (!current || current.index === 0) return;
  current.index -= 1;
  renderStep();
}

export function stopTour() {
  if (!current) return;
  window.removeEventListener('resize', current.onResize);
  current.overlay.remove();
  current = null;
}

export function startTour(steps) {
  if (!steps || !steps.length) return;
  stopTour();
  const overlay = buildOverlay();
  current = { steps, index: 0, overlay };

  document.getElementById('tour-close').addEventListener('click', stopTour);
  document.getElementById('tour-prev').addEventListener('click', prevStep);
  document.getElementById('tour-next').addEventListener('click', nextStep);

  const onResize = () => {
    if (!current) return;
    positionFor(query(current.steps[current.index].selector));
  };
  current.onResize = onResize;
  window.addEventListener('resize', onResize);

  renderStep();
}
