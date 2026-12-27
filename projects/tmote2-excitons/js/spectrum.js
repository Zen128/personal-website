// A spectral map A(ω; x) with a movable cut: the map on the left, the spectrum at the selected x on the right.
// Used for the two-body exciton spectra, the four-level model and the polaron spectra.
import { Frame, el, format, heatmap, onResize, onThemeChange, palette, pointerIn, scaleLegend, segmented, slider,
  stateFromAddress, token } from '../../../assets/js/viz.js';

const OMEGA_LABEL = ['Energy ', { i: 'ω' }, ' (meV)'];
const A_LABEL = [{ i: 'A' }, '(', { i: 'ω' }, ') (meV', { sup: '−1' }, ')'];
const stacked = window.matchMedia('(max-width: 720px)');
const THUMB = 8;            // half the width of a slider thumb, in px
const INK = '#1b1b1a';      // marks on the map, which has the paper's light colour table in both themes

/**
 * config:
 *   id            name used for links to a given view (?id.key=value)
 *   title, text   heading and one or two sentences (markup allowed)
 *   defaults      initial state; `x` is the position of the cut
 *   prepare(state) adjusts a state taken from the page address (optional)
 *   controls      [{ key, label, options: [{ value, label }], visible(state), onChange(state) }]
 *   sliders       [{ key, label, min, max, step, digits, unit }]
 *   presets       [{ label, values }]
 *   load(state)   -> map { data, columns, rows, y0, y1, vmax } (may be a promise)
 *   view(state)   -> { x: [from, to], y: [from, to] }
 *   axis(state)   -> { label (rich-text parts), name (the same quantity as markup, for the read-out), digits, unit }
 *   marks(state)  -> [{ x, y, text }]      labels on the map
 *   lines(state, map) -> [[[x, y], ...]]   thin curves on the map (e.g. energy levels)
 *   note          small print under the figure (markup allowed)
 */
export function spectrumPanel(rootNode, config) {
  const state = stateFromAddress(config.id, config.defaults);
  if (config.prepare) config.prepare(state);
  let map = null;
  let cursor = 0;          // index of the selected column
  let hover = null;        // energy under the pointer
  let request = 0;

  // ---------------------------------------------------------------- structure
  const controls = el('div', { class: 'viz-controls' });
  const controlNodes = (config.controls || []).map((control) => {
    const node = segmented(control.label, control.options, state[control.key], (value) => {
      state[control.key] = value;
      if (control.onChange) control.onChange(state);
      reload();
    });
    controls.append(node);
    return { control, node };
  });
  const sliderNodes = (config.sliders || []).map((item) => {
    const node = slider(item.label, { ...item, value: state[item.key] }, (value) => { state[item.key] = value; reload(); });
    controls.append(node);
    return { item, node };
  });
  if (config.presets) {
    const row = el('div', { class: 'presets' });
    for (const preset of config.presets) {
      row.append(el('button', { type: 'button', text: preset.label, onclick: () => {
        Object.assign(state, preset.values);
        for (const { item, node } of sliderNodes) node.set(state[item.key]);
        reload();
      } }));
    }
    controls.append(el('div', { class: 'control' }, el('span', { class: 'label', text: 'Presets' }), row));
  }

  const mapCanvas = el('canvas', { role: 'img', 'aria-label': config.title });
  const overlay = el('canvas', { class: 'interactive', 'aria-hidden': 'true', style: 'position:absolute;inset:0' });
  const mapBox = el('div', { style: 'position:relative' }, mapCanvas, overlay);
  const cutCanvas = el('canvas', { role: 'img', 'aria-label': 'Spectrum at the selected position' });
  const grid = el('div', { class: 'viz-grid' }, mapBox, el('div', {}, cutCanvas));
  const legend = scaleLegend('<i class="var">A</i>(<i class="var">ω</i>)', '0', '', (p) => p.sequential, (t) => Math.sqrt(t));
  const scan = el('input', { type: 'range', min: 0, max: 1, step: 1, value: 0 });
  const scanLabel = el('span');
  /** Slider position of a column and back: the slider runs in the direction of the map's x axis. */
  function scanValue(index) {
    const [x0, x1] = config.view(state).x;
    return x0 > x1 ? map.columns.length - 1 - index : index;
  }
  const scanRow = el('div', { class: 'scan-row' }, scanLabel, scan);
  const readout = el('div', { class: 'readout', 'aria-live': 'polite' });
  const body = el('div', { class: 'viz-body' }, grid, legend, scanRow, readout);
  if (config.note) body.append(el('p', { class: 'viz-note', html: config.note }));
  rootNode.append(
    el('div', { class: 'viz-head' }, el('h3', { html: config.title }), config.text ? el('p', { html: config.text }) : null),
    controls, body);

  // ---------------------------------------------------------------- frames
  const mapFrame = new Frame(mapCanvas, {
    height: (w) => Math.min(440, Math.max(250, w * 0.64)), margin: { l: 56, r: 12, t: 10, b: 42 }, x: [0, 1], y: [0, 1],
    yLabel: OMEGA_LABEL, yTicks: 6,
  });
  const cutFrame = new Frame(cutCanvas, { height: 300, x: [0, 1], y: [0, 1] });
  let overlayContext = null;

  function columnAt(x) {
    const c = map.columns;
    let best = 0;
    for (let i = 1; i < c.length; i++) if (Math.abs(c[i] - x) < Math.abs(c[best] - x)) best = i;
    return best;
  }

  function cutValues() {
    const values = new Float32Array(map.rows);
    const nx = map.columns.length;
    for (let r = 0; r < map.rows; r++) values[r] = map.data[r * nx + cursor];
    return values;
  }

  function omegaOf(row) { return map.y0 + (map.y1 - map.y0) * row / (map.rows - 1); }

  // ---------------------------------------------------------------- drawing
  function drawMap() {
    const view = config.view(state);
    mapFrame.x = view.x;
    mapFrame.y = view.y;
    mapFrame.options.xLabel = config.axis(state).label;
    mapFrame.resize();
    // the slider below spans the x axis of the map, so that its thumb sits under the cut
    scanRow.style.gridTemplateColumns = `${mapFrame.rect.x - THUMB}px ${mapFrame.rect.w + 2 * THUMB}px`;
    mapFrame.clear();
    const lut = palette().sequential;
    heatmap(mapFrame, map.data, { columns: map.columns, rows: map.rows, y0: map.y0, y1: map.y1, lut,
      tone: (value) => Math.sqrt(Math.max(0, value) / map.vmax) });   // as in the paper: PowerNorm(0.5)
    const c = mapFrame.context;
    mapFrame.clip(() => {
      for (const line of (config.lines ? config.lines(state, map) : [])) {
        c.strokeStyle = INK;
        c.globalAlpha = 0.45;
        c.lineWidth = 1;
        c.beginPath();
        line.forEach(([x, y], i) => (i ? c.lineTo(mapFrame.sx(x), mapFrame.sy(y)) : c.moveTo(mapFrame.sx(x), mapFrame.sy(y))));
        c.stroke();
        c.globalAlpha = 1;
      }
      for (const mark of (config.marks ? config.marks(state) : [])) {
        c.font = `12px ${token('--sans')}`;
        c.fillStyle = '#000000';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(mark.text, mapFrame.sx(mark.x), mapFrame.sy(mark.y));
      }
    });
    mapFrame.axes();
    overlayContext = mapFrame.match(overlay);
  }

  function drawCut() {
    const view = config.view(state);
    const values = cutValues();
    const side = !stacked.matches;
    const top = map.peak * 1.06;
    if (side) {
      Object.assign(cutFrame.options, { height: mapFrame.height, margin: { l: 16, r: 14, t: 10, b: 42 }, xLabel: A_LABEL, yLabel: null,
        yTickLabels: false, xTicks: 3, yTicks: 6 });
      cutFrame.x = [0, top];
      cutFrame.y = view.y;
    } else {
      Object.assign(cutFrame.options, { height: 190, margin: { l: 56, r: 6, t: 10, b: 42 }, xLabel: OMEGA_LABEL, yLabel: A_LABEL,
        yTickLabels: true, xTicks: 6, yTicks: 3 });
      cutFrame.x = view.y;
      cutFrame.y = [0, top];
    }
    cutFrame.resize();
    cutFrame.clear();
    const c = cutFrame.context;
    const point = (row) => (side ? [cutFrame.sx(values[row]), cutFrame.sy(omegaOf(row))] : [cutFrame.sx(omegaOf(row)), cutFrame.sy(values[row])]);
    const base = (row) => (side ? [cutFrame.sx(0), cutFrame.sy(omegaOf(row))] : [cutFrame.sx(omegaOf(row)), cutFrame.sy(0)]);
    // hairline grid along the energy axis, shared with the map
    c.strokeStyle = token('--grid');
    c.lineWidth = 1;
    c.beginPath();
    if (side) {
      for (let v = Math.ceil(Math.min(...view.y) / 10) * 10; v <= Math.max(...view.y); v += 10) {
        const y = Math.round(cutFrame.sy(v)) + 0.5;
        c.moveTo(cutFrame.rect.x, y); c.lineTo(cutFrame.rect.x + cutFrame.rect.w, y);
      }
    }
    c.stroke();
    cutFrame.clip(() => {
      c.beginPath();
      c.moveTo(...base(0));
      for (let r = 0; r < map.rows; r++) c.lineTo(...point(r));
      c.lineTo(...base(map.rows - 1));
      c.closePath();
      c.fillStyle = token('--series-1');
      c.globalAlpha = 0.12;
      c.fill();
      c.globalAlpha = 1;
      c.beginPath();
      for (let r = 0; r < map.rows; r++) { const [x, y] = point(r); if (r) c.lineTo(x, y); else c.moveTo(x, y); }
      c.strokeStyle = token('--series-1');
      c.lineWidth = 2;
      c.lineJoin = 'round';
      c.stroke();
      if (hover != null) {
        const row = Math.min(map.rows - 1, Math.max(0, Math.round((hover - map.y0) / (map.y1 - map.y0) * (map.rows - 1))));
        const [x, y] = point(row);
        c.strokeStyle = token('--text-3');
        c.lineWidth = 1;
        c.beginPath();
        if (side) { c.moveTo(cutFrame.rect.x, Math.round(y) + 0.5); c.lineTo(cutFrame.rect.x + cutFrame.rect.w, Math.round(y) + 0.5); }
        else { c.moveTo(Math.round(x) + 0.5, cutFrame.rect.y); c.lineTo(Math.round(x) + 0.5, cutFrame.rect.y + cutFrame.rect.h); }
        c.stroke();
        c.beginPath();
        c.arc(x, y, 5, 0, 2 * Math.PI);
        c.fillStyle = token('--surface');
        c.fill();
        c.beginPath();
        c.arc(x, y, 3.5, 0, 2 * Math.PI);
        c.fillStyle = token('--series-1');
        c.fill();
      }
    });
    cutFrame.axes();
  }

  function drawOverlay() {
    if (!overlayContext) return;
    const c = overlayContext;
    const r = mapFrame.rect;
    c.clearRect(0, 0, mapFrame.width, mapFrame.height);
    const x = Math.round(mapFrame.sx(map.columns[cursor])) + 0.5;
    c.strokeStyle = INK;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x, r.y); c.lineTo(x, r.y + r.h);
    c.stroke();
    c.fillStyle = token('--cursor');
    c.beginPath();
    c.moveTo(x - 5, r.y - 7); c.lineTo(x + 5, r.y - 7); c.lineTo(x, r.y); c.closePath();
    c.fill();
    if (hover != null) {
      const y = Math.round(mapFrame.sy(hover)) + 0.5;
      c.strokeStyle = 'rgba(27, 27, 26, 0.45)';
      c.beginPath();
      c.moveTo(r.x, y); c.lineTo(r.x + r.w, y);
      c.stroke();
    }
  }

  function showReadout() {
    const values = cutValues();
    const view = config.view(state);
    const lowY = Math.min(...view.y);
    const highY = Math.max(...view.y);
    let best = -1;
    for (let r = 0; r < map.rows; r++) {
      const w = omegaOf(r);
      if (w < lowY || w > highY) continue;
      if (best < 0 || values[r] > values[best]) best = r;
    }
    const axis = config.axis(state);
    const parts = [
      el('span', { html: `${axis.name} = <b>${format(map.columns[cursor], axis.digits)}</b>${axis.unit ? ' ' + axis.unit : ''}` }),
      el('span', { html: `strongest resonance at <i class="var">ω</i> = <b>${format(omegaOf(best), 1)}</b> meV` }),
    ];
    if (hover != null) {
      const row = Math.min(map.rows - 1, Math.max(0, Math.round((hover - map.y0) / (map.y1 - map.y0) * (map.rows - 1))));
      parts.push(el('span', { html: `at <i class="var">ω</i> = <b>${format(omegaOf(row), 1)}</b> meV: <i class="var">A</i> = <b>${format(values[row], 3)}</b> meV<sup>−1</sup>` }));
    }
    readout.replaceChildren(...parts);
  }

  function redraw() {
    if (!map) return;
    drawMap();
    drawCut();
    drawOverlay();
    showReadout();
  }

  function moveCursor(index) {
    cursor = Math.min(map.columns.length - 1, Math.max(0, index));
    state.x = map.columns[cursor];
    scan.value = scanValue(cursor);
    drawCut();
    drawOverlay();
    showReadout();
  }

  // ---------------------------------------------------------------- data
  async function reload() {
    for (const { control, node } of controlNodes) node.hidden = control.visible ? !control.visible(state) : false;
    const mine = ++request;
    body.style.opacity = map ? '0.55' : '1';
    let next;
    try {
      next = await config.load(state);
    } catch (error) {
      readout.textContent = 'The data for this figure could not be loaded.';
      body.style.opacity = '1';
      return;
    }
    if (mine !== request) return;
    let peak = 0;
    for (let i = 0; i < next.data.length; i++) if (next.data[i] > peak) peak = next.data[i];
    map = { ...next, peak };
    body.style.opacity = '1';
    scan.max = map.columns.length - 1;
    scanLabel.innerHTML = config.axis(state).name;
    scan.setAttribute('aria-label', `Position of the cut along ${config.axis(state).name.replace(/<[^>]+>/g, '')}`);
    cursor = columnAt(state.x);
    scan.value = scanValue(cursor);
    legend.lastElementChild.textContent = `${format(map.vmax, 2)} meV⁻¹ and above`;
    legend.paint();
    redraw();
  }

  // ---------------------------------------------------------------- interaction
  function track(event) {
    if (!map) return;
    const [px, py] = pointerIn(overlay, event);
    // Outside the map the cut still follows the pointer along x, so that a fast move across an edge ends at that edge.
    hover = mapFrame.inside(px, py) ? mapFrame.iy(py) : null;
    moveCursor(columnAt(mapFrame.ix(px)));
  }
  overlay.addEventListener('pointermove', track);
  overlay.addEventListener('pointerdown', track);
  overlay.addEventListener('pointerleave', (event) => { if (map) { hover = null; moveCursor(columnAt(mapFrame.ix(pointerIn(overlay, event)[0]))); } });
  scan.addEventListener('input', () => { if (map) moveCursor(scanValue(Number(scan.value))); });
  onResize(grid, redraw);
  onThemeChange(() => { legend.paint(); redraw(); });
  stacked.addEventListener('change', redraw);
  reload();
  return { state, reload };
}
