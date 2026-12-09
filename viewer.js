// Keep detector pixels independent of the viewport and its display scale.
export class DetectorViewer {
  constructor(canvas, onSelect) {
    this.canvas = canvas;
    this.onSelect = onSelect;
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener('wheel', event => this.zoom(event), {passive: false});
    canvas.addEventListener('pointerdown', event => {
      if (!this.image || event.button !== 0 || this.drag) return;
      const {x, y} = this.point(event);
      this.drag = {id: event.pointerId, x, y, left: this.left, top: this.top, moved: false};
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (this.drag?.id !== event.pointerId) return;
      this.move(event);
    });
    canvas.addEventListener('pointerup', event => {
      if (this.drag?.id !== event.pointerId) return;
      this.move(event);
      const {moved} = this.drag;
      this.endDrag();
      if (!moved) {
        const {x, y} = this.point(event);
        const scale = this.fit * this.factor;
        const column = Math.floor((x - this.left) / scale);
        const row = Math.floor((y - this.top) / scale);
        if (column >= 0 && column < this.image.width && row >= 0 && row < this.image.height) {
          this.selection = {x: column, y: row};
          this.draw();
          onSelect(column, row);
        }
      }
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, event => {
        if (this.drag?.id === event.pointerId) this.endDrag();
      });
    }
    canvas.addEventListener('dblclick', () => this.reset());
  }

  setImage(image) {
    this.endDrag();
    this.image = image;
    this.selection = null;
    this.canvas.classList.toggle('has-image', Boolean(image));
    this.reset();
  }

  reset() {
    this.factor = 1;
    this.draw(true);
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {x: event.clientX - rect.left, y: event.clientY - rect.top};
  }

  move(event) {
    const {x, y} = this.point(event);
    const dx = x - this.drag.x;
    const dy = y - this.drag.y;
    if (!this.drag.moved && Math.hypot(dx, dy) < 4) return;
    this.drag.moved = true;
    this.canvas.classList.add('panning');
    this.left = this.drag.left + dx;
    this.top = this.drag.top + dy;
    this.draw();
  }

  endDrag() {
    const id = this.drag?.id;
    this.drag = null;
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.canvas.classList.remove('panning');
  }

  zoom(event) {
    if (!this.image || !this.fit || this.drag) return;
    event.preventDefault();
    const {x, y} = this.point(event);
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.canvas.clientHeight : 1;
    const step = Math.max(-120, Math.min(120, event.deltaY * units));
    const next = Math.max(0.25, Math.min(64, this.factor * Math.exp(-step * 0.004)));
    const ratio = next / this.factor;
    this.left = x - (x - this.left) * ratio;
    this.top = y - (y - this.top) * ratio;
    this.factor = next;
    this.draw();
  }

  draw(reset = false) {
    const {canvas, image} = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    const outWidth = Math.round(width * dpr);
    const outHeight = Math.round(height * dpr);
    if (canvas.width !== outWidth) canvas.width = outWidth;
    if (canvas.height !== outHeight) canvas.height = outHeight;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(outWidth / width, 0, 0, outHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!image) return;

    const fit = Math.min(width / image.width, height / image.height);
    const scale = fit * this.factor;
    const imageWidth = image.width * scale;
    const imageHeight = image.height * scale;
    if (reset || fit !== this.fit || width !== this.width || height !== this.height) {
      this.left = (width - imageWidth) / 2;
      this.top = (height - imageHeight) / 2;
    }
    this.fit = fit;
    this.width = width;
    this.height = height;

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, this.left, this.top, imageWidth, imageHeight);
    if (this.selection) {
      const x = this.left + (this.selection.x + 0.5) * scale;
      const y = this.top + (this.selection.y + 0.5) * scale;
      ctx.strokeStyle = '#79dbe1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.stroke();
    }
  }
}

export function drawSpectrum(canvas, {spectrum, wavelength_start, wavelength_step}, column) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  const left = 48;
  const right = width - 18;
  const top = 24;
  const bottom = height - 46;
  const x = index => left + index * (right - left) / (spectrum.length - 1);
  const y = intensity => bottom - intensity * (bottom - top);
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#e8eef6';
  ctx.textAlign = 'right';
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    ctx.strokeStyle = '#344559';
    ctx.beginPath();
    ctx.moveTo(left, y(tick));
    ctx.lineTo(right, y(tick));
    ctx.stroke();
    ctx.fillText(tick, left - 6, y(tick) + 4);
  }
  ctx.textAlign = 'center';
  const ticks = width < 460 ? [0, 512, 1023] : [0, 256, 512, 768, 1023];
  const decimals = Math.max(3, Math.min(9, Math.ceil(-Math.log10(wavelength_step * 256))));
  for (const tick of ticks) {
    ctx.fillText((wavelength_start + tick * wavelength_step).toFixed(decimals), x(tick), bottom + 17);
  }
  ctx.fillText('Wavelength (nm)', (left + right) / 2, height - 8);
  ctx.textAlign = 'left';
  ctx.fillText('Normalized intensity', left, top - 8);
  ctx.strokeStyle = '#79dbe1';
  ctx.beginPath();
  ctx.moveTo(x(0), y(spectrum[0]));
  for (let i = 1; i < spectrum.length; i++) ctx.lineTo(x(i), y(spectrum[i]));
  ctx.stroke();
  ctx.strokeStyle = '#ffca81';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x(column), top);
  ctx.lineTo(x(column), bottom);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffca81';
  ctx.beginPath();
  ctx.arc(x(column), y(spectrum[column]), 3, 0, 2 * Math.PI);
  ctx.fill();
}
