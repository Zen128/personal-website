// Small plotting kit for the interactive figures: canvas frames with axes, heat maps, colour scales, controls and a tooltip.
// No dependencies. Colours follow the page theme (light or dark) and are re-read when it changes.

const root = document.documentElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

export function isDark() {
  return root.dataset.theme ? root.dataset.theme === 'dark' : systemDark.matches;
}

export function onThemeChange(callback) {
  document.addEventListener('themechange', callback);
}

export function token(name) {
  return getComputedStyle(root).getPropertyValue(name).trim();
}

// ---------------------------------------------------------------- DOM helpers
// Static label strings written in this code base may contain markup (<i>, <sub>); values from data never do.
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children) if (child != null) node.append(child);
  return node;
}

export function format(value, digits = 1) {
  if (value == null || !Number.isFinite(value)) return '–';
  const text = value.toFixed(digits);
  return (Number(text) === 0 ? text.replace('-', '') : text).replace('-', '−');
}

/** Initial state of a figure from the page address, e.g. ?exciton.S=4&exciton.x=50 (used for links to a given view). */
export function stateFromAddress(id, defaults) {
  const parameters = new URLSearchParams(window.location.search);
  const state = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const text = parameters.get(`${id}.${key}`);
    if (text == null) continue;
    state[key] = typeof defaults[key] === 'number' ? Number(text) : text;
  }
  return state;
}

export function segmented(labelHtml, options, value, onChange) {
  const group = el('div', { class: 'segmented', role: 'group' });
  const buttons = options.map((option) => {
    const button = el('button', { type: 'button', html: option.label, 'aria-pressed': String(option.value === value) });
    button.addEventListener('click', () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      onChange(option.value);
    });
    group.append(button);
    return button;
  });
  const control = el('div', { class: 'control' }, el('span', { class: 'label', html: labelHtml }), group);
  control.set = (next) => buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(options[i].value === next)));
  return control;
}

export function slider(labelHtml, { min, max, step, value, digits = 0, unit = '' }, onInput) {
  const input = el('input', { type: 'range', min, max, step, value });
  const output = el('output');
  const show = () => { output.textContent = `${format(Number(input.value), digits)}${unit ? ' ' + unit : ''}`; };
  input.setAttribute('aria-label', labelHtml.replace(/<[^>]+>/g, ''));
  input.addEventListener('input', () => { show(); onInput(Number(input.value)); });
  show();
  const control = el('label', { class: 'slider' }, el('span', { html: labelHtml }), input, output);
  control.set = (next) => { input.value = next; show(); };
  control.input = input;
  return control;
}

// ---------------------------------------------------------------- tooltip (one for the page)
let tooltipNode = null;
export const tooltip = {
  /** rows: [[label, value text], ...]; the value leads, the label follows. */
  show(clientX, clientY, rows, title) {
    if (!tooltipNode) { tooltipNode = el('div', { class: 'tooltip', role: 'status' }); document.body.append(tooltipNode); }
    tooltipNode.replaceChildren();
    if (title) tooltipNode.append(el('div', { class: 'dim', text: title }));
    for (const [label, value] of rows) {
      tooltipNode.append(el('div', {}, el('b', { text: value }), el('span', { class: 'dim', text: `  ${label}` })));
    }
    tooltipNode.hidden = false;
    const box = tooltipNode.getBoundingClientRect();
    let left = clientX + 14;
    let top = clientY - box.height - 12;
    if (left + box.width > window.innerWidth - 8) left = clientX - box.width - 14;
    if (top < 8) top = clientY + 16;
    tooltipNode.style.left = `${Math.max(8, left)}px`;
    tooltipNode.style.top = `${top}px`;
  },
  hide() { if (tooltipNode) tooltipNode.hidden = true; },
};

// ---------------------------------------------------------------- colour scales
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function ramp(stops) {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const a = hexToRgb(c0);
    const b = hexToRgb(c1);
    for (let c = 0; c < 3; c++) lut[3 * i + c] = a[c] + (b[c] - a[c]) * u;
  }
  return lut;
}

/** Colour tables for the current theme. Sequential: one hue, fading into the surface at zero. Diverging: blue, neutral, red;
 *  divergingLine is the same for lines, with a mid grey that stays visible on the surface. */
export function palette() {
  const surface = token('--surface') || (isDark() ? '#1c1c1b' : '#ffffff');
  if (isDark()) {
    return {
      sequential: ramp([[0, surface], [0.16, '#0e3d7e'], [0.36, '#1757ac'], [0.56, '#257de0'], [0.78, '#6aabf1'], [1, '#cce3fd']]),
      diverging: ramp([[0, '#84b9f3'], [0.25, '#257de0'], [0.42, '#1f3a5c'], [0.5, '#383838'], [0.58, '#5c2627'], [0.75, '#dc3c3d'], [1, '#f5a3a3']]),
      divergingLine: ramp([[0, '#84b9f3'], [0.25, '#338ced'], [0.5, '#8f8d88'], [0.75, '#e5484d'], [1, '#f5a3a3']]),
    };
  }
  return {
    sequential: ramp([[0, surface], [0.12, '#cce3fd'], [0.3, '#9dc8f7'], [0.5, '#519ced'], [0.7, '#257de0'], [0.86, '#1757ac'], [1, '#0e3d7e']]),
    diverging: ramp([[0, '#0f4a96'], [0.25, '#338ced'], [0.42, '#b6d5f8'], [0.5, '#efefef'], [0.58, '#f8c4c4'], [0.75, '#ec4647'], [1, '#a3181b']]),
    divergingLine: ramp([[0, '#0f4a96'], [0.25, '#257de0'], [0.5, '#8a8883'], [0.75, '#e5484d'], [1, '#a3181b']]),
  };
}

export function lutColor(lut, t) {
  const i = 3 * Math.round(255 * Math.min(1, Math.max(0, t)));
  return `rgb(${lut[i]}, ${lut[i + 1]}, ${lut[i + 2]})`;
}

/** Scale legend: a colour bar with its end values. `transform` maps the position along the bar (0..1) to the table index (0..1). */
export function scaleLegend(nameHtml, lowText, highText, pick, transform = (t) => t) {
  const bar = el('canvas', { width: 180, height: 1, 'aria-hidden': 'true' });
  const node = el('div', { class: 'scale' }, el('span', { class: 'name', html: nameHtml }), el('span', { text: lowText }), bar,
    el('span', { text: highText }));
  node.paint = () => {
    const lut = pick(palette());
    const context = bar.getContext('2d');
    const image = context.createImageData(180, 1);
    for (let i = 0; i < 180; i++) {
      const k = 3 * Math.round(255 * Math.min(1, Math.max(0, transform(i / 179))));
      image.data.set([lut[k], lut[k + 1], lut[k + 2], 255], 4 * i);
    }
    context.putImageData(image, 0, 0);
  };
  node.paint();
  return node;
}

// ---------------------------------------------------------------- canvas frame with axes
function niceStep(span, target) {
  const raw = span / Math.max(1, target);
  const power = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / power;
  return (scaled < 1.5 ? 1 : scaled < 3.5 ? 2 : scaled < 7.5 ? 5 : 10) * power;
}

export function ticks(a, b, target = 5) {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  const step = niceStep(high - low, target);
  const values = [];
  for (let v = Math.ceil(low / step - 1e-9) * step; v <= high + step * 1e-9; v += step) values.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return { values, digits };
}

/** Draw a label made of parts: plain strings, {i: 'V'} (italic variable), {sub: 'E'}, {sup: '−1'}. Returns its width. */
export function richText(context, parts, x, y, { align = 'left', size = 12, color = '#000', measureOnly = false } = {}) {
  const sans = token('--sans') || 'sans-serif';
  const serif = token('--serif') || 'serif';
  const fontOf = (part) => {
    if (typeof part === 'string') return `${size}px ${sans}`;
    if (part.i != null) return `italic ${size * 1.08}px ${serif}`;
    return `${size * 0.74}px ${sans}`;
  };
  const textOf = (part) => (typeof part === 'string' ? part : part.i ?? part.sub ?? part.sup);
  const list = Array.isArray(parts) ? parts : [parts];
  let width = 0;
  const widths = list.map((part) => { context.font = fontOf(part); const w = context.measureText(textOf(part)).width; width += w; return w; });
  if (measureOnly) return width;
  let cursor = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
  context.fillStyle = color;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  list.forEach((part, i) => {
    context.font = fontOf(part);
    const shift = typeof part === 'object' && part.sub != null ? size * 0.28 : typeof part === 'object' && part.sup != null ? -size * 0.42 : 0;
    context.fillText(textOf(part), cursor, y + shift);
    cursor += widths[i];
  });
  return width;
}

export class Frame {
  /**
   * options: height (px or function of the width), margin {l, r, t, b}, x [from, to], y [from, to] (either may run backwards),
   * xLabel, yLabel (rich-text parts), xTickLabels, yTickLabels (false hides the numbers), xTicks, yTicks (target counts),
   * xMarks [{ value, label (rich-text parts) }] (named positions in place of the numeric x ticks).
   */
  constructor(canvas, options) {
    this.canvas = canvas;
    this.options = { margin: { l: 52, r: 10, t: 8, b: 40 }, xTickLabels: true, yTickLabels: true, xTicks: 6, yTicks: 5, ...options };
    this.x = this.options.x;
    this.y = this.options.y;
  }

  resize() {
    const width = Math.max(120, Math.floor(this.canvas.clientWidth || this.canvas.parentElement.clientWidth));
    const height = Math.round(typeof this.options.height === 'function' ? this.options.height(width) : this.options.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    this.ratio = ratio;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.canvas.style.height = `${height}px`;
    this.context = this.canvas.getContext('2d');
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const m = this.options.margin;
    this.rect = { x: m.l, y: m.t, w: Math.max(10, width - m.l - m.r), h: Math.max(10, height - m.t - m.b) };
    return this;
  }

  /** Give another canvas (an overlay) the same pixel size and transform. */
  match(canvas) {
    canvas.width = this.canvas.width;
    canvas.height = this.canvas.height;
    canvas.style.height = `${this.height}px`;
    const context = canvas.getContext('2d');
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    return context;
  }

  sx(value) { return this.rect.x + (value - this.x[0]) / (this.x[1] - this.x[0]) * this.rect.w; }
  sy(value) { return this.rect.y + this.rect.h - (value - this.y[0]) / (this.y[1] - this.y[0]) * this.rect.h; }
  ix(pixel) { return this.x[0] + (pixel - this.rect.x) / this.rect.w * (this.x[1] - this.x[0]); }
  iy(pixel) { return this.y[0] + (this.rect.y + this.rect.h - pixel) / this.rect.h * (this.y[1] - this.y[0]); }
  inside(px, py) { return px >= this.rect.x && px <= this.rect.x + this.rect.w && py >= this.rect.y && py <= this.rect.y + this.rect.h; }

  clear() { this.context.clearRect(0, 0, this.width, this.height); }

  grid() {
    const { context: c, rect: r } = this;
    c.strokeStyle = token('--grid');
    c.lineWidth = 1;
    c.beginPath();
    for (const v of ticks(this.y[0], this.y[1], this.options.yTicks).values) {
      const y = Math.round(this.sy(v)) + 0.5;
      c.moveTo(r.x, y); c.lineTo(r.x + r.w, y);
    }
    c.stroke();
  }

  axes() {
    const { context: c, rect: r, options: o } = this;
    const ink = token('--text-2');
    const size = 12;
    c.strokeStyle = token('--text-3');
    c.lineWidth = 1;
    c.strokeRect(Math.round(r.x) - 0.5, Math.round(r.y) - 0.5, Math.round(r.w) + 1, Math.round(r.h) + 1);
    const xt = o.xMarks ? { values: o.xMarks.map((mark) => mark.value), digits: 0 } : ticks(this.x[0], this.x[1], o.xTicks);
    const yt = ticks(this.y[0], this.y[1], o.yTicks);
    c.beginPath();
    for (const v of xt.values) { const x = Math.round(this.sx(v)) + 0.5; c.moveTo(x, r.y + r.h); c.lineTo(x, r.y + r.h + 4); }
    for (const v of yt.values) { const y = Math.round(this.sy(v)) + 0.5; c.moveTo(r.x - 4, y); c.lineTo(r.x, y); }
    c.stroke();
    c.font = `${size}px ${token('--sans')}`;
    c.fillStyle = ink;
    if (o.xMarks) {
      for (const mark of o.xMarks) richText(c, mark.label, this.sx(mark.value), r.y + r.h + 19, { align: 'center', size: 13, color: ink });
    } else if (o.xTickLabels) {
      c.textAlign = 'center'; c.textBaseline = 'top';
      // On a narrow plot label every second (or third) tick, counted from zero, so that labels never touch.
      const step = xt.values.length > 1 ? Math.abs(xt.values[1] - xt.values[0]) : 1;
      const widest = Math.max(...xt.values.map((v) => c.measureText(format(v, xt.digits)).width));
      const spacing = xt.values.length > 1 ? Math.abs(this.sx(xt.values[1]) - this.sx(xt.values[0])) : Infinity;
      const stride = Math.max(1, Math.ceil((widest + 8) / spacing));
      for (const v of xt.values) {
        if (Math.abs(Math.round(v / step) % stride) !== 0) continue;
        const text = format(v, xt.digits);
        const half = c.measureText(text).width / 2 + 1;
        c.fillText(text, Math.min(this.width - half, Math.max(half, this.sx(v))), r.y + r.h + 7);   // keep end labels inside the canvas
      }
    }
    if (o.yTickLabels) {
      c.font = `${size}px ${token('--sans')}`;          // the x labels above may have changed the font
      c.fillStyle = ink;
      c.textAlign = 'right'; c.textBaseline = 'middle';
      for (const v of yt.values) c.fillText(format(v, yt.digits), r.x - 7, this.sy(v));
    }
    if (o.xLabel) richText(c, o.xLabel, r.x + r.w / 2, this.height - 6, { align: 'center', size, color: ink });
    if (o.yLabel) {
      c.save();
      c.translate(13, r.y + r.h / 2);
      c.rotate(-Math.PI / 2);
      richText(c, o.yLabel, 0, 0, { align: 'center', size, color: ink });
      c.restore();
    }
  }

  clip(draw) {
    const { context: c, rect: r } = this;
    c.save();
    c.beginPath();
    c.rect(r.x, r.y, r.w, r.h);
    c.clip();
    draw(c);
    c.restore();
  }
}

/**
 * Paint a map into the plot area of a frame.
 * data: Float32Array, row-major with `rows` rows (y, uniform from y0 to y1) and columns at the ascending positions `columns`.
 * tone(value) -> position in the colour table, 0..1. Columns are drawn as blocks (nearest), rows are interpolated.
 */
export function heatmap(frame, data, { columns, rows, y0, y1, tone, lut }) {
  const ratio = frame.ratio;
  const left = Math.round(frame.rect.x * ratio);
  const top = Math.round(frame.rect.y * ratio);
  const W = Math.round(frame.rect.w * ratio);
  const H = Math.round(frame.rect.h * ratio);
  const image = frame.context.createImageData(W, H);
  const pixels = image.data;
  const nx = columns.length;
  const edges = new Float64Array(nx + 1);
  for (let i = 1; i < nx; i++) edges[i] = (columns[i - 1] + columns[i]) / 2;
  edges[0] = columns[0] - (edges[1] - columns[0]);
  edges[nx] = columns[nx - 1] + (columns[nx - 1] - edges[nx - 1]);
  const columnOf = new Int32Array(W);
  for (let px = 0; px < W; px++) {
    const x = frame.ix(frame.rect.x + (px + 0.5) / ratio);
    if (x < edges[0] || x > edges[nx]) { columnOf[px] = -1; continue; }
    let lo = 0;
    let hi = nx - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (x > edges[mid + 1]) lo = mid + 1; else hi = mid; }
    columnOf[px] = lo;
  }
  for (let py = 0; py < H; py++) {
    const y = frame.iy(frame.rect.y + (py + 0.5) / ratio);
    const row = (y - y0) / (y1 - y0) * (rows - 1);
    if (row < -0.5 || row > rows - 0.5) continue;
    const r0 = Math.min(rows - 1, Math.max(0, Math.floor(row)));
    const r1 = Math.min(rows - 1, r0 + 1);
    const f = Math.min(1, Math.max(0, row - r0));
    let offset = 4 * py * W;
    for (let px = 0; px < W; px++, offset += 4) {
      const column = columnOf[px];
      if (column < 0) continue;
      const value = data[r0 * nx + column] * (1 - f) + data[r1 * nx + column] * f;
      const k = 3 * Math.round(255 * Math.min(1, Math.max(0, tone(value))));
      pixels[offset] = lut[k]; pixels[offset + 1] = lut[k + 1]; pixels[offset + 2] = lut[k + 2]; pixels[offset + 3] = 255;
    }
  }
  frame.context.putImageData(image, left, top);
}

/** Pointer position inside a canvas, in CSS pixels. */
export function pointerIn(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return [event.clientX - box.left, event.clientY - box.top];
}

/** Call `callback` when the element's width changes (and once at the start). */
export function onResize(element, callback) {
  let last = Math.floor(element.clientWidth);
  if (last) callback();                      // first draw right away, so that it does not wait for an animation frame
  const observer = new ResizeObserver(() => {
    const width = Math.floor(element.clientWidth);
    if (width && width !== last) { last = width; requestAnimationFrame(callback); }
  });
  observer.observe(element);
  return observer;
}

/** Fetch a little-endian uint16 file as numbers (decode(q) maps the stored integer to the value). */
export async function fetchU16(url, decode) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const raw = new Uint16Array(await response.arrayBuffer());
  const values = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) values[i] = decode(raw[i]);
  return values;
}
