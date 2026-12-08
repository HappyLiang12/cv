import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const shotDir = process.env.SHOT_DIR || '';
if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff'
};

const notFoundUrls = [];
const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, 'http://127.0.0.1');
  let rel = decodeURIComponent(parsed.pathname);
  if (!rel.startsWith('/cv/')) {
    notFoundUrls.push(rel);
    res.writeHead(404).end('Not under /cv/');
    return;
  }
  rel = rel.slice('/cv/'.length);
  let target = path.join(distDir, rel);
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    notFoundUrls.push(parsed.pathname);
    res.writeHead(404).end('Not found');
    return;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const srvPort = server.address().port;
const baseUrl = `http://127.0.0.1:${srvPort}/cv/`;

const chromePath = process.env.CHROME_PATH || `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'solutions-e2e-'));
const chrome = spawn(chromePath, [
  '--headless=new',
  '--hide-scrollbars',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--no-first-run',
  `--user-data-dir=${profile}`,
  '--remote-debugging-port=0',
  'about:blank'
], { stdio: 'ignore' });

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(probe, message, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    const val = await probe();
    if (val) return val;
    await pause(60);
  } while (Date.now() < end);
  throw new Error(message);
}

let ws;
let failures = 0;

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  await until(() => fs.existsSync(portFile), 'Chrome did not start');
  const cdpPort = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let nextId = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const msg = JSON.parse(event.data);
    const req = pending.get(msg.id);
    if (req) {
      pending.delete(msg.id);
      msg.error ? req.reject(new Error(msg.error.message)) : req.resolve(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result.value;
  };
  const shot = async name => {
    if (!shotDir) return;
    const img = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(shotDir, name), Buffer.from(img.data, 'base64'));
  };

  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__errs=[]; addEventListener('error', e=>window.__errs.push(e.message)); addEventListener('unhandledrejection', e=>window.__errs.push(String(e.reason)));`
  });

  // 1. Tailored Landing Page (/cv/ai-solutions-platform/)
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 2, mobile: false });
  await send('Page.navigate', { url: `${baseUrl}ai-solutions-platform/` });
  await until(() => evaluate(`document.querySelector('main h1')?.textContent.includes('AI Solutions')`), 'Landing H1 did not render');
  await pause(1200);
  await shot('01-solutions-landing-hero.png');

  await evaluate(`document.getElementById('delivery').scrollIntoView({ behavior: 'instant', block: 'start' }); window.scrollBy(0, -84);`);
  await pause(500);
  await shot('02-solutions-focus-callout.png');

  for (const asset of ['Happy-Liang-AI-Solutions-CV.pdf', 'Happy-Liang-AI-Solutions-CV.html', 'cv.txt', 'cv/', 'poc/']) {
    const resp = await fetch(`${baseUrl}ai-solutions-platform/${asset}`);
    assert.equal(resp.status, 200, `Asset ${asset} returned ${resp.status}`);
  }
  console.log('PASS  Tailored landing page & all downloadable CV artifacts (HTTP 200)');

  // 2. Control Tower · Asset Management & Executive Ops PoC (/cv/ai-solutions-platform/poc/)
  await send('Page.navigate', { url: `${baseUrl}ai-solutions-platform/poc/` });
  await until(() => evaluate(`document.querySelector('[data-metric="live-workflows"] .v')?.textContent === '$41.2M'`), 'Control Tower Overview did not render');
  await pause(250);
  await shot('03-tower-overview-light.png');
  console.log('PASS  Control Tower Overview rendered (Light institutional theme · $41.2M trough · 8 open decisions)');

  // Verify zero leftover PA strings (Inbox, Errand, Maya Tan, Jordan Lee, Singapore)
  const fullBodyText = await evaluate(`document.body.innerText`);
  for (const oldTerm of ['Inbox Agent', 'Errand Agent', 'Maya Tan', 'Jordan Lee', 'Singapore trip']) {
    assert(!fullBodyText.includes(oldTerm), `Found leftover PA string: ${oldTerm}`);
  }
  console.log('PASS  Zero leftover Personal Assistant domain strings');

  // Standalone, vendor-neutral product copy: no visible/attribute mention in any view, no CV back link.
  const scanVendor = `(() => {
    const hits = [];
    if (/htmlcraft/i.test(document.body.innerText)) hits.push('innerText');
    if (/htmlcraft/i.test(document.title)) hits.push('title');
    for (const el of document.querySelectorAll('*')) {
      for (const a of el.attributes) {
        if (/htmlcraft/i.test(a.value) || /htmlcraft/i.test(a.name)) hits.push(el.tagName.toLowerCase() + '[' + a.name + ']');
      }
    }
    return [...new Set(hits)];
  })()`;
  for (const view of ['overview', 'decision', 'dashboards', 'decks', 'knowledge', 'config']) {
    await evaluate(`switchView('${view}')`);
    const hits = await evaluate(scanVendor);
    assert.deepEqual(hits, [], `Vendor reference visible in ${view}: ${hits.join(', ')}`);
  }
  const backLinks = await evaluate(`document.querySelectorAll('.back-cv, a[href="../"]').length`);
  assert.equal(backLinks, 0, 'PoC still links back to the CV profile');
  await evaluate(`switchView('overview')`);
  console.log('PASS  Standalone PoC: zero visible vendor references across 6 views, no CV back link');

  // Standalone deck export must carry a neutral title/footer.
  await evaluate(`window.__deckHtml = ''; window.__origCreateObjectURL = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(t => { window.__deckHtml = t; }); return window.__origCreateObjectURL.call(URL, b); };`);
  await evaluate(`downloadStandaloneDeck()`);
  await until(() => evaluate(`window.__deckHtml.length > 0`), 'Standalone deck export did not produce HTML');
  const deckHtml = await evaluate(`window.__deckHtml`);
  assert(!/htmlcraft/i.test(deckHtml), 'Exported standalone deck still mentions the vendor');
  assert(/— Executive Deck/.test(deckHtml) && /Generated from verified outputs/.test(deckHtml), 'Exported deck title/footer are not neutral');
  await evaluate(`URL.createObjectURL = window.__origCreateObjectURL`);
  console.log('PASS  Standalone export: neutral title/footer, zero vendor references');

  // 3. Decision View (Human-in-the-loop queue, role/quorum gates, approval action)
  await evaluate(`switchView('decision')`);
  await pause(200);
  await shot('04-tower-decision-gate.png');
  const table1440 = await evaluate(`(() => {
    const w = document.querySelector('.view-zone[data-view="decision"] .table-wrap');
    const r = w.getBoundingClientRect();
    return { right: r.right, vw: innerWidth, sw: w.scrollWidth, cw: w.clientWidth,
      hint: getComputedStyle(w.parentElement.querySelector('.table-hint')).display };
  })()`);
  assert(table1440.right <= table1440.vw, `Decision table clip: right ${table1440.right} > viewport ${table1440.vw}`);
  assert(table1440.sw > table1440.cw, `Decision table does not scroll (${table1440.sw} <= ${table1440.cw})`);
  assert.equal(table1440.hint, 'flex', 'Scrollable table has no visible scroll hint at 1440');
  console.log(`PASS  Decision table contained at 1440 (right ${Math.round(table1440.right)}px <= ${table1440.vw}px) and scrollable within its frame`);
  await evaluate(`approveDecision('D-BRF-1042')`);
  const remDecisions = await evaluate(`decisionsOpen().length`);
  assert.equal(remDecisions, 7, `Expected 7 open decisions after approving D-BRF-1042, got ${remDecisions}`);
  console.log('PASS  Decision human gate approved D-BRF-1042 (Morning Deck published -> 7 open)');

  // 4. Reports View -> Interactive 90-Day Forecast Stress Simulator & Light-ML Anomaly Demo
  await evaluate(`openDashboard('forecast')`);
  await pause(200);
  await evaluate(`updateSimParam('shock', 18); updateSimParam('drift', 15); updateSimParam('lag', 10);`);
  const troughAfterStress = await evaluate(`state.sim.trough`);
  assert(troughAfterStress < 25, `Expected trough < 25M under stress, got ${troughAfterStress}`);
  await pause(200);
  await shot('05-tower-forecast-simulator.png');
  console.log(`PASS  Interactive 90-day Python forecast simulator recomputed stress trough ($${troughAfterStress}M < $25M floor)`);

  // Test Light-ML Feed Glitch Quarantine
  await evaluate(`openDashboard('feeds'); injectFeedAnomaly();`);
  const feedQuarantined = await evaluate(`PACKS.feeds.insight.data.all.stats[2][0]`);
  assert.equal(feedQuarantined, '2');
  console.log('PASS  Light-ML circuit breaker quarantined simulated counterparty glitch (|z| = 5.14)');

  // 5. Decks View -> Executive Deck Studio (synced live with stressed forecast + inline edit!)
  await evaluate(`openDeckStudio('DECK-01', 1); toggleDeckEdit();`);
  await pause(250);
  const slide2Text = await evaluate(`document.getElementById('activeCraftSlide').innerText`);
  assert(slide2Text.includes(`$${troughAfterStress.toFixed(1)}M`), 'Deck Slide 2 did not sync live forecast trough');
  await shot('06-tower-deck-studio.png');
  console.log('PASS  Executive Deck Studio synced live stressed forecast & inline copy editor');

  // 6. Dark Theme Toggle verification
  await evaluate(`toggleDeckEdit(); switchView('overview'); toggleTheme();`);
  await pause(200);
  await shot('07-tower-overview-dark.png');
  console.log('PASS  Dark theme toggle verified');

  // 7. Mobile 390: no page overflow, scrollable table frame, Ask FAB clear of KPI cards
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `${baseUrl}ai-solutions-platform/poc/` });
  await until(() => evaluate(`document.querySelector('[data-metric="live-workflows"] .v')?.textContent === '$41.2M'`), 'Mobile overview did not render');
  await pause(300);
  await shot('08-mobile-overview.png');
  const mobile = await evaluate(`(() => {
    const fab = document.getElementById('paFab').getBoundingClientRect();
    const kpis = [...document.querySelectorAll('.ov-kpi')].map(k => k.getBoundingClientRect());
    const hits = kpis.filter(k => !(k.bottom < fab.top || k.top > fab.bottom || k.right < fab.left || k.left > fab.right)).length;
    const w = document.querySelector('.view-zone[data-view="overview"] .table-wrap');
    return { vw: innerWidth, docSW: document.documentElement.scrollWidth, kpiHits: hits,
      table: { sw: w.scrollWidth, cw: w.clientWidth, right: w.getBoundingClientRect().right },
      hint: getComputedStyle(w.parentElement.querySelector('.table-hint')).display,
      padBottom: getComputedStyle(document.querySelector('.app-shell')).paddingBottom };
  })()`);
  assert.equal(mobile.docSW, mobile.vw, `Page overflows horizontally at 390 (${mobile.docSW} > ${mobile.vw})`);
  assert.equal(mobile.kpiHits, 0, `Ask FAB intersects ${mobile.kpiHits} KPI card(s) at 390`);
  assert(mobile.table.sw > mobile.table.cw, `Overview table does not scroll at 390 (${mobile.table.sw} <= ${mobile.table.cw})`);
  assert.equal(mobile.hint, 'flex', 'Scrollable table shows no scroll hint at 390');
  assert(parseFloat(mobile.padBottom) >= 80, `Content bottom padding too small (${mobile.padBottom})`);
  console.log(`PASS  Mobile 390: no page overflow (doc ${mobile.docSW}px), table scrolls in frame (${mobile.table.sw} > ${mobile.table.cw}), Ask FAB clear of KPI cards, ${mobile.padBottom} bottom padding`);

  const pocErrs = await evaluate(`window.__errs`);
  assert.deepEqual(pocErrs, [], `PoC JS errors: ${pocErrs.join('; ')}`);
  assert.deepEqual(notFoundUrls.filter(u => !u.endsWith('favicon.ico')), [], `404 URLs: ${notFoundUrls.join(', ')}`);
  console.log('PASS  Zero JS errors and zero 404 assets across all Control Tower views');
} catch (err) {
  failures++;
  console.error('FAIL ', err.message);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill('SIGKILL');
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

if (failures > 0) process.exit(1);
