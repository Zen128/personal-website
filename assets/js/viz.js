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

const PLAY = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1h2.2v8H2zM5.8 1H8v8H5.8z" fill="currentColor"/></svg>';

/** A slider with a play button that sweeps it to its upper end. `onInput(value)` is called for every change made by the
 *  slider or the sweep. Returns { node, set(value), stop() }; `set` only moves the slider. */
export function sweepSlider(labelHtml, options, onInput, interval = 160) {
  const button = el('button', { class: 'play', type: 'button', 'aria-label': 'Sweep the voltage', html: PLAY });
  const control = slider(labelHtml, options, onInput);
  let timer = null;
  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    button.innerHTML = PLAY;
    button.setAttribute('aria-label', 'Sweep the voltage');
  };
  const move = (value) => { control.set(value); onInput(value); };
  button.addEventListener('click', () => {
    if (timer) { stop(); return; }
    if (Number(control.input.value) >= options.max) move(options.min);
    button.innerHTML = PAUSE;
    button.setAttribute('aria-label', 'Pause');
    timer = setInterval(() => {
      const value = Number(control.input.value);
      if (value >= options.max) { stop(); return; }
      move(value + options.step);
    }, interval);
  });
  control.input.addEventListener('pointerdown', stop);
  return { node: el('div', { class: 'sweep' }, button, control), set: control.set, stop };
}

// ---------------------------------------------------------------- scroll wheel as a stepper
// One scroll gesture (wheel events less than WHEEL_PAUSE apart) belongs either to one figure or to the page: a gesture that
// starts on a figure steps it, stops at the end of its range and never scrolls the page (also when it starts at that end),
// and a gesture that started on the page does not step a figure that passes under the pointer.
const WHEEL_PAUSE = 300;
const WHEEL_STEP = 30;             // scrolled distance (px) per step
const wheelTargets = new WeakSet();
let wheelTime = -Infinity;
let wheelOwner = null;             // null (undecided), 'page', or the element that steps

/** The scroll wheel over `element` calls step(direction), direction = ±1 (down = +1); atEnd(direction) says whether the
 *  range ends there. */
export function wheelSteps(element, { atEnd, step }) {
  if (!wheelSteps.listening) {
    wheelSteps.listening = true;
    window.addEventListener('wheel', (event) => {
      const now = performance.now();
      if (now - wheelTime > WHEEL_PAUSE) wheelOwner = null;
      wheelTime = now;
      if (wheelOwner == null && !wheelTargets.has(event.target)) wheelOwner = 'page';
    }, { capture: true, passive: true });
  }
  wheelTargets.add(element);
  let sum = 0;
  element.addEventListener('wheel', (event) => {
    if (event.ctrlKey) return;
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    if (!delta) return;
    const direction = Math.sign(delta);
    if (wheelOwner == null) wheelOwner = element;
    if (wheelOwner !== element) return;
    event.preventDefault();
    if (atEnd(direction)) { sum = 0; return; }
    sum += delta;
    if (Math.abs(sum) < WHEEL_STEP) return;
    sum = 0;
    step(direction);
  }, { passive: false });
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
// The colour tables of the paper's figures (matplotlib), 256 entries each: Blues for the spectra (on a square-root scale),
// coolwarm for layer weights, Berry curvature and Chern numbers. They are the same in the light and in the dark theme.
function table(hex) {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < lut.length; i++) lut[i] = parseInt(hex.substr(2 * i, 2), 16);
  return lut;
}
const BLUES = table('f7fbfff6fafff5fafef5f9fef4f9fef3f8fef2f8fdf2f7fdf1f7fdf0f6fdeff6fceef5fceef5fcedf4fcecf4fbebf3fbeaf3fbeaf2fbe9f2fae8f1fae7f1fae7f0fae6f0f9e5eff9e4eff9e3eef9e3eef8e2edf8e1edf8e0ecf8dfecf7dfebf7deebf7ddeaf7dceaf6dce9f6dbe9f6dae8f6d9e8f5d9e7f5d8e7f5d7e6f5d6e6f4d6e5f4d5e5f4d4e4f4d3e4f3d3e3f3d2e3f3d1e2f3d0e2f2d0e1f2cfe1f2cee0f2cde0f1cddff1ccdff1cbdef1cadef0caddf0c9ddf0c8dcf0c7dcefc7dbefc6dbefc4daeec3daeec2d9eec1d9edbfd8edbed8ecbdd7ecbcd7ebbad6ebb9d6eab8d5eab7d4eab5d4e9b4d3e9b3d3e8b2d2e8b0d2e7afd1e7aed1e7add0e6abd0e6aacfe5a9cfe5a8cee4a6cee4a5cde3a4cce3a3cce3a1cbe2a0cbe29fcae19dcae19cc9e19ac8e099c7e097c6df95c5df94c4df92c4de91c3de8fc2de8dc1dd8cc0dd8abfdd89bedc87bddc85bcdc84bcdb82bbdb81badb7fb9da7db8da7cb7da7ab6d979b5d977b5d975b4d874b3d872b2d871b1d76fb0d76dafd76caed66aaed669add568acd566abd465aad464a9d363a8d361a7d260a7d25fa6d15da5d15ca4d05ba3d05aa2cf58a1cf57a0ce56a0ce549fcd539ecd529dcc519ccc4f9bcb4e9acb4d99ca4b98ca4a98c94997c94896c84695c84594c74493c74292c64191c64090c53f8fc53e8ec43d8dc43c8cc33b8bc23a8ac23989c13888c13787c03686c03585bf3484bf3383be3282be3181bd3080bd2f7fbc2e7ebc2d7dbb2c7cba2b7bba2a7ab92979b92777b82676b82575b72474b72373b62272b62171b52070b4206fb41f6eb31e6db21d6cb11c6bb01c6ab01b69af1a68ae1967ad1966ad1865ac1764ab1663aa1562a91561a91460a8135fa7125ea6125da6115ca5105ba40f5aa30e59a20e58a20d57a10c56a00b559f0a549e0a539e09529d08519c08509b084f99084e98084d96084c95084b93084a9108499008488e08478d08468b08458a084488084387084285084184084082083e81083d7f083c7d083b7c083a7a08397908387708377608367408357308347108337008326e08316d08306b');
const COOLWARM = table('3b4cc03c4ec23d50c33e51c53f53c64055c84257c94358cb445acc455cce465ecf485fd14961d24a63d34b64d54c66d64e68d84f69d9506bda516ddb536edd5470de5572df5673e05875e15977e35a78e45b7ae55d7ce65e7de75f7fe86180e96282ea6384eb6485ec6687ed6788ee688aef6a8bef6b8df06c8ff16e90f26f92f37093f37295f47396f57597f67699f6779af7799cf87a9df87b9ff97da0f97ea1fa80a3fa81a4fb82a6fb84a7fc85a8fc86a9fc88abfd89acfd8badfd8caffe8db0fe8fb1fe90b2fe92b4fe93b5fe94b6ff96b7ff97b8ff98b9ff9abbff9bbcff9dbdff9ebeff9fbfffa1c0ffa2c1ffa3c2fea5c3fea6c4fea7c5fea9c6fdaac7fdabc8fdadc9fdaec9fcafcafcb1cbfcb2ccfbb3cdfbb5cdfab6cefab7cff9b9d0f9bad0f8bbd1f8bcd2f7bed2f6bfd3f6c0d4f5c1d4f4c3d5f4c4d5f3c5d6f2c6d6f1c7d7f0c9d7f0cad8efcbd8eeccd9edcdd9eccedaebcfdaead1dae9d2dbe8d3dbe7d4dbe6d5dbe5d6dce4d7dce3d8dce2d9dce1dadce0dbdcdedcdddddddcdcdedcdbdfdbd9e0dbd8e1dad6e2dad5e3d9d3e4d9d2e5d8d1e6d7cfe7d7cee8d6cce9d5cbead5c9ead4c8ebd3c6ecd3c5edd2c3edd1c2eed0c0efcfbfefcebdf0cdbbf1cdbaf1ccb8f2cbb7f2cab5f2c9b4f3c8b2f3c7b1f4c6aff4c5adf5c4acf5c2aaf5c1a9f5c0a7f6bfa6f6bea4f6bda2f7bca1f7ba9ff7b99ef7b89cf7b79bf7b599f7b497f7b396f7b194f7b093f7af91f7ad90f7ac8ef7aa8cf7a98bf7a889f7a688f6a586f6a385f6a283f5a081f59f80f59d7ef59c7df49a7bf4987af39778f39577f39475f29274f29072f18f71f18d6ff08b6ef08a6cef886bee8669ee8468ed8366ec8165ec7f63eb7d62ea7b60e97a5fe9785de8765ce7745be67259e57058e46e56e36c55e36b54e26952e16751e0654fdf634ede614ddd5f4bdc5d4ada5a49d95847d85646d75445d65244d55042d44e41d24b40d1493fd0473dcf453ccd423bcc403acb3e38ca3b37c83836c73635c53334c43032c32e31c12b30c0282fbe242ebd1f2dbb1b2cba162bb8122ab70d28b50927b40426');

/** Colour tables. sequential: Blues; diverging (maps) and divergingLine (lines): coolwarm. */
export function palette() {
  return { sequential: BLUES, diverging: COOLWARM, divergingLine: COOLWARM };
}

/** Black or white, whichever is easier to read on entry t of a colour table. */
export function inkOn(lut, t) {
  const i = 3 * Math.round(255 * Math.min(1, Math.max(0, t)));
  return 0.299 * lut[i] + 0.587 * lut[i + 1] + 0.114 * lut[i + 2] > 150 ? '#000000' : '#ffffff';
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
