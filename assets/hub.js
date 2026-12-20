/**
 * Tool Chest — Single-Source-of-Truth Registry & Shared Chrome
 * Manages TOOLS metadata, relative navigation (safe for GitHub Pages /<repo>/),
 * shared localStorage state (hub_worker_url, hub_api_key, hub_theme),
 * and live "Test Endpoint" health-check probes.
 */

export const STORAGE_KEYS = {
  workerUrl: 'hub_worker_url',
  apiKey: 'hub_api_key',
  theme: 'hub_theme',
};

export const THEMES = ['light', 'dark', 'paper', 'slate'];

export const TOOLS = [
  {
    id: 'timeseries-studio',
    name: 'CSV Studio',
    category: 'Data & Telemetry',
    summary:
      'Plot any time-series CSV with up to 4 independent Y-axes, Unified or Stacked layouts, hover crosshair, A/B delta & slope pinning, moving averages, log10 scale, 4 themes, and 150/300/600 DPI PNG or vector SVG export.',
    path: 'tools/timeseries-studio/',
    endpoint: '/v1/timeseries/analyze',
    method: 'POST',
    privacyLabel: '100% Local — Zero Uploads',
    tags: ['CSV', 'Multi-Axis', 'SVG/PNG', 'Telemetry'],
    pricingTier: 'Free UI / Metered API',
    samplePayload: {
      timestamps: [
        '2026-12-20T10:00:00Z',
        '2026-12-20T10:01:00Z',
        '2026-12-20T10:02:00Z',
        '2026-12-20T10:03:00Z',
        '2026-12-20T10:04:00Z',
      ],
      series: {
        voltage_v: [51.2, 51.4, 51.8, 51.5, 51.3],
        current_a: [12.1, 13.4, 15.0, 14.2, 12.6],
      },
      movingAverageWindow: 3,
    },
  },
  {
    id: 'solar-shadow',
    name: 'Solar Altitude & Shadow Calculator',
    category: 'Physics & Energy',
    summary:
      'Compute solar declination, hour angle, altitude, azimuth, sunrise/sunset estimates, and obstacle shadow length & bearing from latitude, day-of-year, solar hour, and object height with an interactive sun-angle diagram.',
    path: 'tools/solar-shadow/',
    endpoint: '/v1/solar-shadow',
    method: 'POST',
    privacyLabel: '100% Local — Zero Uploads',
    tags: ['Solar Angle', 'Shadow', 'Azimuth', 'PV Siting'],
    pricingTier: 'Free UI / Metered API',
    samplePayload: {
      latitudeDeg: 12.97,
      dayOfYear: 172,
      solarHour: 10.5,
      obstacleHeightM: 3.5,
    },
  },
];

export function getHubState() {
  try {
    return {
      workerUrl: (localStorage.getItem(STORAGE_KEYS.workerUrl) || '').trim().replace(/\/+$/, ''),
      apiKey: (localStorage.getItem(STORAGE_KEYS.apiKey) || '').trim(),
      theme: normalizeTheme(localStorage.getItem(STORAGE_KEYS.theme) || localStorage.getItem('ts-ui-theme') || 'light'),
    };
  } catch {
    return { workerUrl: '', apiKey: '', theme: 'light' };
  }
}

export function normalizeTheme(t) {
  return THEMES.includes(t) ? t : 'light';
}

export function setHubState(patch) {
  try {
    if (patch.workerUrl !== undefined) {
      const clean = String(patch.workerUrl).trim().replace(/\/+$/, '');
      localStorage.setItem(STORAGE_KEYS.workerUrl, clean);
    }
    if (patch.apiKey !== undefined) {
      localStorage.setItem(STORAGE_KEYS.apiKey, String(patch.apiKey).trim());
    }
    if (patch.theme !== undefined) {
      const th = normalizeTheme(patch.theme);
      localStorage.setItem(STORAGE_KEYS.theme, th);
      localStorage.setItem('ts-ui-theme', th);
      document.documentElement.setAttribute('data-hub-theme', th);
      document.documentElement.setAttribute('data-ui-theme', th);
    }
  } catch {
    // localStorage may be unavailable in restricted contexts
  }
}

export function resolvePath(rootPrefix, relPath) {
  const base = (rootPrefix || '.').replace(/\/+$/, '');
  const rel = (relPath || '').replace(/^\/+/, '');
  return `${base}/${rel}`;
}

/**
 * Probe the configured Worker /v1/health endpoint and report HTTP status + latency.
 */
export async function testWorkerEndpoint(workerUrl, apiKey = '') {
  const clean = String(workerUrl || '').trim().replace(/\/+$/, '');
  if (!clean) {
    return { ok: false, status: 0, latencyMs: 0, message: 'Enter Worker Base URL first' };
  }
  const url = `${clean}/v1/health`;
  const headers = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const t0 = performance.now();
  try {
    const res = await fetch(url, { method: 'GET', headers });
    const latencyMs = Math.round(performance.now() - t0);
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
      body,
      message: `HTTP ${res.status} • ${latencyMs} ms`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - t0);
    return {
      ok: false,
      status: 0,
      latencyMs,
      message: `Network/CORS error • ${latencyMs} ms`,
      error: err.message,
    };
  }
}

/**
 * Call a metered Worker endpoint using the saved hub_worker_url + hub_api_key.
 */
export async function callWorkerAPI(endpoint, payload) {
  const { workerUrl, apiKey } = getHubState();
  if (!workerUrl) {
    throw new Error('Set your Cloudflare Worker Base URL in the top bar first.');
  }
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const t0 = performance.now();
  const res = await fetch(`${workerUrl}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const latencyMs = Math.round(performance.now() - t0);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, latencyMs, data };
}

/**
 * Inject consistent header navigation, shared Worker URL + API key bar, and footer.
 */
export function mountHubChrome({ root = '.', active = 'hub', includeApiBar = true, apiBarExpanded = null, onThemeChange = null } = {}) {
  const state = getHubState();
  const showApiByDefault = apiBarExpanded !== null ? apiBarExpanded : active === 'api';
  document.documentElement.setAttribute('data-hub-theme', state.theme);
  document.documentElement.setAttribute('data-ui-theme', state.theme);

  const navHost = document.getElementById('hubNavMount');
  if (navHost) {
    const linkItems = [
      { id: 'hub', label: 'Home', href: resolvePath(root, '') },
      { id: 'timeseries-studio', label: 'CSV Studio', href: resolvePath(root, 'tools/timeseries-studio/') },
      { id: 'solar-shadow', label: 'Solar Shadow', href: resolvePath(root, 'tools/solar-shadow/') },
      { id: 'api', label: 'API', href: resolvePath(root, 'api/') },
    ];

    const navHtml = `
      <header class="hub-nav">
        <div class="hub-nav-accent-strip" aria-hidden="true"></div>
        <div class="hub-nav-inner">
          <a class="hub-brand" href="${resolvePath(root, '')}">
            <img src="${resolvePath(root, 'favicon.svg')}" alt="">
            <span>Tool Chest</span>
          </a>
          <nav class="hub-nav-links" aria-label="Primary navigation">
            ${linkItems
              .map(
                (it) =>
                  `<a href="${it.href}" class="${active === it.id ? 'active' : ''}">${it.label}</a>`
              )
              .join('')}
          </nav>
          <div class="hub-nav-right">
            ${
              includeApiBar
                ? `<button type="button" id="hubApiToggleBtn" class="hub-btn hub-btn-sm ${showApiByDefault ? 'is-active' : ''}" aria-expanded="${String(showApiByDefault)}" title="Configure optional Cloudflare Worker API endpoint">API Config</button>`
                : ''
            }
            <label class="hub-api-label" for="hubThemeSelect" style="display:none">Theme</label>
            <select id="hubThemeSelect" class="hub-select hub-select-slim" aria-label="Theme switcher">
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="paper">Paper</option>
              <option value="slate">Slate</option>
            </select>
          </div>
        </div>
      </header>
      ${
        includeApiBar
          ? `<div id="hubApiBar" class="hub-api-bar" aria-label="Cloudflare Worker API configuration" ${showApiByDefault ? '' : 'hidden'}>
              <div class="hub-api-bar-inner">
                <span class="hub-api-label">Worker URL</span>
                <input id="hubWorkerUrlInput" type="url" class="hub-input hub-input-mono hub-api-url"
                  placeholder="https://tool-chest-api.your-subdomain.workers.dev"
                  value="${escapeAttr(state.workerUrl)}"
                  aria-label="Cloudflare Worker base URL">
                <input id="hubApiKeyInput" type="password" class="hub-input hub-input-mono hub-api-key"
                  placeholder="Bearer API key (optional)"
                  value="${escapeAttr(state.apiKey)}"
                  aria-label="API key saved locally">
                <button type="button" id="hubTestEndpointBtn" class="hub-btn hub-btn-sm">Test</button>
                <span id="hubEndpointStatus" class="hub-status-badge hub-status-idle">Idle</span>
              </div>
            </div>`
          : ''
      }
    `;
    navHost.innerHTML = navHtml;

    const apiToggle = document.getElementById('hubApiToggleBtn');
    const apiBar = document.getElementById('hubApiBar');
    if (apiToggle && apiBar) {
      apiToggle.addEventListener('click', () => {
        const nextOpen = apiBar.hidden;
        apiBar.hidden = !nextOpen;
        apiToggle.setAttribute('aria-expanded', String(nextOpen));
        apiToggle.classList.toggle('is-active', nextOpen);
      });
    }

    const themeSel = document.getElementById('hubThemeSelect');
    if (themeSel) {
      themeSel.value = state.theme;
      themeSel.addEventListener('change', () => {
        setHubState({ theme: themeSel.value });
        if (typeof onThemeChange === 'function') onThemeChange(themeSel.value);
      });
    }

    const urlInp = document.getElementById('hubWorkerUrlInput');
    const keyInp = document.getElementById('hubApiKeyInput');
    const testBtn = document.getElementById('hubTestEndpointBtn');
    const statusEl = document.getElementById('hubEndpointStatus');

    if (urlInp) {
      urlInp.addEventListener('input', () => setHubState({ workerUrl: urlInp.value }));
    }
    if (keyInp) {
      keyInp.addEventListener('input', () => setHubState({ apiKey: keyInp.value }));
    }
    if (testBtn && statusEl) {
      testBtn.addEventListener('click', async () => {
        setHubState({ workerUrl: urlInp.value, apiKey: keyInp.value });
        statusEl.className = 'hub-status-badge hub-status-idle';
        statusEl.textContent = 'Testing…';
        const res = await testWorkerEndpoint(urlInp.value, keyInp.value);
        statusEl.className = `hub-status-badge ${res.ok ? 'hub-status-ok' : 'hub-status-err'}`;
        statusEl.textContent = res.message;
        statusEl.title = res.body ? JSON.stringify(res.body) : res.error || '';
      });
    }
  }

  const footerHost = document.getElementById('hubFooterMount');
  if (footerHost) {
    footerHost.innerHTML = `
      <footer class="hub-footer">
        <div class="hub-footer-inner">
          <span>
            <strong>© ${new Date().getFullYear()} Tool Chest</strong> — A set of tools I cocreated with Gemini for my personal use, shared for anyone who finds it useful.
            <span style="display:block;font-size:11px;margin-top:2px;opacity:0.85">
              Gemini™ is a trademark of Google LLC. GitHub Pages, Cloudflare Workers, Resend, and other product names are trademarks of their respective owners. Not affiliated with or endorsed by Google LLC.
            </span>
          </span>
          <span>
            <a href="${resolvePath(root, '#feedback')}">Feedback</a> &nbsp;•&nbsp;
            <a href="${resolvePath(root, 'api/')}">API</a> &nbsp;•&nbsp;
            <a href="${resolvePath(root, 'openapi.json')}">OpenAPI 3.1</a>
          </span>
        </div>
      </footer>
    `;
  }
}

export function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render filterable tool cards on the landing page.
 */
export function renderHubCatalog(gridEl, searchEl, chipsEl, root = '.') {
  const categories = ['All', ...new Set(TOOLS.map((t) => t.category))];
  let activeCategory = 'All';

  function drawChips() {
    chipsEl.innerHTML = categories
      .map(
        (cat) =>
          `<button type="button" class="hub-chip ${cat === activeCategory ? 'active' : ''}" data-cat="${escapeAttr(cat)}">${escapeHtml(cat)}</button>`
      )
      .join('');
    chipsEl.querySelectorAll('.hub-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat;
        drawChips();
        drawCards();
      });
    });
  }

  function drawCards() {
    const q = (searchEl.value || '').trim().toLowerCase();
    const filtered = TOOLS.filter((t) => {
      const catOk = activeCategory === 'All' || t.category === activeCategory;
      const textOk =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q)) ||
        t.endpoint.toLowerCase().includes(q);
      return catOk && textOk;
    });

    if (filtered.length === 0) {
      gridEl.innerHTML = `<div class="hub-card"><p>No tools match "<strong>${escapeHtml(q)}</strong>". Try clearing the filter.</p></div>`;
      return;
    }

    gridEl.innerHTML = filtered
      .map(
        (t) => `
        <article class="hub-card">
          <div class="hub-card-head">
            <h2>${escapeHtml(t.name)}</h2>
            <span class="hub-badge">${escapeHtml(t.category)}</span>
          </div>
          <p>${escapeHtml(t.summary)}</p>
          <div class="hub-tag-row">
            ${t.tags.map((tag) => `<span class="hub-tag">${escapeHtml(tag)}</span>`).join('')}
            <span class="hub-tag">${escapeHtml(t.method)} ${escapeHtml(t.endpoint)}</span>
          </div>
          <div style="font-size:11.5px;color:var(--hub-ok);font-weight:700">${escapeHtml(t.privacyLabel)}</div>
          <div class="hub-card-actions">
            <a class="hub-btn hub-btn-primary" href="${resolvePath(root, t.path)}">Open Tool</a>
            <a class="hub-btn" href="${resolvePath(root, `api/#${t.id}`)}">API Spec</a>
          </div>
        </article>`
      )
      .join('');
  }

  searchEl.addEventListener('input', drawCards);
  drawChips();
  drawCards();
}
