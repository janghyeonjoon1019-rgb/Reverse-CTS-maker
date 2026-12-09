import {DetectorViewer, drawSpectrum} from './viewer.js?v=calibration-1';

const byId = id => document.getElementById(id);
const form = byId('settings');
const body = byId('rows');
const spectrumCanvas = byId('spectrum');
const viewer = new DetectorViewer(byId('preview'), inspect);
let raster;
let details = [];
let selectedSpectrum;

new ResizeObserver(() => {
  if (selectedSpectrum && !spectrumCanvas.hidden) {
    drawSpectrum(spectrumCanvas, selectedSpectrum.region, selectedSpectrum.column);
  }
}).observe(spectrumCanvas);

function inspect(column, row) {
  const region = details.find(({start, end}) => row >= start && row < end);
  const selection = `X ${column}, Y ${row}`;
  byId('pixel-info').textContent = region ? selection : `${selection} · No plasma conditions assigned to this row.`;
  byId('pixel-details').hidden = !region;
  spectrumCanvas.hidden = !region;
  selectedSpectrum = undefined;
  if (!region) return;

  byId('pixel-ne').textContent = `${region.ne.toExponential(4)} m⁻³`;
  byId('pixel-te').textContent = `${region.te} eV`;
  byId('pixel-z').textContent = formatCharge(region.z, region.model_z);
  byId('pixel-vd').textContent = `${region.velocity} km/s`;
  byId('pixel-width').textContent = `${region.velocity_width.toFixed(2)} px`;
  const wavelength = region.wavelength_start + column * region.wavelength_step;
  byId('pixel-info').textContent = `${selection} · ${wavelength.toFixed(4)} nm`;
  selectedSpectrum = {region, column};
  drawSpectrum(spectrumCanvas, region, column);
}

function formatCharge(z, modelZ) {
  return modelZ === z ? z.toFixed(3) : `${z.toFixed(3)} (model uses 1)`;
}
const status = byId('status');
const fields = [
  ['start', 'Y start', '1', 0], ['end', 'Y end', '1', 1],
  ['velocity', 'Drift velocity (km/s)', 'any'], ['ne', 'Electron density (m⁻³)', 'any', 0],
  ['te', 'Electron temperature (eV)', 'any', 0],
];
let worker;
let busy = false;
let showInitialExample = true;

function addRow(values) {
  const row = body.insertRow();
  for (const [key, label, step, min] of fields) {
    const input = document.createElement('input');
    input.type = 'number';
    input.name = key;
    input.step = step;
    input.required = true;
    input.setAttribute('aria-label', label);
    if (min !== undefined) input.min = min;
    input.value = values[key];
    row.insertCell().append(input);
  }
  row.insertCell().textContent = '—';
  row.insertCell().textContent = '—';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Remove';
  remove.addEventListener('click', () => {
    row.remove();
    invalidate();
  });
  row.insertCell().append(remove);
}

function invalidate() {
  showInitialExample = false;
  for (const row of body.rows) {
    row.cells[5].textContent = '—';
    row.cells[6].textContent = '—';
  }
  byId('png').disabled = true;
  byId('jpg').disabled = true;
  byId('reset-view').disabled = true;
  viewer.setImage(null);
  raster = undefined;
  details = [];
  selectedSpectrum = undefined;
  byId('pixel-info').textContent = 'Click a pixel in the detector image.';
  byId('pixel-details').hidden = true;
  spectrumCanvas.hidden = true;
  status.textContent = '';
}

function toggleBusy(value) {
  busy = value;
  for (const control of form.querySelectorAll('input, button')) control.disabled = value;
}

function reportError(message) {
  status.textContent = message;
  toggleBusy(false);
}

function render({pixels, details: regions}, height, label = 'Image ready') {
  raster = document.createElement('canvas');
  raster.width = 1024;
  raster.height = height;
  const context = raster.getContext('2d');
  const image = context.createImageData(raster.width, height);
  for (let i = 0, offset = 0; i < pixels.length; i++, offset += 4) {
    image.data[offset] = pixels[i];
    image.data[offset + 1] = pixels[i];
    image.data[offset + 2] = pixels[i];
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  details = regions;
  viewer.setImage(raster);
  byId('reset-view').disabled = false;
  details.forEach(({z, model_z, brightness}, index) => {
    body.rows[index].cells[5].textContent = formatCharge(z, model_z);
    body.rows[index].cells[6].textContent = `${brightness.toFixed(2)}%`;
  });
  byId('png').disabled = false;
  byId('jpg').disabled = false;
  status.textContent = `${label} · 1024 × ${height} px`;
  toggleBusy(false);
}

byId('reset-view').addEventListener('click', () => viewer.reset());
form.addEventListener('input', invalidate);
byId('add').addEventListener('click', () => {
  const end = Number(body.lastElementChild?.querySelector('[name=end]').value ?? 0);
  const height = Number(byId('height').value);
  const start = end < height ? end : 0;
  addRow({start, end: Math.min(start + 32, height), velocity: 0, ne: 1e23, te: 20});
  invalidate();
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (busy) return;
  invalidate();
  const height = Number(byId('height').value);
  const rows = Array.from(body.rows, row => Object.fromEntries(
    fields.map(([key]) => [key, row.querySelector(`[name=${key}]`).valueAsNumber])
  ));
  const ordered = [...rows].sort((a, b) => a.start - b.start);
  if (!rows.length || ordered.some((row, index) =>
    !Object.values(row).every(Number.isFinite) || row.ne <= 0 || row.te <= 0 ||
    row.start >= row.end || row.end > height || row.start < (ordered[index - 1]?.end ?? 0))) {
    reportError('Enter non-overlapping Y intervals within the image height and positive electron densities and temperatures.');
    return;
  }
  try {
    const instrument_fwhm = byId('instrument-fwhm').valueAsNumber;
    const dispersion_pm = byId('dispersion-pm').valueAsNumber;
    if (!(instrument_fwhm > 0 && dispersion_pm > 0)) {
      reportError('Instrument FWHM and wavelength dispersion must be greater than zero.');
      return;
    }
    worker ??= new Worker(new URL('./worker.js?v=calibration-1', import.meta.url));
    worker.onmessage = ({data}) => {
      if (data.type === 'error') reportError(data.message);
      if (data.type === 'progress') status.textContent = `Calculating spectra · ${data.done}/${data.total}`;
      if (data.type === 'result') render(data, height);
    };
    worker.onerror = event => {
      worker.terminate();
      worker = null;
      reportError(event.message || 'Could not start the calculation worker.');
    };
    const payload = {rows, height, instrument_fwhm, dispersion_pm, mask_notch: byId('notch').checked};
    toggleBusy(true);
    status.textContent = 'Preparing the calculation. The first run may take a few minutes to load the scientific packages.';
    worker.postMessage(payload);
  } catch (error) {
    reportError(error.message);
  }
});

for (const [id, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg']]) {
  byId(id).addEventListener('click', () => {
    raster.toBlob(blob => {
      if (!blob) {
        status.textContent = 'Could not save the image.';
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `reverse-cts.${id}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }, mime, 0.95);
  });
}

addRow({start: 0, end: 512, velocity: 0, ne: 2e23, te: 20});
addRow({start: 512, end: 1024, velocity: 8, ne: 1e23, te: 28});

async function loadExample() {
  try {
    const response = await fetch(new URL('./example.json?v=calibration-1', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const {height, details} = await response.json();
    if (!showInitialExample) return;

    const pixels = new Uint8Array(1024 * height);
    for (const {start, end, gray} of details) {
      for (let row = start; row < end; row++) pixels.set(gray, row * 1024);
    }
    render({pixels, details}, height, 'Example ready');
  } catch (error) {
    if (showInitialExample) {
      status.textContent = `Could not load the example (${error.message}). Select Generate image to calculate a preview.`;
    }
  }
}

status.textContent = 'Loading the example image…';
loadExample();
