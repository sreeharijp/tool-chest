/**
 * Built-in demo dataset (returned as CSV so it runs through the exact same
 * generic parser as user-uploaded files).
 */

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalDate(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

// Deterministic pseudo-random generator (Mulberry32) so demo looks consistent
function createRng(seed = 99) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  const u = Math.max(1e-7, rng());
  const v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Demo dataset: Correlation != Causation (1 year, daily)
 * Classic spurious correlation: Ice Cream Sales, Shark Attacks, and Sunscreen
 * Sales all rise and fall together — driven by the hidden confounder: Temperature.
 */
function buildCorrelationCSV() {
  const rng = createRng(99);
  const startDt = new Date(2026, 0, 1, 12, 0, 0);
  const nDays = 365;

  const lines = ['date,Ice Cream Sales (cones),Shark Attacks (incidents),Sunscreen Sales (bottles),Temperature (°C)'];
  for (let d = 0; d < nDays; d++) {
    const dt = new Date(startDt.getTime() + d * 86400 * 1000);
    // Seasonal wave peaking around mid-July (day ~196)
    const season = 0.5 - 0.5 * Math.cos(((d - 15) / 365) * 2 * Math.PI);
    const heatwave = d > 175 && d < 192 ? 0.22 * Math.sin(((d - 175) / 17) * Math.PI) : 0;
    const temp = 9.0 + 22.0 * season + 8.5 * heatwave + gauss(rng) * 1.1;

    // All three respond to Temperature (confounding variable), NOT to each other
    const iceCream = Math.max(120, Math.round(180 + 2150 * season + 620 * heatwave + gauss(rng) * 95));
    const sharks = Math.max(0, Number((0.4 + 6.8 * season + 2.4 * heatwave + gauss(rng) * 0.65).toFixed(1)));
    const sunscreen = Math.max(40, Math.round(90 + 1080 * season + 340 * heatwave + gauss(rng) * 55));

    lines.push(`${formatLocalDate(dt)},${iceCream},${sharks},${sunscreen},${temp.toFixed(1)}`);
  }
  return lines.join('\n');
}

export const DEMO_DATASETS = [
  {
    id: 'correlation',
    name: 'Demo: Correlation ≠ Causation',
    shortName: 'demo_correlation',
    description: 'Demo dataset: Ice Cream Sales, Shark Attacks, and Sunscreen Sales — all driven by summer Temperature (hidden confounder).',
    defaultTitle: 'DEMO — Correlation ≠ Causation (Ice Cream Sales vs. Shark Attacks)',
    defaultWindowSec: null,
    axisAssignments: {
      'Ice Cream Sales (cones)': 'y0',
      'Shark Attacks (incidents)': 'y1',
      'Sunscreen Sales (bottles)': 'y2',
      'Temperature (°C)': 'y3',
    },
    build: buildCorrelationCSV,
  },
];

export function getDemoById(id) {
  return DEMO_DATASETS.find((d) => d.id === id) || DEMO_DATASETS[0];
}
