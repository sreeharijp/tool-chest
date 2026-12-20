/**
 * Tool Chest — Anti-Spam Feedback Form Handler
 *
 * Security & privacy design:
 *  - NO Gmail address is ever placed in HTML or client-side JavaScript.
 *  - Submissions POST to the Cloudflare Worker route `/v1/feedback`, which keeps
 *    the destination Gmail strictly inside server-side secret `FEEDBACK_TO_EMAIL`.
 *  - Multi-layer spam defenses:
 *      1. Hidden off-screen honeypot field (`company`)
 *      2. Minimum human fill-time check (3 seconds since page load)
 *      3. Client-side 60-second cooldown in localStorage
 *      4. URL count limit (max 2 links) + strict length validation
 *      5. Optional Cloudflare Turnstile verification token (server-enforced)
 */

import { getHubState } from './hub.js';

const COOLDOWN_MS = 60_000;
const MIN_FILL_MS = 3_000;
const COOLDOWN_KEY = 'hub_feedback_last_sent';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_RE = /(https?:\/\/|www\.)\S+/gi;

export function mountFeedbackForm(formId = 'hubFeedbackForm') {
  const form = document.getElementById(formId);
  if (!form) return;

  const loadedAt = Date.now();
  const categoryEl = form.querySelector('#fbCategory');
  const emailEl = form.querySelector('#fbEmail');
  const msgEl = form.querySelector('#fbMessage');
  const countEl = form.querySelector('#fbCharCount');
  const hpEl = form.querySelector('#fbCompany');
  const submitBtn = form.querySelector('#fbSubmitBtn');
  const statusEl = form.querySelector('#fbStatus');

  function setStatus(text, type = 'idle') {
    statusEl.hidden = !text;
    statusEl.textContent = text;
    statusEl.className = `hub-status-badge ${
      type === 'ok' ? 'hub-status-ok' : type === 'err' ? 'hub-status-err' : 'hub-status-idle'
    }`;
  }

  msgEl.addEventListener('input', () => {
    const len = msgEl.value.length;
    countEl.textContent = `${len} / 2000`;
  });

  form.addEventListener('submit', async (evt) => {
    evt.preventDefault();

    // Layer 1: honeypot check (fail silently like a real submit so bots don't adapt)
    if (hpEl && hpEl.value.trim() !== '') {
      form.reset();
      countEl.textContent = '0 / 2000';
      setStatus('Thanks — your feedback has been received.', 'ok');
      return;
    }

    // Layer 2: minimum human interaction time
    if (Date.now() - loadedAt < MIN_FILL_MS) {
      setStatus('Please take a moment to review your message before sending.', 'err');
      return;
    }

    // Layer 3: client-side cooldown
    try {
      const last = Number(localStorage.getItem(COOLDOWN_KEY) || 0);
      const waitSec = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 1000);
      if (waitSec > 0) {
        setStatus(`Please wait ${waitSec}s before sending another message.`, 'err');
        return;
      }
    } catch {
      // ignore storage errors
    }

    const message = msgEl.value.trim();
    const replyEmail = emailEl.value.trim();
    const category = categoryEl.value;

    // Layer 4: strict content validation
    if (message.length < 10) {
      setStatus('Please enter at least 10 characters.', 'err');
      msgEl.focus();
      return;
    }
    if (message.length > 2000) {
      setStatus('Message must be 2,000 characters or fewer.', 'err');
      return;
    }
    if (replyEmail && !EMAIL_RE.test(replyEmail)) {
      setStatus('Please enter a valid reply email address (or leave it blank).', 'err');
      emailEl.focus();
      return;
    }
    const urlMatches = message.match(URL_RE) || [];
    if (urlMatches.length > 2) {
      setStatus('For spam protection, please include at most 2 links.', 'err');
      return;
    }

    // Determine Worker endpoint (configured via data attribute or top bar localStorage)
    const configuredDefault = (form.dataset.workerUrl || '').trim().replace(/\/+$/, '');
    const workerUrl = configuredDefault || getHubState().workerUrl;
    if (!workerUrl) {
      setStatus(
        'Feedback relay not connected yet. Deploy worker/ and set its URL in the Edge API bar (or data-worker-url on the form).',
        'err'
      );
      return;
    }

    // Optional Cloudflare Turnstile token (if widget is added in production)
    const turnstileInput = form.querySelector('input[name="cf-turnstile-response"]');
    const turnstileToken = turnstileInput ? turnstileInput.value.trim() : '';

    submitBtn.disabled = true;
    setStatus('Sending securely…', 'idle');

    try {
      const res = await fetch(`${workerUrl}/v1/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          replyEmail: replyEmail || null,
          message,
          pageUrl: window.location.href,
          elapsedMs: Date.now() - loadedAt,
          company: hpEl ? hpEl.value : '',
          turnstileToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(data.error || `Could not send feedback (HTTP ${res.status}).`, 'err');
        return;
      }

      try {
        localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
      } catch {
        // ignore
      }
      form.reset();
      countEl.textContent = '0 / 2000';
      if (window.turnstile && typeof window.turnstile.reset === 'function') {
        try { window.turnstile.reset(); } catch { /* ignore */ }
      }
      setStatus('Thanks! Your feedback was delivered safely.', 'ok');
    } catch {
      setStatus('Network or CORS error while sending feedback. Check your Worker URL & ALLOWED_ORIGINS.', 'err');
    } finally {
      submitBtn.disabled = false;
    }
  });
}
