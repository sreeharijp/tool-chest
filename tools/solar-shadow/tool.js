/**
 * Pure-Math Solar Altitude, Azimuth & Obstacle Shadow-Length Calculator
 */

import { mountHubChrome, callWorkerAPI } from '../../assets/hub.js';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export function calculateSolarShadow({ latitudeDeg, dayOfYear, solarHour, obstacleHeightM }) {
  const lat = Math.max(-89.9, Math.min(89.9, Number(latitudeDeg)));
  const doy = Math.max(1, Math.min(365, Math.round(Number(dayOfYear))));
  const hour = Number(solarHour);
  const height = Math.max(0, Number(obstacleHeightM));

  // Cooper declination equation (degrees)
  const declDeg = 23.45 * Math.sin(((360 / 365) * (284 + doy)) * DEG);
  const hourAngleDeg = (hour - 12) * 15;

  const latR = lat * DEG;
  const declR = declDeg * DEG;
  const haR = hourAngleDeg * DEG;

  const sinAlt = Math.max(-1, Math.min(1, Math.sin(latR) * Math.sin(declR) + Math.cos(latR) * Math.cos(declR) * Math.cos(haR)));
  const altR = Math.asin(sinAlt);
  const altDeg = altR * RAD;

  // Solar azimuth (0° = North, 90° = East, 180° = South, 270° = West)
  const cosAlt = Math.max(1e-9, Math.cos(altR));
  const cosAz = Math.max(-1, Math.min(1, (Math.sin(declR) - Math.sin(latR) * sinAlt) / (Math.cos(latR) * cosAlt)));
  let azDeg = Math.acos(cosAz) * RAD;
  if (hourAngleDeg > 0) azDeg = 360 - azDeg;

  // Shadow direction points opposite the sun
  const shadowBearingDeg = (azDeg + 180) % 360;
  const isDaylight = altDeg > 0;
  const shadowLengthM = isDaylight ? height / Math.tan(altR) : null;

  // Sunrise / sunset solar hour
  const cosH0 = -Math.tan(latR) * Math.tan(declR);
  let sunriseHour = null;
  let sunsetHour = null;
  let daylightHours = 0;
  if (cosH0 <= -1) {
    daylightHours = 24;
  } else if (cosH0 >= 1) {
    daylightHours = 0;
  } else {
    const h0Deg = Math.acos(cosH0) * RAD;
    daylightHours = (2 * h0Deg) / 15;
    sunriseHour = 12 - h0Deg / 15;
    sunsetHour = 12 + h0Deg / 15;
  }

  return {
    latitudeDeg: lat,
    dayOfYear: doy,
    solarHour: hour,
    obstacleHeightM: height,
    declinationDeg: declDeg,
    hourAngleDeg,
    altitudeDeg: altDeg,
    azimuthDeg: azDeg,
    shadowBearingDeg,
    isDaylight,
    shadowLengthM,
    sunriseHour,
    sunsetHour,
    daylightHours,
  };
}

function fmtHour(h) {
  if (h === null || !Number.isFinite(h)) return '—';
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm === 60 ? 0 : mm).padStart(2, '0')}`;
}

const latInput = document.getElementById('latInput');
const doyInput = document.getElementById('doyInput');
const hourInput = document.getElementById('hourInput');
const heightInput = document.getElementById('heightInput');
const hourSlider = document.getElementById('hourSlider');
const hourSliderLbl = document.getElementById('hourSliderLbl');
const kpiGrid = document.getElementById('kpiGrid');
const detailNotice = document.getElementById('detailNotice');
const hourlyBody = document.querySelector('#hourlyTable tbody');
const canvas = document.getElementById('solarCanvas');
const ctx = canvas.getContext('2d');
const apiWrap = document.getElementById('apiResponseWrap');
const apiPre = document.getElementById('apiResponsePre');

let lastResult = null;

function drawDiagram(res) {
  const isDark = document.documentElement.getAttribute('data-hub-theme') === 'dark';
  const w = canvas.width;
  const h = canvas.height;
  const groundY = h - 56;

  // Sky / Night background
  ctx.fillStyle = res.isDaylight
    ? (isDark ? '#0f172a' : '#e0f2fe')
    : (isDark ? '#060a14' : '#1e293b');
  ctx.fillRect(0, 0, w, h);

  // Ground strip
  ctx.fillStyle = isDark ? '#1e293b' : '#cbd5e1';
  ctx.fillRect(0, groundY, w, h - groundY);
  ctx.strokeStyle = isDark ? '#475569' : '#64748b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(w, groundY);
  ctx.stroke();

  const poleX = 165;
  const maxPolePx = 140;
  const polePx = Math.min(maxPolePx, Math.max(48, res.obstacleHeightM * 24));
  const scale = polePx / Math.max(0.01, res.obstacleHeightM);

  // Obstacle pole
  ctx.fillStyle = isDark ? '#94a3b8' : '#1f3b57';
  ctx.fillRect(poleX - 5, groundY - polePx, 10, polePx);

  ctx.font = '700 11px "Segoe UI", sans-serif';
  ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
  ctx.fillText(`h = ${res.obstacleHeightM.toFixed(1)} m`, poleX - 28, groundY - polePx - 8);

  if (res.isDaylight) {
    const altR = res.altitudeDeg * DEG;
    const rawShadowPx = (res.shadowLengthM || 0) * scale;
    const clampedShadowPx = Math.min(w - poleX - 30, rawShadowPx);
    const tipX = poleX + clampedShadowPx;

    // Sun ray direction
    const rayLen = 220;
    const sunX = poleX - Math.cos(altR) * Math.min(130, rayLen);
    const sunY = Math.max(30, groundY - polePx - Math.sin(altR) * Math.min(130, rayLen));

    // Sun disc
    ctx.beginPath();
    ctx.arc(sunX, sunY, 15, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Sun ray passing over top of obstacle to tip of shadow
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(poleX, groundY - polePx);
    ctx.lineTo(tipX, groundY);
    ctx.stroke();
    ctx.restore();

    // Ground shadow bar
    ctx.strokeStyle = isDark ? '#38bdf8' : '#0f172a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(poleX, groundY + 3);
    ctx.lineTo(tipX, groundY + 3);
    ctx.stroke();

    // Labels
    ctx.fillStyle = isDark ? '#38bdf8' : '#1f3b57';
    ctx.font = '700 12px "Cascadia Mono", Consolas, monospace';
    const truncNote = rawShadowPx > clampedShadowPx ? ' (scaled)' : '';
    ctx.fillText(`Shadow: ${res.shadowLengthM.toFixed(2)} m${truncNote}`, poleX + 8, groundY + 26);
    ctx.fillStyle = '#f59e0b';
    ctx.fillText(`α = ${res.altitudeDeg.toFixed(1)}°`, sunX + 20, sunY + 5);
  } else {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 15px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Sun below horizon (Altitude: ${res.altitudeDeg.toFixed(1)}°)`, w / 2, groundY / 2);
    ctx.textAlign = 'left';
  }
}

function render() {
  const params = {
    latitudeDeg: parseFloat(latInput.value) || 0,
    dayOfYear: parseInt(doyInput.value, 10) || 172,
    solarHour: parseFloat(hourInput.value) || 12,
    obstacleHeightM: parseFloat(heightInput.value) || 1,
  };
  hourSlider.value = String(params.solarHour);
  hourSliderLbl.textContent = fmtHour(params.solarHour);

  const res = calculateSolarShadow(params);
  lastResult = res;

  kpiGrid.innerHTML = `
    <div class="hub-kpi"><div class="hub-kpi-label">Altitude (α)</div><div class="hub-kpi-val">${res.altitudeDeg.toFixed(2)}°</div></div>
    <div class="hub-kpi"><div class="hub-kpi-label">Azimuth</div><div class="hub-kpi-val">${res.azimuthDeg.toFixed(1)}°</div></div>
    <div class="hub-kpi"><div class="hub-kpi-label">Shadow Length</div><div class="hub-kpi-val">${res.isDaylight ? `${res.shadowLengthM.toFixed(2)} m` : 'Night'}</div></div>
    <div class="hub-kpi"><div class="hub-kpi-label">Shadow Bearing</div><div class="hub-kpi-val">${res.isDaylight ? `${res.shadowBearingDeg.toFixed(1)}°` : '—'}</div></div>
  `;

  detailNotice.innerHTML =
    `<strong>Declination:</strong> ${res.declinationDeg.toFixed(2)}° &nbsp;|&nbsp; ` +
    `<strong>Hour angle:</strong> ${res.hourAngleDeg.toFixed(1)}° &nbsp;|&nbsp; ` +
    `<strong>Sunrise:</strong> ${fmtHour(res.sunriseHour)} &nbsp;|&nbsp; ` +
    `<strong>Sunset:</strong> ${fmtHour(res.sunsetHour)} &nbsp;|&nbsp; ` +
    `<strong>Daylight:</strong> ${res.daylightHours.toFixed(2)} h`;

  drawDiagram(res);

  // Hourly table
  const rows = [];
  for (let hr = 5; hr <= 19; hr++) {
    const r = calculateSolarShadow({ ...params, solarHour: hr });
    rows.push(`<tr>
      <td>${fmtHour(hr)}</td>
      <td>${r.altitudeDeg.toFixed(1)}°</td>
      <td>${r.azimuthDeg.toFixed(1)}°</td>
      <td>${r.isDaylight ? r.shadowLengthM.toFixed(2) : 'Night'}</td>
    </tr>`);
  }
  hourlyBody.innerHTML = rows.join('');
}

[latInput, doyInput, hourInput, heightInput].forEach((inp) => inp.addEventListener('input', render));
hourSlider.addEventListener('input', () => {
  hourInput.value = hourSlider.value;
  render();
});

document.querySelectorAll('[data-doy]').forEach((btn) => {
  btn.addEventListener('click', () => {
    doyInput.value = btn.dataset.doy;
    render();
  });
});

document.getElementById('callApiBtn').addEventListener('click', async () => {
  apiWrap.hidden = false;
  apiPre.textContent = 'Calling POST /v1/solar-shadow…';
  try {
    const out = await callWorkerAPI('/v1/solar-shadow', {
      latitudeDeg: parseFloat(latInput.value),
      dayOfYear: parseInt(doyInput.value, 10),
      solarHour: parseFloat(hourInput.value),
      obstacleHeightM: parseFloat(heightInput.value),
    });
    apiPre.textContent = `HTTP ${out.status} • ${out.latencyMs} ms\n\n${JSON.stringify(out.data, null, 2)}`;
  } catch (err) {
    apiPre.textContent = `Error: ${err.message}`;
  }
});

mountHubChrome({
  root: '../..',
  active: 'solar-shadow',
  includeApiBar: true,
  onThemeChange: () => { if (lastResult) drawDiagram(lastResult); },
});
render();
