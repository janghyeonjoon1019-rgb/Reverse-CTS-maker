const byId = id => document.getElementById(id);
const form = byId('settings');
const body = byId('rows');
const canvas = byId('preview');
const status = byId('status');
const fields = [
  ['start', 'Y 시작', '1', 0], ['end', 'Y 끝', '1', 1],
  ['velocity', '드리프트 (km/s)', 'any'], ['ne', '전자 밀도 (m⁻³)', 'any', 0],
  ['te', '전자 온도 (eV)', 'any', 0],
];
let worker;
let busy = false;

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
  remove.textContent = '삭제';
  remove.addEventListener('click', () => {
    row.remove();
    invalidate();
  });
  row.insertCell().append(remove);
}

function invalidate() {
  for (const row of body.rows) {
    row.cells[5].textContent = '—';
    row.cells[6].textContent = '—';
  }
  byId('png').disabled = true;
  byId('jpg').disabled = true;
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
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

function render({pixels, details}, height) {
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(canvas.width, height);
  for (let i = 0, offset = 0; i < pixels.length; i++, offset += 4) {
    image.data[offset] = pixels[i];
    image.data[offset + 1] = pixels[i];
    image.data[offset + 2] = pixels[i];
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  details.forEach(({z, model_z, brightness}, index) => {
    body.rows[index].cells[5].textContent = model_z === z ? z.toFixed(3) : `${z.toFixed(3)} (모델 1)`;
    body.rows[index].cells[6].textContent = `${brightness.toFixed(2)}%`;
  });
  byId('png').disabled = false;
  byId('jpg').disabled = false;
  status.textContent = `합성 완료 · 1024 × ${height} px`;
  toggleBusy(false);
}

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
    reportError('서로 겹치지 않는 Y 구간을 이미지 높이 안에 지정하고, 양수인 전자 밀도와 온도를 입력하세요.');
    return;
  }
  try {
    worker ??= new Worker(new URL('./worker.js', import.meta.url));
    worker.onmessage = ({data}) => {
      if (data.type === 'error') reportError(data.message);
      if (data.type === 'progress') status.textContent = `스펙트럼 계산 중 · ${data.done}/${data.total}`;
      if (data.type === 'result') render(data, height);
    };
    worker.onerror = event => {
      worker.terminate();
      worker = null;
      reportError(event.message || '계산 환경을 시작할 수 없습니다.');
    };
    const payload = {rows, height, width: Number(byId('width').value), mask_notch: byId('notch').checked};
    toggleBusy(true);
    status.textContent = '계산 중입니다. 첫 실행은 과학 패키지를 불러오는 데 시간이 걸릴 수 있습니다.';
    worker.postMessage(payload);
  } catch (error) {
    reportError(error.message);
  }
});

for (const [id, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg']]) {
  byId(id).addEventListener('click', () => {
    canvas.toBlob(blob => {
      if (!blob) {
        status.textContent = '이미지를 저장할 수 없습니다.';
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

addRow({start: 0, end: 64, velocity: 0, ne: 2e23, te: 20});
addRow({start: 64, end: 128, velocity: 8, ne: 1e23, te: 28});
