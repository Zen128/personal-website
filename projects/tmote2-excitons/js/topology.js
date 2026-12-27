// The lowest exciton band of the four-state continuum model at θ = 3.0° as a function of the voltage:
// maps over the moiré Brillouin zone, the lowest bands along a k path, bandwidth and gap, and the phase diagram in the
// plane of twist angle and voltage.
import { Frame, el, fetchU16, format, inkOn, lutColor, onResize, onThemeChange, palette, pointerIn, richText, scaleLegend, slider,
  stateFromAddress, token, tooltip } from '../../../assets/js/viz.js';

const SQRT3 = Math.sqrt(3);
const CURVATURE_LIMIT = 4;
const PLAY = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1h2.2v8H2zM5.8 1H8v8H5.8z" fill="currentColor"/></svg>';

export async function topologyPanel(rootNode, info, dataUrl) {
  const state = stateFromAddress('topology', { V: 66 });
  const N = info.N;
  const voltages = info.V;
  const linear = (item) => (q) => item.min + (item.max - item.min) * q / 65535;
  const [curvature, weight, energy, phaseBuffer, coarseWidth, coarseGap, bandEnergy, bandWeight] = await Promise.all([
    fetchU16(new URL(info.curvature.file, dataUrl), linear(info.curvature)),
    fetchU16(new URL(info.weight_bt.file, dataUrl), linear(info.weight_bt)),
    fetchU16(new URL(info.energy.file, dataUrl), linear(info.energy)),
    fetch(new URL(info.phase.chern.file, dataUrl)).then((response) => response.arrayBuffer()),
    fetchU16(new URL(info.phase.coarse.bandwidth.file, dataUrl), linear(info.phase.coarse.bandwidth)),
    fetchU16(new URL(info.phase.coarse.gap_global.file, dataUrl), linear(info.phase.coarse.gap_global)),
    fetchU16(new URL(info.bands.energy.file, dataUrl), linear(info.bands.energy)),
    fetchU16(new URL(info.bands.weight_bt.file, dataUrl), linear(info.bands.weight_bt)),
  ]);
  const phase = new Int8Array(phaseBuffer);
  const [thetaFrom, thetaTo, thetaCount] = info.phase.chern.theta;
  const [phaseVFrom, phaseVTo, phaseVCount] = info.phase.chern.V;
  const index = () => Math.min(voltages.length - 1, Math.max(0, voltages.indexOf(Math.round(state.V))));

  // ---------------------------------------------------------------- structure
  const playButton = el('button', { class: 'play', type: 'button', 'aria-label': 'Sweep the voltage', html: PLAY });
  const voltageSlider = slider('Voltage <i class="var">V</i><sub>E</sub>',
    { min: voltages[0], max: voltages[voltages.length - 1], step: 1, value: state.V, digits: 0, unit: 'meV' }, (value) => setVoltage(value));
  const controls = el('div', { class: 'topo-controls' }, playButton, voltageSlider);

  const tile = (labelHtml) => {
    const value = el('div', { class: 'value' });
    const note = el('div', { class: 'note' });
    return { node: el('div', { class: 'tile' }, el('div', { class: 'label', html: labelHtml }), value, note), value, note };
  };
  const tiles = {
    chern: tile('Chern number <i class="var">C</i><sub>0</sub>'),
    width: tile('Bandwidth <i class="var">W</i><sub>0</sub>'),
    gap: tile('Global gap <i class="var">Δ</i><sub>glob</sub>'),
  };

  const mapSpecs = [
    { key: 'weight', title: '<span class="ket">|bt⟩</span> weight', name: '|bt⟩ weight', data: weight, shift: 0, digits: 2,
      legend: scaleLegend('', '0', '1', (p) => p.diverging), pick: (p) => p.diverging, tone: (v) => v },
    { key: 'curvature', title: 'Berry curvature <i class="var">Ω</i><sub>0</sub>', name: 'Ω₀ A_MBZ/2π', data: curvature, shift: 0.5, digits: 2,
      legend: scaleLegend('', `−${CURVATURE_LIMIT}`, `${CURVATURE_LIMIT}`, (p) => p.diverging), pick: (p) => p.diverging,
      tone: (v) => 0.5 + v / (2 * CURVATURE_LIMIT) },
    { key: 'energy', title: 'Energy above the minimum', name: 'meV above the band minimum', data: energy, shift: 0, digits: 2,
      legend: scaleLegend('', '0', '', (p) => p.sequential), pick: (p) => p.sequential, tone: null },
  ];
  for (const spec of mapSpecs) {
    spec.canvas = el('canvas', { class: 'interactive', role: 'img', 'aria-label': `${spec.name} of the lowest band over the moiré Brillouin zone` });
    spec.node = el('div', { class: 'map' }, el('h4', { html: spec.title }), spec.canvas, spec.legend);
  }
  const bandsCanvas = el('canvas', { class: 'interactive', role: 'img', 'aria-label': 'The lowest exciton bands along a path through the moiré Brillouin zone' });
  const bandsLegend = scaleLegend('<span class="ket">|bt⟩</span> weight', '0', '1', (p) => p.divergingLine);
  const lineCanvas = el('canvas', { class: 'interactive', role: 'img', 'aria-label': 'Bandwidth and global gap as a function of the voltage' });
  const phaseCanvas = el('canvas', { class: 'interactive', role: 'img', 'aria-label': 'Chern number of the lowest band as a function of twist angle and voltage' });
  const lineLegend = el('div', { class: 'legend' },
    el('span', { html: '<span class="key" style="border-color:var(--series-1)"></span><i class="var">W</i><sub>0</sub>' }),
    el('span', { html: '<span class="key" style="border-color:var(--series-2)"></span><i class="var">Δ</i><sub>glob</sub>' }),
    el('span', { html: '<span class="swatch" style="background:var(--accent-soft)"></span><i class="var">C</i><sub>0</sub> = 1' }));
  const phaseLegend = el('div', { class: 'legend' });
  const phaseTones = { '-1': 0.25, 0: 0.5, 1: 0.75, 2: 1 };   // five levels of coolwarm, as in the paper
  const UNRESOLVED = [211, 211, 211];
  const INK = '#1b1b1a';      // marks on the phase diagram, in both themes

  const left = el('div', {}, controls, el('div', { class: 'tiles' }, tiles.chern.node, tiles.width.node, tiles.gap.node),
    el('p', { class: 'subhead', text: 'The lowest exciton bands' }), bandsLegend, bandsCanvas,
    el('p', { class: 'viz-note', html: 'Bands along the path <i class="var">κ</i><sub>b</sub>′–<i class="var">γ</i>–<i class="var">κ</i><sub>t</sub>–<i class="var">κ</i><sub>b</sub>–<i class="var">κ</i><sub>b</sub>′, with the energy measured from the minimum of the lowest band.' }),
    el('div', { class: 'maps', style: 'margin-top:1.4rem' }, ...mapSpecs.map((spec) => spec.node)),
    el('p', { class: 'viz-note', html: 'Maps of the lowest band over the moiré Brillouin zone. The Berry curvature is in units of 2π/<i class="var">A</i><sub>MBZ</sub>, so that its average is <i class="var">C</i><sub>0</sub>; values beyond ±4 are shown at the end of the scale.' }));
  const phaseNote = el('p', { class: 'viz-note', html: 'Click or drag in either plot to set the voltage. The maps are shown along the dashed line, <i class="var">θ</i> = 3.0°.' });
  const right = el('div', {},
    el('p', { class: 'subhead', html: 'Bandwidth and global gap at <i class="var">θ</i> = 3.0°' }), lineLegend, lineCanvas,
    el('p', { class: 'subhead', style: 'margin-top:1.2rem', html: 'Chern number <i class="var">C</i><sub>0</sub> of the lowest band' }), phaseLegend, phaseCanvas,
    phaseNote);
  rootNode.append(
    el('div', { class: 'viz-head' },
      el('h3', { html: 'The lowest exciton band across the <span class="ket">|bb⟩</span>–<span class="ket">|bt⟩</span> resonance' }),
      el('p', { html: 'Four-state exciton continuum model at <i class="var">θ</i> = 3.0° with a strain-induced splitting <i class="var">S</i> = 4 meV and a valley Zeeman splitting of 4 meV. Move the voltage through the window 54–70 meV to see the band become flat and topological. The scroll wheel over the band plot also changes the voltage.' })),
    el('div', { class: 'viz-body' }, el('div', { class: 'topo-grid' }, left, right)));

  // ---------------------------------------------------------------- Brillouin-zone maps
  const [b1, b2] = info.B;
  const det = b1[0] * b2[1] - b2[0] * b1[1];
  const qNorm = Math.hypot(b1[0], b1[1]) / SQRT3;

  function sample(spec, kx, ky) {
    const f1 = (kx * b2[1] - b2[0] * ky) / det;
    const f2 = (b1[0] * ky - kx * b1[1]) / det;
    const u = (f1 + 0.5) * N - spec.shift;
    const v = (f2 + 0.5) * N - spec.shift;
    const i0 = Math.floor(u);
    const j0 = Math.floor(v);
    const fu = u - i0;
    const fv = v - j0;
    const wrap = (i) => ((i % N) + N) % N;
    const base = index() * N * N;
    const at = (i, j) => spec.data[base + wrap(i) * N + wrap(j)];
    return (at(i0, j0) * (1 - fu) + at(i0 + 1, j0) * fu) * (1 - fv) + (at(i0, j0 + 1) * (1 - fu) + at(i0 + 1, j0 + 1) * fu) * fv;
  }

  function geometry(canvas) {
    const width = Math.max(100, Math.floor(canvas.clientWidth));
    const R = (width - 46) / SQRT3;
    const height = Math.round(2 * R + 30);
    return { width, height, R, cx: width / 2, cy: R + 6 };
  }

  function insideHexagon(x, y, R) {
    return Math.abs(x) <= SQRT3 / 2 * R && Math.abs(x) / SQRT3 + Math.abs(y) <= R;
  }

  function drawMap(spec) {
    const g = geometry(spec.canvas);
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    spec.canvas.width = Math.round(g.width * ratio);
    spec.canvas.height = Math.round(g.height * ratio);
    spec.canvas.style.height = `${g.height}px`;
    const c = spec.canvas.getContext('2d');
    const lut = spec.pick(palette());
    const tone = spec.tone || ((v) => v / Math.max(1e-9, info.bandwidth[index()]));
    const x0 = Math.floor((g.cx - SQRT3 / 2 * g.R) * ratio);
    const y0 = Math.floor((g.cy - g.R) * ratio);
    const W = Math.ceil(SQRT3 * g.R * ratio) + 2;
    const H = Math.ceil(2 * g.R * ratio) + 2;
    const image = c.createImageData(W, H);
    for (let py = 0; py < H; py++) {
      const y = g.cy - (y0 + py + 0.5) / ratio;
      for (let px = 0; px < W; px++) {
        const x = (x0 + px + 0.5) / ratio - g.cx;
        if (!insideHexagon(x, y, g.R)) continue;
        const k = 3 * Math.round(255 * Math.min(1, Math.max(0, tone(sample(spec, x / g.R * qNorm, y / g.R * qNorm)))));
        const o = 4 * (py * W + px);
        image.data[o] = lut[k]; image.data[o + 1] = lut[k + 1]; image.data[o + 2] = lut[k + 2]; image.data[o + 3] = 255;
      }
    }
    c.putImageData(image, x0, y0);
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.beginPath();
    for (let j = 0; j < 6; j++) {
      const angle = (30 + 60 * j) * Math.PI / 180;
      const x = g.cx + g.R * Math.cos(angle);
      const y = g.cy - g.R * Math.sin(angle);
      if (j) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.closePath();
    c.strokeStyle = token('--text-3');
    c.lineWidth = 1.5;
    c.stroke();
    const ink = token('--text-2');
    const centre = inkOn(lut, tone(sample(spec, 0, 0)));
    c.fillStyle = centre;
    c.beginPath();
    c.arc(g.cx, g.cy, 2, 0, 2 * Math.PI);
    c.fill();
    const label = (parts, angle, distance, dy = 4) => richText(c, parts, g.cx + distance * Math.cos(angle * Math.PI / 180),
      g.cy - distance * Math.sin(angle * Math.PI / 180) + dy, { align: 'center', size: 12, color: ink });
    richText(c, [{ i: 'γ' }], g.cx, g.cy + 15, { align: 'center', size: 12, color: centre });
    label([{ i: 'κ' }, { sub: 't' }], 150, g.R + 13);
    label([{ i: 'κ' }, { sub: 'b' }], 210, g.R + 13);
    label([{ i: 'κ' }, { sub: 'b' }, '′'], 330, g.R + 13);
    spec.geometry = g;
  }

  for (const spec of mapSpecs) {
    spec.canvas.addEventListener('pointermove', (event) => {
      const g = spec.geometry;
      if (!g) return;
      const [px, py] = pointerIn(spec.canvas, event);
      const x = px - g.cx;
      const y = g.cy - py;
      if (!insideHexagon(x, y, g.R)) { tooltip.hide(); return; }
      tooltip.show(event.clientX, event.clientY, [[spec.name, format(sample(spec, x / g.R * qNorm, y / g.R * qNorm), spec.digits)]]);
    });
    spec.canvas.addEventListener('pointerleave', () => tooltip.hide());
  }

  // ---------------------------------------------------------------- bands along the k path
  const bandCount = info.bands.count;
  const pointCount = info.bands.points;
  const bandAt = (data, band, k) => data[(index() * bandCount + band) * pointCount + k];
  const pathLabels = { gamma: [{ i: 'γ' }], kappa_t: [{ i: 'κ' }, { sub: 't' }], kappa_b: [{ i: 'κ' }, { sub: 'b' }], kappa_b_prime: [{ i: 'κ' }, { sub: 'b' }, '′'] };
  const bandsFrame = new Frame(bandsCanvas, {
    height: (w) => Math.min(300, Math.max(210, w * 0.5)), margin: { l: 52, r: 14, t: 10, b: 30 },
    x: [0, pointCount - 1], y: info.bands.window, yLabel: 'Energy (meV)', yTicks: 6,
    xMarks: info.bands.x_positions.map((value, i) => ({ value, label: pathLabels[info.bands.labels[i]] })),
  });
  let bandHover = null;

  function drawBands() {
    const f = bandsFrame.resize();
    const c = f.context;
    f.clear();
    f.grid();
    c.strokeStyle = token('--grid');
    c.lineWidth = 1;
    c.beginPath();
    for (const value of info.bands.x_positions.slice(1, -1)) {
      const x = Math.round(f.sx(value)) + 0.5;
      c.moveTo(x, f.rect.y); c.lineTo(x, f.rect.y + f.rect.h);
    }
    c.stroke();
    const lut = palette().divergingLine;
    f.clip(() => {
      c.lineWidth = 2;
      c.lineCap = 'round';
      for (let band = bandCount - 1; band >= 0; band--) {
        for (let k = 0; k < pointCount - 1; k++) {
          c.strokeStyle = lutColor(lut, (bandAt(bandWeight, band, k) + bandAt(bandWeight, band, k + 1)) / 2);
          c.beginPath();
          c.moveTo(f.sx(k), f.sy(bandAt(bandEnergy, band, k)));
          c.lineTo(f.sx(k + 1), f.sy(bandAt(bandEnergy, band, k + 1)));
          c.stroke();
        }
      }
      if (bandHover) {
        const x = Math.round(f.sx(bandHover.k)) + 0.5;
        c.strokeStyle = token('--cursor');
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x, f.rect.y); c.lineTo(x, f.rect.y + f.rect.h);
        c.stroke();
        const y = f.sy(bandAt(bandEnergy, bandHover.band, bandHover.k));
        c.beginPath(); c.arc(f.sx(bandHover.k), y, 6, 0, 2 * Math.PI); c.fillStyle = token('--surface'); c.fill();
        c.beginPath(); c.arc(f.sx(bandHover.k), y, 4, 0, 2 * Math.PI);
        c.fillStyle = lutColor(lut, bandAt(bandWeight, bandHover.band, bandHover.k)); c.fill();
      }
    });
    f.axes();
  }

  bandsCanvas.addEventListener('pointermove', (event) => {
    const [px, py] = pointerIn(bandsCanvas, event);
    if (!bandsFrame.inside(px, py)) { bandHover = null; tooltip.hide(); drawBands(); return; }
    const k = Math.min(pointCount - 1, Math.max(0, Math.round(bandsFrame.ix(px))));
    const target = bandsFrame.iy(py);
    let band = 0;
    for (let b = 1; b < bandCount; b++) {
      if (Math.abs(bandAt(bandEnergy, b, k) - target) < Math.abs(bandAt(bandEnergy, band, k) - target)) band = b;
    }
    bandHover = { k, band };
    drawBands();
    tooltip.show(event.clientX, event.clientY, [
      ['meV above the minimum', format(bandAt(bandEnergy, band, k), 2)], ['|bt⟩ weight', format(bandAt(bandWeight, band, k), 2)],
    ], band === 0 ? 'Lowest band' : `Band ${band + 1}`);
  });
  bandsCanvas.addEventListener('pointerleave', () => { bandHover = null; tooltip.hide(); drawBands(); });

  // ---------------------------------------------------------------- bandwidth and gap
  const low = Math.min(...info.gap_global, 0);
  const high = Math.max(...info.bandwidth);
  const lineFrame = new Frame(lineCanvas, {
    height: (w) => Math.min(260, Math.max(190, w * 0.5)), margin: { l: 52, r: 12, t: 10, b: 42 },
    x: [voltages[0], voltages[voltages.length - 1]], y: [Math.floor(low - 0.5), Math.ceil(high + 0.5)],
    xLabel: ['Voltage ', { i: 'V' }, { sub: 'E' }, ' (meV)'], yLabel: 'Energy (meV)', xTicks: 5, yTicks: 5,
  });
  let lineHover = null;

  function drawLines() {
    const f = lineFrame.resize();
    const c = f.context;
    f.clear();
    f.clip(() => {
      c.fillStyle = token('--accent-soft');
      let start = null;
      voltages.forEach((V, i) => {
        const inside = info.chern[i] === 1;
        if (inside && start == null) start = V;
        if ((!inside || i === voltages.length - 1) && start != null) {
          const end = inside ? V : voltages[i - 1];
          c.fillRect(f.sx(start - 0.5), f.rect.y, f.sx(end + 0.5) - f.sx(start - 0.5), f.rect.h);
          start = null;
        }
      });
    });
    f.grid();
    c.strokeStyle = token('--text-3');
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(f.rect.x, Math.round(f.sy(0)) + 0.5); c.lineTo(f.rect.x + f.rect.w, Math.round(f.sy(0)) + 0.5);
    c.stroke();
    const series = [[info.bandwidth, token('--series-1')], [info.gap_global, token('--series-2')]];
    f.clip(() => {
      for (const [values, color] of series) {
        c.beginPath();
        values.forEach((v, i) => (i ? c.lineTo(f.sx(voltages[i]), f.sy(v)) : c.moveTo(f.sx(voltages[i]), f.sy(v))));
        c.strokeStyle = color;
        c.lineWidth = 2;
        c.lineJoin = 'round';
        c.stroke();
      }
      const mark = (i, strong) => {
        const x = Math.round(f.sx(voltages[i])) + 0.5;
        c.strokeStyle = strong ? token('--cursor') : token('--text-3');
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x, f.rect.y); c.lineTo(x, f.rect.y + f.rect.h);
        c.stroke();
      };
      if (lineHover != null && lineHover !== index()) mark(lineHover, false);
      mark(index(), true);
    });
    const dots = (i) => {                    // drawn outside the clip, so that they stay whole at the ends of the range
      for (const [values, color] of series) {
        c.beginPath(); c.arc(f.sx(voltages[i]), f.sy(values[i]), 6, 0, 2 * Math.PI); c.fillStyle = token('--surface'); c.fill();
        c.beginPath(); c.arc(f.sx(voltages[i]), f.sy(values[i]), 4, 0, 2 * Math.PI); c.fillStyle = color; c.fill();
      }
    };
    if (lineHover != null && lineHover !== index()) dots(lineHover);
    dots(index());
    f.axes();
  }

  function lineIndexAt(event) {
    const [px] = pointerIn(lineCanvas, event);
    const V = Math.round(lineFrame.ix(px));
    return Math.min(voltages.length - 1, Math.max(0, V - voltages[0]));
  }
  lineCanvas.addEventListener('pointermove', (event) => {
    lineHover = lineIndexAt(event);
    if (event.buttons) setVoltage(voltages[lineHover]); else drawLines();
    tooltip.show(event.clientX, event.clientY, [
      ['W₀ (meV)', format(info.bandwidth[lineHover], 2)], ['Δ_glob (meV)', format(info.gap_global[lineHover], 2)],
      ['C₀', info.chern[lineHover] == null ? 'not resolved' : format(info.chern[lineHover], 0)],
    ], `V_E = ${voltages[lineHover]} meV`);
  });
  lineCanvas.addEventListener('pointerdown', (event) => setVoltage(voltages[lineIndexAt(event)]));
  lineCanvas.addEventListener('pointerleave', () => { lineHover = null; tooltip.hide(); drawLines(); });

  // ---------------------------------------------------------------- phase diagram
  // Side by side with the left column, the phase diagram grows along the voltage axis until both columns end together.
  function phaseHeight(width) {
    const base = Math.min(300, Math.max(210, width * 0.58));
    const leftBox = left.getBoundingClientRect();
    const rightBox = right.getBoundingClientRect();
    if (rightBox.left < leftBox.right) return base;             // stacked layout
    const below = phaseNote.offsetHeight + parseFloat(getComputedStyle(phaseNote).marginTop || 0);
    const available = leftBox.bottom - phaseCanvas.getBoundingClientRect().top - below - 2;
    return Math.max(base, Math.min(640, available));
  }
  const phaseFrame = new Frame(phaseCanvas, {
    height: phaseHeight, margin: { l: 52, r: 12, t: 10, b: 42 },
    x: [thetaFrom, thetaTo], y: [phaseVFrom, phaseVTo],
    xLabel: ['Twist angle ', { i: 'θ' }, ' (°)'], yLabel: ['Voltage ', { i: 'V' }, { sub: 'E' }, ' (meV)'], xTicks: 4, yTicks: 5,
  });

  function phaseCell(theta, V) {
    const i = Math.round((theta - thetaFrom) / (thetaTo - thetaFrom) * (thetaCount - 1));
    const j = Math.round((V - phaseVFrom) / (phaseVTo - phaseVFrom) * (phaseVCount - 1));
    if (i < 0 || i >= thetaCount || j < 0 || j >= phaseVCount) return null;
    const value = phase[i * phaseVCount + j];
    return value === info.phase.chern.unresolved ? null : value;
  }

  function drawPhase() {
    const f = phaseFrame.resize();
    const c = f.context;
    f.clear();
    const lut = palette().diverging;
    const ratio = f.ratio;
    const W = Math.round(f.rect.w * ratio);
    const H = Math.round(f.rect.h * ratio);
    const image = c.createImageData(W, H);
    for (let py = 0; py < H; py++) {
      const V = f.iy(f.rect.y + (py + 0.5) / ratio);
      for (let px = 0; px < W; px++) {
        const value = phaseCell(f.ix(f.rect.x + (px + 0.5) / ratio), V);
        const o = 4 * (py * W + px);
        if (value == null) image.data.set(UNRESOLVED, o);
        else { const k = 3 * Math.round(255 * phaseTones[value]); image.data[o] = lut[k]; image.data[o + 1] = lut[k + 1]; image.data[o + 2] = lut[k + 2]; }
        image.data[o + 3] = 255;
      }
    }
    c.putImageData(image, Math.round(f.rect.x * ratio), Math.round(f.rect.y * ratio));
    f.clip(() => {
      const x = f.sx(info.theta);
      c.setLineDash([6, 4]);
      c.strokeStyle = INK;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x, f.rect.y); c.lineTo(x, f.rect.y + f.rect.h);
      c.stroke();
      c.setLineDash([]);
    });
    f.axes();
    const x = f.sx(info.theta);              // marker last and unclipped, so that it stays whole at 40 and 80 meV
    const y = f.sy(state.V);
    c.beginPath(); c.arc(x, y, 7, 0, 2 * Math.PI); c.fillStyle = '#ffffff'; c.fill();
    c.beginPath(); c.arc(x, y, 4.5, 0, 2 * Math.PI); c.fillStyle = INK; c.fill();
  }

  function paintPhaseLegend() {
    const lut = palette().diverging;
    phaseLegend.replaceChildren(...[-1, 0, 1, 2].map((value) => el('span', {},
      el('span', { class: 'swatch', style: `background:${lutColor(lut, phaseTones[value])}` }), format(value, 0))));
  }

  phaseCanvas.addEventListener('pointermove', (event) => {
    const [px, py] = pointerIn(phaseCanvas, event);
    if (!phaseFrame.inside(px, py)) { tooltip.hide(); return; }
    const theta = phaseFrame.ix(px);
    const V = phaseFrame.iy(py);
    if (event.buttons) setVoltage(V);
    const coarse = info.phase.coarse;
    let it = 0;
    coarse.theta.forEach((t, i) => { if (Math.abs(t - theta) < Math.abs(coarse.theta[it] - theta)) it = i; });
    const iv = Math.min(coarse.V.length - 1, Math.max(0, Math.round(V) - coarse.V[0]));
    const value = phaseCell(theta, V);
    tooltip.show(event.clientX, event.clientY, [
      ['C₀', value == null ? 'not resolved' : format(value, 0)],
      ['W₀ (meV)', format(coarseWidth[it * coarse.V.length + iv], 2)],
      ['Δ_glob (meV)', format(coarseGap[it * coarse.V.length + iv], 2)],
    ], `θ = ${format(theta, 2)}°, V_E = ${format(V, 1)} meV`);
  });
  phaseCanvas.addEventListener('pointerdown', (event) => {
    const [px, py] = pointerIn(phaseCanvas, event);
    if (phaseFrame.inside(px, py)) setVoltage(phaseFrame.iy(py));
  });
  phaseCanvas.addEventListener('pointerleave', () => tooltip.hide());

  // ---------------------------------------------------------------- state
  function showTiles() {
    const i = index();
    const C = info.chern[i];
    const W = info.bandwidth[i];
    const gap = info.gap_global[i];
    tiles.chern.value.textContent = C == null ? '–' : format(C, 0);
    tiles.chern.note.textContent = C == null ? 'gap closing, not resolved' : C === 0 ? 'trivial' : 'topological';
    tiles.width.value.innerHTML = `${format(W, 2)}<small>meV</small>`;
    tiles.width.note.textContent = '';
    tiles.gap.value.innerHTML = `${format(gap, 2)}<small>meV</small>`;
    tiles.gap.note.textContent = gap > 0 ? `${format(gap / W, 1)} × the bandwidth` : 'bands overlap in energy';
    mapSpecs[2].legend.lastElementChild.innerHTML = '<i class="var">W</i><sub>0</sub>';
  }

  function redraw() {
    showTiles();
    for (const spec of mapSpecs) drawMap(spec);
    drawBands();
    drawLines();
    drawPhase();
  }

  function setVoltage(value) {
    const next = Math.min(voltages[voltages.length - 1], Math.max(voltages[0], Math.round(value)));
    if (next === state.V) return;
    state.V = next;
    voltageSlider.set(next);
    redraw();
  }

  let timer = null;
  function stop() {
    clearInterval(timer);
    timer = null;
    playButton.innerHTML = PLAY;
    playButton.setAttribute('aria-label', 'Sweep the voltage');
  }
  playButton.addEventListener('click', () => {
    if (timer) { stop(); return; }
    if (state.V >= voltages[voltages.length - 1]) setVoltage(voltages[0]);
    playButton.innerHTML = PAUSE;
    playButton.setAttribute('aria-label', 'Pause');
    timer = setInterval(() => {
      if (state.V >= voltages[voltages.length - 1]) { stop(); return; }
      setVoltage(state.V + 1);
    }, 160);
  });
  voltageSlider.input.addEventListener('pointerdown', () => { if (timer) stop(); });

  // The scroll wheel over the band plot steps the voltage. One scroll gesture (wheel events less than WHEEL_PAUSE apart)
  // belongs either to the figure or to the page: a gesture that starts on the plot changes the voltage, stops at the end of
  // the range and never scrolls the page (also when it starts at that end), and a gesture that started on the page does not
  // change the voltage when the plot passes under it.
  const WHEEL_PAUSE = 300;
  let wheelSum = 0;
  let wheelTime = -Infinity;
  let wheelOwner = null;
  window.addEventListener('wheel', (event) => {
    const now = performance.now();
    if (now - wheelTime > WHEEL_PAUSE) wheelOwner = null;
    wheelTime = now;
    if (wheelOwner == null && event.target !== bandsCanvas) wheelOwner = 'page';
  }, { capture: true, passive: true });
  function onWheel(event) {
    if (event.ctrlKey) return;
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    if (!delta) return;
    const atEnd = state.V === (delta > 0 ? voltages[voltages.length - 1] : voltages[0]);
    if (wheelOwner == null) wheelOwner = 'figure';
    if (wheelOwner === 'page') return;
    event.preventDefault();
    if (atEnd) { wheelSum = 0; return; }
    if (timer) stop();
    wheelSum += delta;
    if (Math.abs(wheelSum) < 30) return;
    tooltip.hide();
    setVoltage(state.V + Math.sign(wheelSum));
    wheelSum = 0;
  }
  bandsCanvas.addEventListener('wheel', onWheel, { passive: false });

  state.V = Math.min(voltages[voltages.length - 1], Math.max(voltages[0], Math.round(state.V)));
  voltageSlider.set(state.V);
  paintPhaseLegend();
  onResize(rootNode, redraw);
  onThemeChange(() => { for (const spec of mapSpecs) spec.legend.paint(); bandsLegend.paint(); paintPhaseLegend(); redraw(); });
}
