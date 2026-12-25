// Interactive figures of the project page. Each figure is mounted on a <div class="viz" data-figure="...">.
import { fetchU16 } from '../../../assets/js/viz.js';
import { spectrumPanel } from './spectrum.js';
import { topologyPanel } from './topology.js';

const DATA = new URL('../data/', import.meta.url);
const VOLTAGE_AXIS = { label: ['Voltage ', { i: 'V' }, { sub: 'E' }, ' (meV)'], name: '<i class="var">V</i><sub>E</sub>', digits: 1, unit: 'meV' };
const FILLING_AXIS = { label: ['Filling factor ', { i: 'ν' }], name: '<i class="var">ν</i>', digits: 2, unit: '' };
const THETA_OPTIONS = [{ value: '3.5', label: '3.5°' }, { value: '3.7', label: '3.7°' }];
const THETA_LABEL = 'Twist angle <i class="var">θ</i>';
const S_LABEL = 'Splitting <i class="var">S</i>';

const mount = (name) => document.querySelector(`[data-figure="${name}"]`);
const spectra = new Map();

/** A packed spectrum of the manifest as { data, columns, rows, y0, y1 }; each file is fetched once. */
async function spectrum(entry) {
  if (!spectra.has(entry.file)) {
    spectra.set(entry.file, fetchU16(new URL(entry.file, DATA), (q) => entry.amax * (q / 65535) ** 2));
  }
  const [y0, y1, rows] = entry.omega;
  return { data: await spectra.get(entry.file), columns: Float64Array.from(entry.x), rows, y0, y1 };
}

// ---------------------------------------------------------------- four-level model, evaluated in the browser
const DELTA_1S = 73;     // interlayer minus intralayer 1s energy (meV), fixed by the two-body calculation
const ETA = 1;           // broadening (meV)

/** Eigenvalues (ascending) and eigenvectors (columns) of a real symmetric matrix, by Jacobi rotations. */
function eigenSymmetric(matrix) {
  const n = matrix.length;
  const a = matrix.map((row) => row.slice());
  const v = a.map((_, i) => a.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-24) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = a.map((_, i) => i).sort((i, j) => a[i][i] - a[j][j]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => v.map((row) => row[i])) };
}

/** Levels and oscillator strengths of the four-level model in the basis {bb, tt, bt, tb}; energies from E_intra. */
function fourLevels(S, tE, tH, V) {
  const { values, vectors } = eigenSymmetric([
    [-S / 2, 0, -tH, tE],
    [0, S / 2, tE, -tH],
    [-tH, tE, DELTA_1S - V, 0],
    [tE, -tH, 0, DELTA_1S + V],
  ]);
  return { energies: values, weights: vectors.map((vector) => (vector[0] + vector[1]) ** 2 / 2) };   // light couples to bb + tt
}

function fourLevelMap(state) {
  const columns = Float64Array.from({ length: 201 }, (_, i) => -100 + i);
  const rows = 351;
  const [y0, y1] = [-40, 30];
  const data = new Float32Array(rows * columns.length);
  const levels = [[], [], [], []];
  columns.forEach((V, j) => {
    const { energies, weights } = fourLevels(state.S, state.tE, state.tH, V);
    energies.forEach((E, n) => levels[n].push([V, E]));
    for (let r = 0; r < rows; r++) {
      const omega = y0 + (y1 - y0) * r / (rows - 1);
      let A = 0;
      for (let n = 0; n < 4; n++) A += weights[n] * ETA / ((omega - energies[n]) ** 2 + ETA ** 2);
      data[r * columns.length + j] = A / Math.PI;
    }
  });
  return { data, columns, rows, y0, y1, vmax: 0.3, levels };
}

// ---------------------------------------------------------------- figures
async function start() {
  const manifest = await (await fetch(new URL('manifest.json', DATA))).json();

  if (mount('model')) {
    spectrumPanel(mount('model'), {
      id: 'model',
      title: 'Four-level model',
      text: 'Two intralayer excitons, split by <i class="var">S</i>, are coupled to two interlayer excitons by electron tunneling <i class="var">t</i><sub>e</sub> and hole tunneling −<i class="var">t</i><sub>h</sub>. The map shows the optical spectrum, the thin curves the four levels. This model is evaluated live in your browser.',
      defaults: { S: 2, tE: 6, tH: 9.5, x: 40 },
      sliders: [
        { key: 'S', label: '<i class="var">S</i>', min: 0, max: 8, step: 0.5, digits: 1, unit: 'meV' },
        { key: 'tE', label: '<i class="var">t</i><sub>e</sub>', min: 0, max: 16, step: 0.5, digits: 1, unit: 'meV' },
        { key: 'tH', label: '<i class="var">t</i><sub>h</sub>', min: 0, max: 16, step: 0.5, digits: 1, unit: 'meV' },
      ],
      presets: [
        { label: 'Fit, spot 1', values: { S: 2, tE: 6, tH: 9.5 } },
        { label: 'Fit, spot 2', values: { S: 4, tE: 4, tH: 9 } },
        { label: 'Equal tunneling', values: { S: 0, tE: 8, tH: 8 } },
      ],
      load: (state) => fourLevelMap(state),
      view: () => ({ x: [-100, 100], y: [-40, 30] }),
      axis: () => VOLTAGE_AXIS,
      lines: (state, map) => map.levels,
      note: 'Energies are measured from <i class="var">E</i><sub>intra</sub>, the mean energy of the two intralayer excitons; the interlayer excitons lie at <i class="var">Δ</i><sub>1s</sub> ∓ <i class="var">V</i><sub>E</sub> with <i class="var">Δ</i><sub>1s</sub> = 73 meV. Broadening 1 meV. The two presets are the fits to the measured spectra at two spots of the sample.',
    });
  }

  if (mount('exciton')) {
    spectrumPanel(mount('exciton'), {
      id: 'exciton',
      title: 'Exciton spectra from the two-body calculation',
      text: 'Spectral function of the bright excitons at charge neutrality as a function of the voltage <i class="var">V</i><sub>E</sub>, which stands for the displacement field. Move the pointer over the map to cut it at a given voltage.',
      defaults: { theta: '3.5', S: 0, x: 60 },
      controls: [
        { key: 'theta', label: THETA_LABEL, options: THETA_OPTIONS },
        { key: 'S', label: S_LABEL, options: manifest.exciton.S.map((S) => ({ value: S, label: `${S} meV` })) },
      ],
      load: async (state) => ({ ...(await spectrum(manifest.exciton.maps[`${state.theta}_S${state.S}`])), vmax: manifest.exciton.vmax }),
      view: () => ({ x: [-200, 200], y: [-200, 0] }),
      axis: () => VOLTAGE_AXIS,
      marks: () => [{ x: 0, y: -146, text: '1s' }, { x: 0, y: -128, text: '1s moiré' }],
      note: 'Two valleys with electron–hole exchange, zero center-of-mass momentum, broadening 1 meV.',
    });
  }

  if (mount('polaron')) {
    spectrumPanel(mount('polaron'), {
      id: 'polaron',
      title: 'Exciton-polaron spectra from the Chevy ansatz',
      text: 'Spectral function of an exciton dressed by particle–hole excitations of the doped holes: at <i class="var">ν</i> = −1 as a function of the voltage, and at <i class="var">V</i><sub>E</sub> = 0 as a function of the filling factor.',
      defaults: { theta: '3.5', scan: 'voltage', S: 2, x: 30 },
      prepare: (state) => { if (state.scan === 'filling' && state.x > 0) state.x = -0.5; },
      controls: [
        { key: 'theta', label: THETA_LABEL, options: THETA_OPTIONS },
        { key: 'scan', label: 'Scan', options: [{ value: 'voltage', label: 'Voltage at <i class="var">ν</i> = −1' },
          { value: 'filling', label: 'Filling at <i class="var">V</i><sub>E</sub> = 0' }],
          onChange: (state) => { state.x = state.scan === 'voltage' ? 30 : -0.5; } },
        { key: 'S', label: S_LABEL, options: manifest.polaron_voltage.S.map((S) => ({ value: S, label: `${S} meV` })),
          visible: (state) => state.scan === 'voltage' },
      ],
      load: async (state) => (state.scan === 'voltage'
        ? { ...(await spectrum(manifest.polaron_voltage.maps[`${state.theta}_S${state.S}`])), vmax: manifest.polaron_voltage.vmax }
        : { ...(await spectrum(manifest.polaron_filling.maps[state.theta])), vmax: manifest.polaron_filling.vmax }),
      view: (state) => (state.scan === 'voltage' ? { x: [-60, 60], y: [-45, 25] } : { x: [0, -1], y: [-40, 20] }),
      axis: (state) => (state.scan === 'voltage' ? VOLTAGE_AXIS : FILLING_AXIS),
      marks: (state) => (state.scan === 'voltage' ? [] : [{ x: -0.05, y: 6, text: 'X' }, { x: -0.2, y: -13, text: 'AP′' }, { x: -0.2, y: -22, text: 'AP' }]),
      note: 'The energy is measured from the bright 1s exciton in the absence of doping. Holes are treated as non-interacting; the filling scan is at <i class="var">S</i> = 0. X is the exciton; AP and AP′ are the attractive polarons with the holes in the same and in the opposite layer as the exciton.',
    });
  }

  if (mount('topology')) await topologyPanel(mount('topology'), manifest.topology, DATA);
}

start().catch((error) => {
  console.error(error);
  for (const node of document.querySelectorAll('[data-figure]')) {
    if (!node.childElementCount) node.textContent = 'This figure could not be loaded.';
  }
});
