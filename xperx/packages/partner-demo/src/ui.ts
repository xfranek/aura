export const appCss = `
* { box-sizing: border-box; margin: 0; }

:root {
  --bg: #111;
  --surface: #1a1a1a;
  --border: #2a2a2a;
  --text: #e5e5e5;
  --muted: #888;
  --green: #4ade80;
  --red: #f87171;
  --yellow: #fbbf24;
  --blue: #60a5fa;
  --radius: 8px;
  --mono: "SF Mono", "Fira Code", "Cascadia Code", Consolas, monospace;
}

body {
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  padding: 1rem;
  max-width: 1400px;
  margin: 0 auto;
}

a { color: var(--blue); text-decoration: none; }
a:hover { text-decoration: underline; }

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 0;
  margin-bottom: 1rem;
  border-bottom: 1px solid var(--border);
}

.header h1 {
  font-size: 1rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.header h1 span {
  color: var(--muted);
  font-weight: 400;
}

.status-bar {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 12px;
  color: var(--muted);
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.dot.green { background: var(--green); }
.dot.red { background: var(--red); }
.dot.yellow { background: var(--yellow); }

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem;
}

.panel h2 {
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  margin-bottom: 0.75rem;
}

.full-width { grid-column: 1 / -1; }

label {
  display: block;
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 0.25rem;
}

input, textarea, select {
  width: 100%;
  padding: 0.5rem 0.6rem;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  color: var(--text);
  font-family: var(--mono);
  font-size: 13px;
}

input:focus, textarea:focus, select:focus {
  outline: none;
  border-color: var(--blue);
}

.field { margin-bottom: 0.6rem; }

.row {
  display: flex;
  gap: 0.5rem;
}

.row > .field { flex: 1; }

form { display: contents; }

button, .btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 0.5rem 0.85rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 120ms, border-color 120ms;
}

button:hover { background: #252525; border-color: #3a3a3a; }

button.primary {
  background: var(--blue);
  border-color: var(--blue);
  color: #000;
  font-weight: 600;
}

button.primary:hover { background: #7bb8fc; }

button.ghost {
  background: transparent;
  border-color: var(--green);
  color: var(--green);
}

button.ghost:hover { background: rgba(74, 222, 128, 0.1); }

button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.btn-row {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.feedback {
  min-height: 1.2rem;
  font-size: 12px;
  margin-top: 0.35rem;
}

.feedback[data-tone="success"] { color: var(--green); }
.feedback[data-tone="error"] { color: var(--red); }
.feedback[data-tone="warning"] { color: var(--yellow); }

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  padding: 0.5rem 0.5rem;
  border-bottom: 1px solid var(--border);
}

td {
  padding: 0.5rem;
  border-bottom: 1px solid rgba(255,255,255,0.04);
  vertical-align: top;
}

.mono {
  font-family: var(--mono);
  font-size: 12px;
  word-break: break-all;
}

.pill {
  display: inline-block;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}

.pill.green { background: rgba(74, 222, 128, 0.15); color: var(--green); }
.pill.red { background: rgba(248, 113, 113, 0.15); color: var(--red); }
.pill.yellow { background: rgba(251, 191, 36, 0.15); color: var(--yellow); }

.card {
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: rgba(255,255,255,0.02);
  margin-bottom: 0.5rem;
}

.card header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.35rem;
}

.card h3 {
  font-size: 13px;
  font-weight: 600;
}

.card-meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.4rem;
  margin-top: 0.4rem;
}

.card-meta-item {
  font-size: 12px;
}

.card-meta-item span {
  color: var(--muted);
  display: block;
  font-size: 11px;
}

.card-meta-item strong {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  word-break: break-all;
}

.empty {
  color: var(--muted);
  font-size: 13px;
  padding: 0.5rem 0;
}

details summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--muted);
  margin-top: 0.35rem;
}

details pre {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.5rem;
  margin-top: 0.35rem;
  font-size: 11px;
  overflow-x: auto;
  white-space: pre-wrap;
}

.table-wrap { overflow-x: auto; }

.trace-row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 12px;
  margin: 0.25rem 0;
}

.trace-row .trace-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.trace-row .trace-dot.waiting { background: var(--yellow); animation: pulse 1.5s ease-in-out infinite; }
.trace-row .trace-dot.matched { background: var(--green); }
.trace-row .trace-dot.timeout { background: var(--muted); }

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

button.danger {
  background: rgba(248, 113, 113, 0.15);
  border-color: var(--red);
  color: var(--red);
  font-weight: 600;
}

button.danger:hover { background: rgba(248, 113, 113, 0.25); }

button.success {
  background: rgba(74, 222, 128, 0.15);
  border-color: var(--green);
  color: var(--green);
  font-weight: 600;
}

button.success:hover { background: rgba(74, 222, 128, 0.25); }

details.config-section {
  padding: 1rem;
}

details.config-section summary {
  cursor: pointer;
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  user-select: none;
  padding: 0;
}

details.config-section summary:hover {
  color: var(--text);
}

.config-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
  margin-top: 1rem;
}

.config-grid .panel {
  margin: 0;
}

#transfer-history .card {
  padding: 0.5rem;
  margin-bottom: 0.35rem;
}

@media (max-width: 800px) {
  .grid { grid-template-columns: 1fr; }
  .row { flex-direction: column; }
  .config-grid { grid-template-columns: 1fr; }
}
`;

function baseDocument(title: string, content: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="stylesheet" href="/app.css" />
  </head>
  <body>
    ${content}
    <script type="module" src="/app.js"></script>
  </body>
</html>`;
}

export function renderLandingPage(): string {
  return renderConsolePage();
}

export function renderConsolePage(): string {
  return baseDocument(
    "xPerx Partner Demo",
    `
      <div class="header">
        <h1>xPerx <span>partner demo</span></h1>
        <div class="status-bar" id="status-bar"></div>
      </div>

      <div class="grid">
        <div class="panel">
          <h2>Transfer</h2>
          <div id="transfer-info"></div>
          <div class="field">
            <label for="transfer-amount">Amount (raw)</label>
            <input id="transfer-amount" value="10000000000000000000" />
          </div>
          <div class="btn-row">
            <button class="danger" id="tx-revoke" type="button">Sell (A\u2192B)</button>
            <button class="success" id="tx-reactivate" type="button">Buy (B\u2192A)</button>
          </div>
          <div class="feedback" id="transfer-feedback"></div>
          <div id="transfer-history"></div>
        </div>

        <div class="panel">
          <h2>Entitlements</h2>
          <div id="entitlement-list"></div>
        </div>

        <div class="panel full-width">
          <h2>Webhook Inbox</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Sig</th>
                  <th>Projection</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody id="webhook-table"></tbody>
            </table>
          </div>
        </div>

        <details class="panel full-width config-section">
          <summary>Configuration</summary>
          <div style="margin-top: 1rem;">
            <div class="config-grid">
              <div class="panel" id="connect-panel">
                <h2>Connect</h2>
                <form id="connect-form">
                  <div class="field">
                    <label for="backend-base-url">Backend URL</label>
                    <input id="backend-base-url" name="backendBaseUrl" placeholder="http://localhost:3000/v1" />
                  </div>
                  <div class="field">
                    <label for="partner-secret-key">Partner secret key</label>
                    <input id="partner-secret-key" name="partnerSecretKey" placeholder="sk_live_..." />
                  </div>
                  <div class="btn-row">
                    <button class="primary" type="submit">Connect</button>
                    <button class="ghost" type="button" id="connect-seeded">Seeded</button>
                  </div>
                </form>
                <div class="feedback" id="connect-feedback"></div>
              </div>

              <div class="panel">
                <h2>Webhook</h2>
                <form id="register-form">
                  <div class="field">
                    <label for="webhook-url">Webhook URL</label>
                    <input id="webhook-url" name="webhookUrl" placeholder="http://localhost:4000/webhook" />
                  </div>
                  <div class="btn-row">
                    <button class="primary" type="submit">Register</button>
                  </div>
                </form>
                <div class="feedback" id="register-feedback"></div>
              </div>
            </div>
          </div>
        </details>
      </div>
    `
  );
}

export const appJs = `
const byId = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatJson(value) {
  return escapeHtml(JSON.stringify(value, null, 2));
}

function setFeedback(id, tone, message) {
  const node = byId(id);
  if (!node) return;
  node.dataset.tone = tone;
  node.textContent = message;
}

async function postJson(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  let json = null;
  try { json = await response.json(); } catch { json = null; }

  if (!response.ok) {
    const message = json?.error?.message || json?.message || "Request failed";
    throw new Error(message);
  }

  return json;
}

function short(addr) {
  if (!addr) return "-";
  return addr.slice(0, 6) + "\\u2026" + addr.slice(-4);
}

function renderStatusBar(state) {
  const node = byId("status-bar");
  if (!node) return;

  const items = [
    { label: state.config.backendBaseUrl, ok: true },
    { label: "Auth", ok: state.config.hasPartnerSecretKey },
    { label: "Webhook", ok: state.config.hasWebhookSecret },
    { label: "Chain", ok: state.transfer.enabled, warn: true },
  ];

  node.innerHTML = items.map((item) => {
    const color = item.ok ? "green" : item.warn ? "yellow" : "red";
    return \`<div class="status-item"><div class="dot \${color}"></div> \${escapeHtml(item.label)}</div>\`;
  }).join("");
}

function renderTransferInfo(state) {
  const node = byId("transfer-info");
  if (!node) return;

  const revokeBtn = byId("tx-revoke");
  const reactivateBtn = byId("tx-reactivate");
  if (revokeBtn) revokeBtn.disabled = !state.transfer.enabled;
  if (reactivateBtn) reactivateBtn.disabled = !state.transfer.enabled;

  if (!state.transfer.enabled) {
    node.innerHTML = '<div class="empty">Set DEMO_RPC_URL, DEMO_WALLET_A_KEY, DEMO_WALLET_B_KEY, DEMO_TOKEN_ADDRESS</div>';
    return;
  }

  node.innerHTML = \`<div style="font-size:12px;color:var(--muted);margin-bottom:0.5rem">
    A: <span class="mono">\${escapeHtml(short(state.transfer.walletA))}</span>
    &nbsp; B: <span class="mono">\${escapeHtml(short(state.transfer.walletB))}</span>
    &nbsp; Token: <span class="mono">\${escapeHtml(short(state.transfer.tokenAddress))}</span>
  </div>\`;
}

function renderWebhookTable(state) {
  const node = byId("webhook-table");
  if (!node) return;

  if (!state.inbox.length) {
    node.innerHTML = '<tr><td colspan="4" class="empty">No webhook deliveries yet.</td></tr>';
    return;
  }

  node.innerHTML = state.inbox.map((entry) => \`<tr>
    <td>
      <div>\${escapeHtml(entry.eventType || "unknown")}</div>
      <div class="mono">\${escapeHtml(entry.webhookEventId || "-")}</div>
    </td>
    <td><span class="pill \${entry.verificationStatus === "valid" ? "green" : "red"}">\${escapeHtml(entry.verificationStatus)}</span></td>
    <td>
      <span class="pill \${entry.applyStatus === "applied" ? "green" : entry.applyStatus === "ignored" ? "yellow" : "red"}">\${escapeHtml(entry.applyStatus)}</span>
      <div class="mono">\${escapeHtml(entry.projectionKey || "")}</div>
    </td>
    <td>
      <div>\${new Date(entry.receivedAt).toLocaleTimeString()}</div>
      <details><summary>payload</summary><pre class="mono">\${formatJson(entry.parsedPayload || entry.rawBody)}</pre></details>
    </td>
  </tr>\`).join("");
}

function renderEntitlements(state) {
  const node = byId("entitlement-list");
  if (!node) return;

  if (!state.entitlements.length) {
    node.innerHTML = '<div class="empty">No entitlements projected yet.</div>';
    return;
  }

  node.innerHTML = state.entitlements.map((e) => \`<div class="card">
    <header>
      <h3>\${escapeHtml(e.perkId)}</h3>
      <span class="pill \${e.status === "active" ? "green" : "red"}">\${escapeHtml(e.status)}</span>
    </header>
    <div class="card-meta">
      <div class="card-meta-item"><span>User</span><strong>\${escapeHtml(e.partnerUserKey)}</strong></div>
      <div class="card-meta-item"><span>Claim</span><strong>\${escapeHtml(e.claimId)}</strong></div>
      <div class="card-meta-item"><span>Attestation</span><strong>\${escapeHtml(e.attestationUid)}</strong></div>
      <div class="card-meta-item"><span>Wallet</span><strong>\${escapeHtml(e.walletAddress)}</strong></div>
      <div class="card-meta-item"><span>Prev claim</span><strong>\${escapeHtml(e.previousClaimId || "-")}</strong></div>
      <div class="card-meta-item"><span>Updated</span><strong>\${new Date(e.updatedAt).toLocaleString()}</strong></div>
    </div>
  </div>\`).join("");
}

function formatElapsed(ms) {
  if (ms < 1000) return ms + "ms";
  return (ms / 1000).toFixed(1) + "s";
}

function renderTransferHistory(state) {
  const node = byId("transfer-history");
  if (!node) return;

  if (!state.simulations.length) return;

  node.innerHTML = state.simulations.map((e) => {
    const t = e.trace;
    let traceHtml = "";
    if (t && t.status !== "error") {
      if (t.status === "matched") {
        traceHtml = \`<div class="trace-row"><div class="trace-dot matched"></div> Webhook received in \${formatElapsed(t.elapsedMs)}</div>\`;
      } else if (t.status === "timeout") {
        traceHtml = '<div class="trace-row"><div class="trace-dot timeout"></div> No webhook after 30s</div>';
      } else {
        traceHtml = '<div class="trace-row"><div class="trace-dot waiting"></div> Waiting for webhook...</div>';
      }
    }
    return \`<div class="card">
      <header>
        <h3>\${new Date(e.requestedAt).toLocaleTimeString()}</h3>
        <span class="pill \${e.ok ? "green" : "red"}">\${e.ok ? "sent" : "error"}</span>
      </header>
      \${traceHtml}
      \${e.errorMessage ? \`<div style="color:var(--red);font-size:12px">\${escapeHtml(e.errorMessage)}</div>\` : ""}
      <details><summary>detail</summary><pre class="mono">\${formatJson({ request: e.request, response: e.response })}</pre></details>
    </div>\`;
  }).join("");

  scheduleTracePolling(state);
}

function hydrateForms(state) {
  const baseInput = byId("backend-base-url");
  if (baseInput) baseInput.value = state.config.backendBaseUrl || "";

  const webhookInput = byId("webhook-url");
  if (webhookInput) {
    webhookInput.value = state.config.registeredWebhookUrl || state.config.suggestedWebhookUrl;
  }

  const seededButton = byId("connect-seeded");
  if (seededButton) seededButton.disabled = !state.seeded.available;
}

async function refreshState() {
  const response = await fetch("/api/state");
  const state = await response.json();
  hydrateForms(state);
  renderStatusBar(state);
  renderTransferInfo(state);
  renderWebhookTable(state);
  renderEntitlements(state);
  renderTransferHistory(state);
  return state;
}

function attachActions() {
  byId("connect-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFeedback("connect-feedback", "", "Connecting...");
    try {
      await postJson("/api/connect", {
        mode: "manual",
        backendBaseUrl: byId("backend-base-url")?.value,
        partnerSecretKey: byId("partner-secret-key")?.value,
      });
      setFeedback("connect-feedback", "success", "Connected.");
      await refreshState();
    } catch (err) { setFeedback("connect-feedback", "error", err.message); }
  });

  byId("connect-seeded")?.addEventListener("click", async () => {
    setFeedback("connect-feedback", "", "Connecting seeded...");
    try {
      await postJson("/api/connect", {
        mode: "seeded",
        backendBaseUrl: byId("backend-base-url")?.value,
      });
      setFeedback("connect-feedback", "success", "Connected (seeded).");
      await refreshState();
    } catch (err) { setFeedback("connect-feedback", "error", err.message); }
  });

  byId("register-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFeedback("register-feedback", "", "Registering...");
    try {
      const result = await postJson("/api/register-webhook", {
        webhookUrl: byId("webhook-url")?.value,
      });
      setFeedback("register-feedback", "success", \`Registered. Secret: \${result.webhookSecretPreview}\`);
      await refreshState();
    } catch (err) { setFeedback("register-feedback", "error", err.message); }
  });

  async function sendTransfer(direction) {
    const label = direction === "revoke" ? "Selling A\\u2192B..." : "Buying B\\u2192A...";
    setFeedback("transfer-feedback", "", label);
    try {
      const result = await postJson("/api/transfer", {
        direction,
        amount: byId("transfer-amount")?.value || "10000000000000000000",
      });
      const hashShort = result.hash ? result.hash.slice(0, 10) + "\\u2026" : "";
      setFeedback("transfer-feedback", "success", \`Confirmed \${hashShort}\`);
      await refreshState();
    } catch (err) { setFeedback("transfer-feedback", "error", err.message); }
  }

  byId("tx-revoke")?.addEventListener("click", () => sendTransfer("revoke"));
  byId("tx-reactivate")?.addEventListener("click", () => sendTransfer("reactivate"));
}

let tracePollTimer = null;
function scheduleTracePolling(state) {
  if (tracePollTimer) { clearTimeout(tracePollTimer); tracePollTimer = null; }
  const hasWaiting = state.simulations.some((s) => s.trace && s.trace.status === "waiting");
  if (hasWaiting) {
    tracePollTimer = setTimeout(async () => {
      try { await refreshState(); } catch {}
    }, 2000);
  }
}

async function boot() {
  try {
    await refreshState();
    attachActions();
  } catch (err) {
    setFeedback("connect-feedback", "error", err.message || "Failed to load state.");
  }
}

boot();
`;
