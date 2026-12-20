/**
 * Dynamic API Documentation Portal
 * Reads saved hub_worker_url + hub_api_key from localStorage and live-renders
 * curl, JavaScript (fetch), and Python (requests) snippets for every tool.
 */

import { TOOLS, mountHubChrome, getHubState, escapeHtml } from '../assets/hub.js';

const endpointsMount = document.getElementById('endpointsMount');

function getDisplayBase() {
  const { workerUrl } = getHubState();
  return workerUrl || 'https://your-worker.your-subdomain.workers.dev';
}

function getDisplayKey() {
  const { apiKey } = getHubState();
  return apiKey ? apiKey : 'YOUR_API_KEY';
}

function buildCurl(tool, base, key) {
  const body = JSON.stringify(tool.samplePayload, null, 2);
  return `curl -X ${tool.method} "${base}${tool.endpoint}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer ${key}" \\\n  -d '${body}'`;
}

function buildJS(tool, base, key) {
  const body = JSON.stringify(tool.samplePayload, null, 2);
  return `const res = await fetch("${base}${tool.endpoint}", {\n  method: "${tool.method}",\n  headers: {\n    "Content-Type": "application/json",\n    "Authorization": "Bearer ${key}",\n  },\n  body: JSON.stringify(${body}),\n});\nconst data = await res.json();\nconsole.log(res.status, data);`;
}

function buildPython(tool, base, key) {
  const body = JSON.stringify(tool.samplePayload, null, 4);
  return `import requests\n\nresp = requests.post(\n    "${base}${tool.endpoint}",\n    headers={"Authorization": "Bearer ${key}"},\n    json=${body},\n    timeout=15,\n)\nresp.raise_for_status()\nprint(resp.json())`;
}

function renderDocs() {
  const base = getDisplayBase();
  const key = getDisplayKey();

  endpointsMount.innerHTML = TOOLS.map(
    (tool) => `
    <article class="tool-panel" id="${escapeHtml(tool.id)}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px">
        <h2 style="margin:0;color:var(--hub-brand);text-transform:none;font-size:18px">
          <span class="hub-badge" style="margin-right:6px">${escapeHtml(tool.method)}</span>
          <code>${escapeHtml(tool.endpoint)}</code> — ${escapeHtml(tool.name)}
        </h2>
        <a class="hub-btn hub-btn-sm" href="../${escapeHtml(tool.path)}">Open Free Local UI</a>
      </div>
      <p style="margin:0 0 12px;color:var(--hub-muted);font-size:13.5px">${escapeHtml(tool.summary)}</p>

      <div class="hub-chip-row" style="margin-bottom:8px" data-snippet-tabs="${escapeHtml(tool.id)}">
        <button type="button" class="hub-chip active" data-lang="curl">curl</button>
        <button type="button" class="hub-chip" data-lang="js">JavaScript</button>
        <button type="button" class="hub-chip" data-lang="py">Python</button>
        <button type="button" class="hub-btn hub-btn-sm" data-copy-for="${escapeHtml(tool.id)}" style="margin-left:auto">Copy Snippet</button>
      </div>
      <pre class="hub-pre" data-snippet-pre="${escapeHtml(tool.id)}" data-active-lang="curl">${escapeHtml(buildCurl(tool, base, key))}</pre>
    </article>`
  ).join('');

  TOOLS.forEach((tool) => {
    const pre = document.querySelector(`[data-snippet-pre="${tool.id}"]`);
    const tabs = document.querySelector(`[data-snippet-tabs="${tool.id}"]`);
    tabs.querySelectorAll('[data-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lang = btn.dataset.lang;
        tabs.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('active', b === btn));
        pre.dataset.activeLang = lang;
        if (lang === 'curl') pre.textContent = buildCurl(tool, getDisplayBase(), getDisplayKey());
        else if (lang === 'js') pre.textContent = buildJS(tool, getDisplayBase(), getDisplayKey());
        else pre.textContent = buildPython(tool, getDisplayBase(), getDisplayKey());
      });
    });
    const copyBtn = tabs.querySelector(`[data-copy-for="${tool.id}"]`);
    copyBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(pre.textContent).then(() => {
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy Snippet'; }, 1400);
      }).catch(() => {});
    });
  });
}

mountHubChrome({ root: '..', active: 'api', includeApiBar: true });
renderDocs();

// Live-refresh snippets when user edits Worker URL or API key in the top bar
const urlInp = document.getElementById('hubWorkerUrlInput');
const keyInp = document.getElementById('hubApiKeyInput');
if (urlInp) urlInp.addEventListener('input', renderDocs);
if (keyInp) keyInp.addEventListener('input', renderDocs);
