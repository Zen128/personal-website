// Edge states of a hard-wall strip of the four-state continuum model: the strip spectrum along the edge and the absorption
// under uniform illumination, for the voltages of the topology figure at which the bulk has a gap.
import { Frame, el, format, onResize, onThemeChange, pointerIn, slider, stateFromAddress, sweepSlider, token, tooltip,
  wheelSteps } from '../../../assets/js/viz.js';

const EDGE_THRESHOLD = 0.5;          // |P_left − P_right| above which a state counts as an edge state
const LOG_RANGE = [-5, -1];          // absorption axis, log10 of A in 1/meV
const SAMPLES = 480;

const kindOf = (polarization) => (polarization > EDGE_THRESHOLD ? 1 : polarization < -EDGE_THRESHOLD ? -1 : 0);   // +1 left, −1 right, 0 bulk
const colorOf = (kind) => (kind > 0 ? token('--series-1') : kind < 0 ? token('--series-2') : token('--text-3'));

async function fetchBuffer(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.arrayBuffer();
}

export async function edgePanel(rootNode, info, dataUrl) {
  const state = stateFromAddress('edge', { V: 66, eta: 0.2 });
  const voltages = info.V;
  state.V = Math.round(state.V);
  if (!voltages.includes(state.V)) state.V = 66;
  state.eta = Math.min(0.5, Math.max(0.1, state.eta));
  const [yLow, yHigh] = info.window;

  // Both tables hold all voltages: rows (k_x a_M / π, energy, left minus right edge weight) and (energy, f, edge flag).
  const [stripBuffer, absorptionBuffer] = await Promise.all([
    fetchBuffer(new URL(info.strip.file, dataUrl)), fetchBuffer(new URL(info.absorption.file, dataUrl))]);
  const stripRaw = new Uint16Array(stripBuffer);
  const stripAll = new Float32Array(stripRaw.length);
  for (let i = 0; i < stripRaw.length; i++) {
    const [low, high] = info.strip.ranges[i % 3];
    stripAll[i] = low + (high - low) * stripRaw[i] / 65535;
  }
  const absorptionAll = new Float32Array(absorptionBuffer);
  const cache = new Map();
  const frameOf = (V) => {
    if (!cache.has(V)) {
      const frame = info.frames[String(V)];
      const rows = (table, [first, count]) => ({ values: table.subarray(3 * first, 3 * (first + count)), count });
      const strip = rows(stripAll, frame.strip);
      cache.set(V, { strip, absorption: rows(absorptionAll, frame.absorption), links: linkEdgeStates(strip), chern: frame.chern, gap: frame.gap });
    }
    return cache.get(V);
  };
  let current = frameOf(state.V);

  // ---------------------------------------------------------------- structure
  const sweep = sweepSlider('Voltage <i class="var">V</i><sub>E</sub>',
    { min: voltages[0], max: voltages[voltages.length - 1], step: 1, value: state.V, digits: 0, unit: 'meV' }, (value) => setVoltage(value));
  const etaControl = slider('Linewidth <i class="var">η</i>', { min: 0.1, max: 0.5, step: 0.05, value: state.eta, digits: 2, unit: 'meV' },
    (value) => { state.eta = value; drawAbsorption(); });
  const stripCanvas = el('canvas', { class: 'interactive', role: 'img', 'aria-label': 'Energies of the strip states as a function of the momentum along the edge' });
  const absorptionCanvas = el('canvas', { class: 'interactive', role: 'img', 'aria-label': 'Absorption of the strip under uniform illumination' });
  const legend = el('div', { class: 'legend' },
    el('span', { html: '<span class="swatch" style="background:var(--series-1)"></span>left edge' }),
    el('span', { html: '<span class="swatch" style="background:var(--series-2)"></span>right edge' }),
    el('span', { html: '<span class="swatch" style="background:var(--text-3)"></span>bulk' }),
    el('span', { html: '<span class="swatch" style="background:var(--surface-2);box-shadow:0 0 0 1px var(--rule)"></span>bulk gap' }),
    el('span', { html: '<span class="key" style="border-color:var(--text)"></span>absorption' }),
    el('span', { html: '<span class="key" style="border-color:var(--text-2);border-top-style:dashed"></span>edge-state part' }));
  const readout = el('div', { class: 'readout' });
  rootNode.append(
    el('div', { class: 'viz-head' },
      el('h3', { text: 'Edge states of a strip' }),
      el('p', { html: `Strip of the same continuum model, ${info.width_cells} moiré periods wide and bounded by hard walls, at <i class="var">θ</i> = 3.0°. Left: energies of the strip states as a function of the momentum <i class="var">k</i><sub><i class="var">x</i></sub> along the edge (the <i class="var">x</i> direction). Right: absorption under uniform illumination, which probes <i class="var">k</i><sub><i class="var">x</i></sub> = 0. The scroll wheel over the left plot also changes the voltage.` })),
    el('div', { class: 'viz-body' }, el('div', { class: 'viz-grid controls' }, sweep.node, etaControl), legend,
      el('div', { class: 'viz-grid', style: 'margin-top:.6rem' }, stripCanvas, absorptionCanvas), readout,
      el('p', { class: 'viz-note', html: 'Energies are measured from the top of the bulk lowest band. A state counts as an edge state when its weight within two moiré periods of one wall exceeds that at the other wall by more than 0.5. The absorption is normalized so that the oscillator strength of all 1s exciton states adds up to one.' })));

  // ---------------------------------------------------------------- strip spectrum
  const plotHeight = () => Math.min(460, Math.max(330, stripCanvas.clientWidth * 0.75));      // the same for both plots: shared energy axis
  const kLabel = [{ i: 'k' }, { sub: 'x' }, { i: 'a' }, { sub: 'M' }];
  const stripFrame = new Frame(stripCanvas, {
    height: plotHeight, margin: { l: 52, r: 12, t: 10, b: 44 }, x: [-1, 1], y: [yLow, yHigh], yLabel: 'Energy (meV)', yTicks: 6, xLabel: kLabel,
    xMarks: [{ value: -1, label: ['−π'] }, { value: 0, label: ['0'] }, { value: 1, label: ['π'] }],
  });
  const absorptionFrame = new Frame(absorptionCanvas, {
    height: plotHeight, margin: { l: 16, r: 14, t: 10, b: 44 }, x: LOG_RANGE, y: [yLow, yHigh], yTicks: 6, yTickLabels: false,
    xLabel: ['Absorption (meV', { sup: '−1' }, ')'],
    xMarks: [-5, -4, -3, -2, -1].map((power) => ({ value: power, label: ['10', { sup: `−${-power}` }] })),
  });
  let hover = null;                 // index of the highlighted strip state
  let hoverEnergy = null;           // energy under the pointer in the absorption panel

  /** Join edge states at neighbouring momenta into branches (same edge, nearest in energy). */
  function linkEdgeStates(strip) {
    const columns = new Map();
    for (let i = 0; i < strip.count; i++) {
      const kind = kindOf(strip.values[3 * i + 2]);
      if (!kind) continue;
      const k = strip.values[3 * i];
      if (!columns.has(k)) columns.set(k, []);
      columns.get(k).push(i);
    }
    const momenta = [...columns.keys()].sort((a, b) => a - b);
    const step = momenta.length > 1 ? Math.min(...momenta.slice(1).map((k, j) => k - momenta[j])) : 1;
    const links = [];
    momenta.forEach((k, j) => {
      const next = momenta[j + 1];
      if (next == null || next - k > 1.5 * step) return;
      for (const a of columns.get(k)) {
        let best = null;
        for (const b of columns.get(next)) {
          if (kindOf(strip.values[3 * a + 2]) !== kindOf(strip.values[3 * b + 2])) continue;
          const distance = Math.abs(strip.values[3 * a + 1] - strip.values[3 * b + 1]);
          if (distance < 0.3 && (best == null || distance < best.distance)) best = { b, distance };
        }
        if (best) links.push([a, best.b]);
      }
    });
    return links;
  }

  function shadeGap(f) {
    if (current.gap <= 0) return;
    const c = f.context;
    f.clip(() => {
      c.fillStyle = token('--surface-2');
      c.fillRect(f.rect.x, f.sy(current.gap), f.rect.w, f.sy(0) - f.sy(current.gap));
    });
  }

  function drawStrip() {
    const f = stripFrame.resize();
    const c = f.context;
    const { strip, links } = current;
    f.clear();
    shadeGap(f);
    f.grid();
    f.clip(() => {
      c.fillStyle = token('--text-3');
      for (let i = 0; i < strip.count; i++) {
        if (kindOf(strip.values[3 * i + 2])) continue;
        c.fillRect(f.sx(strip.values[3 * i]) - 1, f.sy(strip.values[3 * i + 1]) - 1, 2, 2);
      }
      c.lineWidth = 2;
      c.lineCap = 'round';
      for (const [a, b] of links) {
        c.strokeStyle = colorOf(kindOf(strip.values[3 * a + 2]));
        c.beginPath();
        c.moveTo(f.sx(strip.values[3 * a]), f.sy(strip.values[3 * a + 1]));
        c.lineTo(f.sx(strip.values[3 * b]), f.sy(strip.values[3 * b + 1]));
        c.stroke();
      }
      for (let i = 0; i < strip.count; i++) {
        const kind = kindOf(strip.values[3 * i + 2]);
        if (!kind) continue;
        c.fillStyle = colorOf(kind);
        c.beginPath(); c.arc(f.sx(strip.values[3 * i]), f.sy(strip.values[3 * i + 1]), 1.6, 0, 2 * Math.PI); c.fill();
      }
      if (hover != null) {
        const x = f.sx(strip.values[3 * hover]);
        const y = f.sy(strip.values[3 * hover + 1]);
        c.beginPath(); c.arc(x, y, 6, 0, 2 * Math.PI); c.fillStyle = token('--surface'); c.fill();
        c.beginPath(); c.arc(x, y, 4, 0, 2 * Math.PI); c.fillStyle = colorOf(kindOf(strip.values[3 * hover + 2])); c.fill();
      }
    });
    f.axes();
  }

  // ---------------------------------------------------------------- absorption at k_x = 0
  const lorentzian = (delta) => state.eta / Math.PI / (delta * delta + state.eta * state.eta);
  function absorptionAt(energy, onlyState = null) {
    const { values, count } = current.absorption;
    if (onlyState != null) return values[3 * onlyState + 1] * lorentzian(energy - values[3 * onlyState]);
    let total = 0;
    for (let j = 0; j < count; j++) total += values[3 * j + 1] * lorentzian(energy - values[3 * j]);
    return total;
  }

  function drawAbsorption() {
    const stacked = absorptionCanvas.getBoundingClientRect().left < stripCanvas.getBoundingClientRect().right - 1;
    absorptionFrame.options.margin.l = stacked ? 52 : 16;
    absorptionFrame.options.yTickLabels = stacked;
    absorptionFrame.options.yLabel = stacked ? 'Energy (meV)' : null;
    const f = absorptionFrame.resize();
    const c = f.context;
    f.clear();
    shadeGap(f);
    f.grid();
    const trace = (value, color, dashed) => {
      c.beginPath();
      for (let i = 0; i < SAMPLES; i++) {
        const energy = yLow + (yHigh - yLow) * i / (SAMPLES - 1);
        const x = f.sx(Math.max(LOG_RANGE[0] - 1, Math.log10(Math.max(1e-12, value(energy)))));
        if (i) c.lineTo(x, f.sy(energy)); else c.moveTo(x, f.sy(energy));
      }
      c.strokeStyle = color;
      c.lineWidth = dashed ? 1.5 : 2;
      c.lineJoin = 'round';
      c.setLineDash(dashed ? [5, 4] : []);
      c.stroke();
      c.setLineDash([]);
    };
    f.clip(() => {
      const { values, count } = current.absorption;
      for (let j = 0; j < count; j++) {
        if (values[3 * j + 2] !== 0) trace((energy) => absorptionAt(energy, j), colorOf(values[3 * j + 2]), true);
      }
      trace((energy) => absorptionAt(energy), token('--text'), false);
      if (hoverEnergy != null) {
        const y = Math.round(f.sy(hoverEnergy)) + 0.5;
        c.strokeStyle = token('--cursor');
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(f.rect.x, y); c.lineTo(f.rect.x + f.rect.w, y);
        c.stroke();
      }
    });
    f.axes();
  }

  // ---------------------------------------------------------------- pointer
  stripCanvas.addEventListener('pointermove', (event) => {
    const [px, py] = pointerIn(stripCanvas, event);
    const { strip } = current;
    let best = null;
    for (let i = 0; i < strip.count; i++) {
      const dx = stripFrame.sx(strip.values[3 * i]) - px;
      const dy = stripFrame.sy(strip.values[3 * i + 1]) - py;
      const distance = dx * dx + dy * dy - (kindOf(strip.values[3 * i + 2]) ? 30 : 0);      // edge states are easier to pick
      if (best == null || distance < best.distance) best = { i, distance };
    }
    if (!stripFrame.inside(px, py) || best == null || best.distance > 196) { hover = null; tooltip.hide(); drawStrip(); return; }
    hover = best.i;
    drawStrip();
    const polarization = strip.values[3 * hover + 2];
    const kind = kindOf(polarization);
    tooltip.show(event.clientX, event.clientY, [
      ['meV above the lowest band', format(strip.values[3 * hover + 1], 2)],
      ['k_x a_M / π', format(strip.values[3 * hover], 2)],
      ['left minus right edge weight', format(polarization, 2)],
    ], kind > 0 ? 'Left edge state' : kind < 0 ? 'Right edge state' : 'Bulk state');
  });
  stripCanvas.addEventListener('pointerleave', () => { hover = null; tooltip.hide(); drawStrip(); });

  absorptionCanvas.addEventListener('pointermove', (event) => {
    const [px, py] = pointerIn(absorptionCanvas, event);
    if (!absorptionFrame.inside(px, py)) { hoverEnergy = null; tooltip.hide(); drawAbsorption(); return; }
    hoverEnergy = absorptionFrame.iy(py);
    drawAbsorption();
    tooltip.show(event.clientX, event.clientY, [['absorption (1/meV)', absorptionAt(hoverEnergy).toExponential(1).replace('-', '−')]],
      `${format(hoverEnergy, 2)} meV above the lowest band`);
  });
  absorptionCanvas.addEventListener('pointerleave', () => { hoverEnergy = null; tooltip.hide(); drawAbsorption(); });

  // ---------------------------------------------------------------- state
  function showReadout() {
    const { values, count } = current.absorption;
    const inGap = [];
    for (let j = 0; j < count; j++) {
      if (values[3 * j + 2] !== 0) inGap.push(`${values[3 * j + 2] > 0 ? 'left' : 'right'} at <b>${format(values[3 * j], 2)}</b> meV`);
    }
    readout.replaceChildren(
      el('span', { html: `<i class="var">C</i><sub>0</sub> = <b>${format(current.chern, 0)}</b> (${current.chern === 0 ? 'trivial' : 'topological'})` }),
      el('span', { html: current.gap > 0 ? `bulk gap <b>${format(current.gap, 2)}</b> meV` : 'no bulk gap: the bands overlap in energy' }),
      el('span', { html: `edge states in the gap at <i class="var">k</i><sub><i class="var">x</i></sub> = 0: ${inGap.length ? inGap.join(', ') : 'none'}` }));
  }

  function redraw() {
    showReadout();
    drawStrip();
    drawAbsorption();
  }

  function setVoltage(value) {
    const next = Math.min(voltages[voltages.length - 1], Math.max(voltages[0], Math.round(value)));
    if (next === state.V || !voltages.includes(next)) return;
    state.V = next;
    sweep.set(next);
    hover = null;
    tooltip.hide();
    current = frameOf(next);
    redraw();
  }
  wheelSteps(stripCanvas, {
    atEnd: (direction) => state.V === (direction > 0 ? voltages[voltages.length - 1] : voltages[0]),
    step: (direction) => { sweep.stop(); setVoltage(state.V + direction); },
  });

  sweep.set(state.V);
  onResize(rootNode, redraw);
  onThemeChange(redraw);
}
