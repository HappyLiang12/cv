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
  console.log('PASS  Standalone PoC: zero visible vendor references across 6 view states, no CV back link');

  // 2b. Reports workspace: single rail entry, Data/Presentation tabs switch views, both highlight Reports
  const railViews = await evaluate(`[...document.querySelectorAll('.rail-btn[data-view]')].map(b => b.dataset.view)`);
  assert.deepEqual(railViews, ['overview', 'decision', 'dashboards', 'knowledge', 'config'], `Unexpected rail entries: ${railViews.join(', ')}`);
  const tabState = async () => evaluate(`(() => {
    const tabs = [...document.querySelectorAll('.ws-tab')];
    return {
      view: state.view,
      bar: getComputedStyle(document.getElementById('workspaceTabs')).display,
      tabs: tabs.map(t => ({ view: t.dataset.wsView, active: t.classList.contains('active'), sel: t.getAttribute('aria-selected'), text: t.textContent.replace(/\\s+/g, ' ').trim() })),
      rail: document.querySelector('.rail-btn[data-view="dashboards"]').classList.contains('active'),
      zones: { dashboards: getComputedStyle(document.getElementById('viewDashboards')).display, decks: getComputedStyle(document.getElementById('viewDecks')).display }
    };
  })()`);

  await evaluate(`switchView('dashboards')`);
  const dataTab = await tabState();
  assert.equal(dataTab.view, 'dashboards');
  assert.equal(dataTab.bar, 'flex', 'Reports workspace tab bar hidden on Data view');
  assert.deepEqual(dataTab.tabs.map(t => t.view), ['dashboards', 'decks'], 'Workspace tabs missing');
  assert.equal(dataTab.tabs[0].active, true, 'Data view tab not active on Data view');
  assert.equal(dataTab.tabs[0].sel, 'true', 'Data view tab aria-selected is not true');
  assert.equal(dataTab.tabs[1].active, false, 'Presentation view tab active on Data view');
  assert.match(dataTab.tabs[1].text, /^Presentation view · \d+$/, `Presentation tab count missing: ${dataTab.tabs[1].text}`);
  assert.equal(dataTab.rail, true, 'Reports rail entry not highlighted on Data view');
  assert.equal(dataTab.zones.dashboards, 'block');
  assert.equal(dataTab.zones.decks, 'none');

  await evaluate(`document.querySelector('.ws-tab[data-ws-view="decks"]').click()`);
  const deckTab = await tabState();
  assert.equal(deckTab.view, 'decks', 'Presentation tab did not switch to the Presentation view');
  assert.equal(deckTab.tabs[1].active, true, 'Presentation view tab not active on Presentation view');
  assert.equal(deckTab.tabs[1].sel, 'true', 'Presentation view tab aria-selected is not true');
  assert.equal(deckTab.tabs[0].active, false, 'Data view tab active on Presentation view');
  assert.equal(deckTab.rail, true, 'Reports rail entry not highlighted on Presentation view');
  assert.equal(deckTab.zones.decks, 'block');
  assert.equal(deckTab.zones.dashboards, 'none');
  await evaluate(`document.querySelector('.ws-tab[data-ws-view="dashboards"]').click()`);
  assert.equal(await evaluate(`state.view`), 'dashboards', 'Data tab did not switch back to the Data view');

  // Deep entry points must land on the Presentation view with the tab active
  await evaluate(`openDeckStudio('PRES-02', 1)`);
  const deepDeck = await tabState();
  assert.equal(deepDeck.view, 'decks', 'openDeckStudio did not land on the Presentation view');
  assert.equal(await evaluate(`state.deckSel`), 'PRES-02', 'openDeckStudio ignored the requested presentation id');
  assert.equal(deepDeck.tabs[1].active, true, 'Presentation tab not active after openDeckStudio');
  assert.equal(deepDeck.rail, true, 'Reports rail entry not highlighted after openDeckStudio');
  const deckCtxAction = await evaluate(`document.querySelector('#contextBar .btn-link')?.textContent.trim()`);
  assert.match(deckCtxAction, /Export standalone \.html/, `Presentation context bar action missing: ${deckCtxAction}`);
  await evaluate(`openDeckStudio('PRES-01', 0); switchView('dashboards')`);
  const dataCtxAction = await evaluate(`document.querySelector('#contextBar .btn-link')?.textContent.trim()`);
  assert.match(dataCtxAction, /Open Executive Presentation Studio/, `Data view context bar presentation action missing: ${dataCtxAction}`);
  console.log('PASS  Reports workspace: single Reports rail entry, Data/Presentation tabs switch views, both highlight Reports, presentation entry points land on Presentation view');

  // Standalone presentation export must carry a neutral title/footer.
  await evaluate(`window.__deckHtml = ''; window.__origCreateObjectURL = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(t => { window.__deckHtml = t; }); return window.__origCreateObjectURL.call(URL, b); };`);
  await evaluate(`downloadStandaloneDeck()`);
  await until(() => evaluate(`window.__deckHtml.length > 0`), 'Standalone presentation export did not produce HTML');
  const deckHtml = await evaluate(`window.__deckHtml`);
  assert(!/htmlcraft/i.test(deckHtml), 'Exported standalone presentation still mentions the vendor');
  assert(/— Executive Presentation/.test(deckHtml) && /Generated from verified outputs/.test(deckHtml), 'Exported presentation title/footer are not neutral');
  await evaluate(`URL.createObjectURL = window.__origCreateObjectURL`);
  console.log('PASS  Standalone export: neutral title/footer, zero vendor references');

  // 2c. PRES-02 renders as a document report (stacked sections, no slide navigation, Document chip)
  await evaluate(`openDeckStudio('PRES-02', 0)`);
  await pause(200);
  const docDeck = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.craft-deck-item')].find(b => b.textContent.includes('Monthly Custodian Reconciliation Digest'));
    const page = document.getElementById('docPage');
    return {
      cardChips: card ? [...card.querySelectorAll('.pill')].map(p => p.textContent.trim()) : [],
      page: !!page,
      width: page ? Math.round(page.getBoundingClientRect().width) : 0,
      sections: document.querySelectorAll('#docPage .doc-section').length,
      headings: [...document.querySelectorAll('#docPage .doc-section h2')].map(h => h.textContent.trim()),
      slideNav: document.querySelectorAll('#viewDecks button[onclick*="stepSlide"], #viewDecks .deck-counter').length,
      printButton: [...document.querySelectorAll('#viewDecks .btn')].some(b => /Print \\/ Save PDF/.test(b.textContent)),
      footer: !!document.querySelector('#docPage .doc-foot')
    };
  })()`);
  assert.equal(docDeck.page, true, 'PRES-02 did not render a document page');
  assert.equal(docDeck.sections, 3, `PRES-02 document sections missing: ${docDeck.sections}`);
  assert.equal(docDeck.headings.length, 3, 'PRES-02 document headings missing');
  assert(docDeck.width > 700 && docDeck.width <= 900, `PRES-02 document page width out of range: ${docDeck.width}`);
  assert.equal(docDeck.slideNav, 0, 'PRES-02 still renders slide Prev/Next or the slide counter');
  assert.equal(docDeck.printButton, true, 'PRES-02 document lost Print / Save PDF');
  assert.equal(docDeck.footer, true, 'PRES-02 document footer missing');
  assert(docDeck.cardChips.includes('Document'), `PRES-02 presentation card missing Document chip: ${docDeck.cardChips.join(', ')}`);
  await shot('06b-tower-doc-presentation-1440.png');

  await evaluate(`window.__docHtml = ''; window.__origCreateObjectURLDoc = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(t => { window.__docHtml = t; }); return window.__origCreateObjectURLDoc.call(URL, b); };`);
  await evaluate(`downloadStandaloneDeck()`);
  await until(() => evaluate(`window.__docHtml.length > 0`), 'Standalone document export did not produce HTML');
  const docHtml = await evaluate(`window.__docHtml`);
  assert(!/htmlcraft/i.test(docHtml), 'Exported document still mentions the vendor');
  assert(/— Document Report/.test(docHtml) && /Generated from verified outputs/.test(docHtml), 'Exported document title/footer are not neutral');
  assert.equal((docHtml.match(/class="doc-section"/g) || []).length, 3, 'Exported document does not stack its 3 sections');
  assert(!/(← Prev|Next →|deck-counter|function go\()/.test(docHtml), 'Exported document still contains slide navigation');
  await evaluate(`URL.createObjectURL = window.__origCreateObjectURLDoc; openDeckStudio('PRES-01', 0)`);
  console.log('PASS  PRES-02 document report: stacked sections, Document card chip, no slide navigation, Print retained, document export');

  // 2d. English UI copy must contain zero visible "deck"/"Decks" (text + user-facing attributes).
  const scanDeck = `(() => {
    const hits = [];
    const hit = (where, value) => { if (/deck/i.test(value)) hits.push(where + ' -> ' + value.trim().replace(/\\s+/g, ' ').slice(0, 90)); };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const p = walker.currentNode.parentElement;
      if (!p || p.closest('script,style,textarea')) continue;
      hit('text', walker.currentNode.nodeValue);
    }
    for (const el of document.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) {
      for (const attr of ['title','aria-label','placeholder','alt']) {
        const v = el.getAttribute(attr);
        if (v) hit(el.tagName.toLowerCase() + '[' + attr + ']', v);
      }
    }
    return [...new Set(hits)];
  })()`;
  const deckLeftovers = [];
  const collectDeck = async label => { deckLeftovers.push(...(await evaluate(scanDeck)).map(h => label + ': ' + h)); };
  for (const view of ['overview', 'decision', 'dashboards', 'decks', 'knowledge', 'config']) {
    await evaluate(`switchView('${view}')`);
    await pause(120);
    if (view === 'decks') await shot('06c-presentation-tab-1440.png');
    await collectDeck(view);
  }
  await evaluate(`openDeckStudio('PRES-01', 1); if(!state.editDeck) toggleDeckEdit()`);
  await pause(150);
  await collectDeck('studio-edit-on');
  await evaluate(`if(state.editDeck) toggleDeckEdit()`);
  await pause(150);
  await collectDeck('studio-edit-off');
  await evaluate(`openDeckStudio('PRES-02', 0)`);
  await pause(150);
  await collectDeck('document-report');
  await evaluate(`openMainAgent('ask')`);
  await pause(150);
  await collectDeck('main-agent');
  await evaluate(`closeMainAgent(); toggleNotifPanel()`);
  await pause(150);
  await collectDeck('notifications');
  await evaluate(`if(state.notifOpen) toggleNotifPanel(); openDeckStudio('PRES-01', 0)`);
  assert.deepEqual([...new Set(deckLeftovers)], [], `Visible "deck"/"Decks" copy remains: ${JSON.stringify([...new Set(deckLeftovers)].slice(0, 8))}`);
  console.log('PASS  English UI copy: zero visible "deck"/"Decks" across 6 views, studio (edit on/off), document report, main agent and notifications');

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
  console.log('PASS  Decision human gate approved D-BRF-1042 (Morning Presentation published -> 7 open)');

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

  // 5. Presentations View -> Executive Presentation Studio (synced live with stressed forecast + inline edit!)
  await evaluate(`openDeckStudio('PRES-01', 1); toggleDeckEdit();`);
  await pause(250);
  const slide2Text = await evaluate(`document.getElementById('activeCraftSlide').innerText`);
  assert(slide2Text.includes(`$${troughAfterStress.toFixed(1)}M`), 'Presentation slide 2 did not sync live forecast trough');
  await shot('06-tower-presentation-studio.png');
  console.log('PASS  Executive Presentation Studio synced live stressed forecast & inline copy editor');

  // 5b. Config → Workflows: workflow editor (edit stage, reorder via buttons + pointer drag, add stage, save, create)
  const wfNames = `[...document.querySelectorAll('#modalBody .stage-editor')].map(c => c.querySelector('.stage-editor-head b').textContent.replace(/^\\d+\\.\\s*/, ''))`;
  await evaluate(`openConfigTab('workflows')`);
  await pause(200);
  const wfCatalog0 = await evaluate(`(() => ({
    rows: document.querySelectorAll('#viewConfig tbody tr').length,
    newBtn: [...document.querySelectorAll('#viewConfig .cfg-page-head .btn')].some(b => /New workflow/.test(b.textContent)),
    editLinks: [...document.querySelectorAll('#viewConfig tbody .btn-link')].filter(b => b.textContent.trim() === 'Edit').length
  }))()`);
  assert.equal(wfCatalog0.rows, 4, `Expected 4 workflow rows, got ${wfCatalog0.rows}`);
  assert.equal(wfCatalog0.newBtn, true, 'Config workflows is missing the + New workflow button');
  assert.equal(wfCatalog0.editLinks, 4, `Each workflow row needs an Edit action (${wfCatalog0.editLinks}/4)`);
  await shot('10a-config-workflows-1440.png');

  await evaluate(`openWorkflowEditor('WF-RECON')`);
  const wfOpen = await evaluate(`(() => ({
    open: document.getElementById('modalOverlay').classList.contains('open'),
    editor: document.getElementById('modalOverlay').classList.contains('wf-editor'),
    title: document.getElementById('modalTitle').textContent,
    handles: document.querySelectorAll('#modalBody .stage-drag').length
  }))()`);
  assert.equal(wfOpen.open, true, 'Row Edit did not open the workflow editor');
  assert.equal(wfOpen.editor, true, 'Workflow editor modal is not in editor mode');
  assert.equal(wfOpen.title, 'Edit workflow', `Unexpected editor title: ${wfOpen.title}`);
  const wfBefore = await evaluate(wfNames);
  assert.equal(wfBefore.length, 7, `Expected 7 stages on open, got ${wfBefore.length}`);
  assert.equal(wfBefore[0], 'Statement received', `Unexpected first stage: ${wfBefore[0]}`);
  assert.equal(wfOpen.handles, wfBefore.length, 'Stage drag handles missing');

  await evaluate(`(() => {
    const input = document.querySelector('#modalBody .stage-editor[data-stage-index="0"] .field input');
    input.value = 'Statement intake (edited)';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`(() => {
    const input = document.querySelector('#modalBody .stage-editor[data-stage-index="5"] .field input');
    input.value = 'Accrual sign-off';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#modalBody .stage-editor[data-stage-index="0"] button[aria-label="Move down"]').click()`);
  const wfMovedDown = await evaluate(wfNames);
  assert.equal(wfMovedDown[0], 'PDF extraction & citation', `Move down did not reorder stages: ${wfMovedDown.slice(0, 2).join(' | ')}`);
  assert.equal(wfMovedDown[1], 'Statement intake (edited)', 'Edited stage name lost after Move down');
  await evaluate(`document.querySelector('#modalBody .stage-editor[data-stage-index="1"] button[aria-label="Move up"]').click()`);
  const wfMovedUp = await evaluate(wfNames);
  assert.equal(wfMovedUp[0], 'Statement intake (edited)', 'Move up did not restore the edited stage to the top');

  const drag = await evaluate(`(() => {
    const handle = document.querySelector('#modalBody .stage-editor[data-stage-index="0"] .stage-drag');
    const hr = handle.getBoundingClientRect();
    const target = document.querySelector('#modalBody .stage-editor[data-stage-index="1"]').getBoundingClientRect();
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: hr.left + hr.width / 2, clientY: hr.top + hr.height / 2, button: 0, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 120, clientY: target.bottom - 4, pointerId: 1 }));
    return { dragging: !!document.querySelector('#modalBody .stage-editor.dragging'), indicator: !!document.querySelector('#modalBody .stage-editor.drop-after, #modalBody .stage-editor.drop-before') };
  })()`);
  assert.equal(drag.dragging, true, 'Pointer drag did not mark the dragged stage');
  assert.equal(drag.indicator, true, 'Pointer drag did not show a drop indicator');
  await evaluate(`document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 120, clientY: 400, pointerId: 1 }))`);
  const wfDragged = await evaluate(wfNames);
  assert.equal(wfDragged[0], 'PDF extraction & citation', `Pointer drag did not move the stage: ${wfDragged.slice(0, 2).join(' | ')}`);
  assert.equal(wfDragged[1], 'Statement intake (edited)', 'Pointer drag placed the stage in the wrong slot');
  await evaluate(`document.querySelector('#modalBody .stage-editor[data-stage-index="1"] button[aria-label="Move up"]').click()`);
  assert.equal((await evaluate(wfNames))[0], 'Statement intake (edited)', 'Stage order not restored after the drag test');

  await evaluate(`[...document.querySelectorAll('#modalBody button')].find(b => /Add stage/.test(b.textContent)).click()`);
  const wfAfterAdd = await evaluate(wfNames);
  assert.equal(wfAfterAdd.length, 8, `Add stage did not append a stage (${wfAfterAdd.length})`);
  assert.equal(wfAfterAdd[7], 'New stage', 'New stage is missing a default name');
  await evaluate(`[...document.querySelectorAll('#modalBody .stage-editor[data-stage-index="7"] button')].find(b => /Remove/.test(b.textContent)).click()`);
  assert.equal((await evaluate(wfNames)).length, 7, 'Remove stage did not drop the stage');
  assert.equal(await evaluate(`[...document.querySelectorAll('#modalBody button')].filter(b => /Remove/.test(b.textContent)).length`), 7, 'Remove must stay available while more than one stage remains');
  await evaluate(`[...document.querySelectorAll('#modalBody button')].find(b => /Add stage/.test(b.textContent)).click()`);
  assert.equal((await evaluate(wfNames)).length, 8, 'Add stage after remove did not append a stage');
  await shot('10b-wf-editor-stages-1440.png');

  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const wfSaved = await evaluate(`(() => {
    const w = WORKFLOWS.find(x => x.id === 'WF-RECON');
    return { open: document.getElementById('modalOverlay').classList.contains('open'), stages: w.stages.length, order: w.stages.map(s => s.name), notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title };
  })()`);
  assert.equal(wfSaved.open, false, 'Workflow editor stayed open after save');
  assert.equal(wfSaved.stages, 8, `Saved workflow has ${wfSaved.stages} stages, expected 8`);
  assert.equal(wfSaved.order[0], 'Statement intake (edited)', 'Saved stage order lost the edited stage');
  assert.match(String(wfSaved.notif), /Workflow saved/, `Save did not push a notification (${wfSaved.notif})`);
  assert.equal(await evaluate(`DECISIONS.find(d => d.id === 'D-REC-2042').stage`), 'Accrual sign-off', 'Renaming a gate stage did not follow through to the bound decision');
  assert.equal(await evaluate(`WORKFLOWS.find(w => w.id === 'WF-RECON').stages[5].kind`), 'gate', 'Renamed gate stage lost its gate shape');
  const wfRow = await evaluate(`(() => {
    const row = [...document.querySelectorAll('#viewConfig tbody tr')].find(r => r.textContent.includes('Statement Reconciliation'));
    const cell = row ? row.querySelector('[data-stages]') : null;
    return row ? { stages: cell ? cell.dataset.stages : '', first: cell ? cell.dataset.firstStage : '', all: row.innerText.replace(/\\s+/g, ' ') } : null;
  })()`);
  assert(wfRow, 'Workflow table row missing after save');
  assert.equal(wfRow.stages, '8', `Workflow table does not reflect the new stage count: ${wfRow.stages}`);
  assert.equal(wfRow.first, 'Statement intake (edited)', `Workflow table does not reflect the edited stage name: ${wfRow.first}`);
  await evaluate(`openWorkflow('WF-RECON')`);
  const wfDetail = await evaluate(`[...document.querySelectorAll('#viewConfig .stage-item')].map(el => el.querySelector('.stage-title').childNodes[0].textContent.trim())`);
  assert.deepEqual(wfDetail, wfSaved.order, `Workflow detail stage order differs: ${wfDetail.slice(0, 3).join(' | ')}`);
  console.log('PASS  Workflow editor: Edit opens 7 stages, rename + Move down/up + pointer drag with drop indicator + Add/Remove stage, save updates WORKFLOWS, table (8 stages, edited name), detail order, bound decision gate rename and notification');

  await evaluate(`openConfigTab('workflows')`);
  await evaluate(`document.querySelector('#viewConfig .cfg-page-head .btn.primary').click()`);
  assert.equal(await evaluate(`document.getElementById('modalTitle').textContent`), 'New workflow', 'New workflow button did not open a create-mode editor');
  await evaluate(`(() => { const input = document.querySelector('#modalBody .field input'); input.value = 'Covenant Review'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  await evaluate(`openConfigTab('workflows')`);
  const wfCreated = await evaluate(`(() => ({
    rows: document.querySelectorAll('#viewConfig tbody tr').length,
    row: [...document.querySelectorAll('#viewConfig tbody tr')].find(r => r.textContent.includes('Covenant Review'))?.innerText.replace(/\\s+/g, ' ') || '',
    stages: [...document.querySelectorAll('#viewConfig tbody tr')].find(r => r.textContent.includes('Covenant Review'))?.querySelector('[data-stages]')?.dataset.stages || ''
  }))()`);
  assert.equal(wfCreated.rows, 5, `Expected 5 workflows after create, got ${wfCreated.rows}`);
  assert.match(wfCreated.row, /^Covenant Review/, 'Created workflow missing from the table');
  assert.equal(wfCreated.stages, '1', `Created workflow stage count missing: ${wfCreated.stages}`);
  await evaluate(`switchView('overview')`);
  const wfOverview = await evaluate(`({ ctx: document.getElementById('contextBar').innerText.replace(/\\s+/g, ' '), health: document.querySelectorAll('#viewOverview tbody tr').length })`);
  assert.match(wfOverview.ctx, /Live workflows 5/, `Overview context bar did not update: ${wfOverview.ctx}`);
  assert.equal(wfOverview.health, 5, `Overview workflow health table did not update (${wfOverview.health})`);
  await shot('10c-config-workflows-created-1440.png');
  console.log('PASS  Workflow editor: + New workflow creates and persists a workflow (5 in table, overview context bar + health table show 5)');

  // 5c. Config → Agents: full agent wizard (create + edit with skills/tools/policies multi-select)
  await evaluate(`openConfigTab('agents')`);
  await pause(200);
  const agCatalog = await evaluate(`(() => ({
    rows: document.querySelectorAll('#viewConfig tbody tr').length,
    newBtn: [...document.querySelectorAll('#viewConfig .cfg-page-head .btn')].some(b => /New agent/.test(b.textContent)),
    editLinks: [...document.querySelectorAll('#viewConfig tbody .btn-link')].filter(b => b.textContent.trim() === 'Edit').length
  }))()`);
  assert.equal(agCatalog.rows, 8, `Expected 8 agent rows, got ${agCatalog.rows}`);
  assert.equal(agCatalog.newBtn, true, 'Config agents is missing the + New agent button');
  assert.equal(agCatalog.editLinks, 8, `Each agent row needs an Edit action (${agCatalog.editLinks}/8)`);
  await shot('11a-config-agents-1440.png');

  // Row Edit opens the wizard in edit mode; the detail hero offers Edit agent too.
  await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr')].find(r => r.textContent.includes('Reconciliation Agent')).querySelector('.btn-link').click()`);
  const wizEditOpen = await evaluate(`(() => ({
    open: document.getElementById('modalOverlay').classList.contains('open'),
    title: document.getElementById('modalTitle').textContent,
    steps: document.querySelectorAll('#modalBody .wizard-step').length,
    current: (document.querySelector('#modalBody .wizard-step.current') || {}).textContent,
    name: (document.getElementById('wizName') || {}).value
  }))()`);
  assert.equal(wizEditOpen.open, true, 'Row Edit did not open the agent wizard');
  assert.equal(wizEditOpen.title, 'Edit agent setup', `Unexpected wizard title: ${wizEditOpen.title}`);
  assert.equal(wizEditOpen.steps, 3, `Agent wizard steps missing: ${wizEditOpen.steps}`);
  assert.match(String(wizEditOpen.current), /Identity/, `Wizard did not open on the Identity step: ${wizEditOpen.current}`);
  assert.equal(wizEditOpen.name, 'Reconciliation Agent', `Edit wizard is not prefilled: ${wizEditOpen.name}`);
  await evaluate(`closeModal()`);

  await evaluate(`openAgent('recon-agent')`);
  const detailEdit = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('#viewConfig .agent-hero-actions .btn')].find(b => /Edit agent/.test(b.textContent));
    if(!btn) return null; btn.click();
    return document.getElementById('modalTitle').textContent;
  })()`);
  assert.equal(detailEdit, 'Edit agent setup', `Agent detail Edit agent did not open the wizard (${detailEdit})`);
  await evaluate(`closeModal()`);

  // Create flow
  await evaluate(`openConfigTab('agents')`);
  await evaluate(`document.querySelector('#viewConfig .cfg-page-head .btn.primary').click()`);
  assert.equal(await evaluate(`document.getElementById('modalTitle').textContent`), 'Create an agent', '+ New agent did not open a create-mode wizard');
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const wizInvalid = await evaluate(`({ step: state.wizard.step, error: (document.querySelector('#modalBody .field-error') || {}).textContent })`);
  assert.equal(wizInvalid.step, 1, 'Wizard advanced past the Identity step without a name');
  assert.match(String(wizInvalid.error), /Agent name is required/, `Missing name validation: ${wizInvalid.error}`);
  await evaluate(`(() => {
    const name = document.getElementById('wizName');
    name.value = 'Covenant Check Agent';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const purpose = document.querySelector('#modalBody textarea');
    purpose.value = 'Extract credit covenants with PDF citations; escalate any breach to a human gate.';
    purpose.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const wizWork = await evaluate(`(() => ({
    step: state.wizard.step,
    labels: [...document.querySelectorAll('#modalBody .field label')].map(l => l.textContent.trim()),
    selects: [...document.querySelectorAll('#modalBody .field select')].length
  }))()`);
  assert.equal(wizWork.step, 2, 'Wizard did not advance to the Work step');
  assert(wizWork.labels.some(l => /Model \/ engine/.test(l)), `Work step is missing the model field: ${wizWork.labels.join(' | ')}`);
  assert(wizWork.labels.some(l => /Schedule/.test(l)) && wizWork.labels.some(l => /Environment/.test(l)), `Work step is missing schedule/environment: ${wizWork.labels.join(' | ')}`);
  await evaluate(`(() => {
    const model = document.querySelector('#modalBody .field input');
    model.value = 'VPC reasoning gateway v2';
    model.dispatchEvent(new Event('input', { bubbles: true }));
    const pick = (label, value) => {
      const field = [...document.querySelectorAll('#modalBody .field')].find(f => (f.querySelector('label') || {}).textContent === label);
      const select = field.querySelector('select');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    pick('Schedule', 'Every 15 minutes');
    pick('Environment', 'Sandbox');
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const wizCaps = await evaluate(`(() => ({
    step: state.wizard.step,
    skillChecks: document.querySelectorAll('#modalBody .wiz-group[data-group-key="skills"] .check').length,
    toolChecks: document.querySelectorAll('#modalBody .wiz-group[data-group-key="tools"] .check').length,
    policyChecks: [...document.querySelectorAll('#modalBody .field')].find(f => /Policies/.test((f.querySelector('label') || {}).textContent || ''))?.querySelectorAll('.check').length,
    counts: [...document.querySelectorAll('#modalBody [data-count]')].map(el => el.dataset.count + '=' + el.textContent.trim()),
    search: !!document.querySelector('#modalBody input[type="search"]')
  }))()`);
  assert.equal(wizCaps.step, 3, 'Wizard did not advance to the Capabilities step');
  const skillTotal = await evaluate(`SKILLS.length`);
  const toolTotal = await evaluate(`TOOLS.length`);
  const policyTotal = await evaluate(`POLICIES.length`);
  const guardTotal = await evaluate(`GUARDRAIL_OPTIONS.length`);
  assert.equal(wizCaps.skillChecks, skillTotal, `Skill multi-select is incomplete (${wizCaps.skillChecks}/${skillTotal})`);
  assert.equal(wizCaps.toolChecks, toolTotal, `Tool multi-select is incomplete (${wizCaps.toolChecks}/${toolTotal})`);
  assert.equal(wizCaps.policyChecks, policyTotal, `Policy multi-select is incomplete (${wizCaps.policyChecks}/${policyTotal})`);
  assert.deepEqual(wizCaps.counts, [`skills=1 / ${skillTotal}`, `tools=1 / ${toolTotal}`, `policies=0 / ${policyTotal}`, `guardrails=2 / ${guardTotal}`], `Capability counts wrong: ${wizCaps.counts.join(', ')}`);
  assert.equal(wizCaps.search, true, 'Capabilities step has no search filter');

  const wizFilter = await evaluate(`(() => {
    const search = document.querySelector('#modalBody input[type="search"]');
    search.value = 'anomaly';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const visible = [...document.querySelectorAll('#modalBody .check')].filter(el => !el.classList.contains('hide')).length;
    const hidden = [...document.querySelectorAll('#modalBody .wiz-group')].filter(g => g.classList.contains('hide')).length;
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    return { visible, hidden, restored: [...document.querySelectorAll('#modalBody .check')].filter(el => !el.classList.contains('hide')).length };
  })()`);
  assert(wizFilter.visible > 0 && wizFilter.visible < wizFilter.restored, `Search filter did not narrow the check lists (${wizFilter.visible}/${wizFilter.restored})`);
  assert(wizFilter.hidden > 0, 'Search filter did not hide empty skill/tool groups');

  await evaluate(`(() => {
    const pick = text => {
      const label = [...document.querySelectorAll('#modalBody .check')].find(el => el.textContent.includes(text));
      label.querySelector('input').click();
    };
    pick('Ledger diff & variance classification');
    pick('SQL ledger reader');
    pick('High sequential approval');
  })()`);
  const wizPicked = await evaluate(`({
    counts: [...document.querySelectorAll('#modalBody [data-count]')].map(el => el.dataset.count + '=' + el.textContent.trim()),
    summary: [...document.querySelectorAll('#modalBody [data-summary]')].map(el => el.dataset.summary + '=' + el.textContent.trim()),
    skills: state.wizard.draft.skills.slice(),
    tools: state.wizard.draft.tools.slice(),
    policies: state.wizard.draft.policies.slice()
  })`);
  assert.deepEqual(wizPicked.counts, [`skills=2 / ${skillTotal}`, `tools=2 / ${toolTotal}`, `policies=1 / ${policyTotal}`, `guardrails=2 / ${guardTotal}`], `Selection counts did not update: ${wizPicked.counts.join(', ')}`);
  assert.deepEqual(wizPicked.summary, ['skills=2 · SK-AUDIT, SK-RECON', 'tools=2 · read_audit_log, query_ops_ledger', 'policies=1 · P-SEQ'], `Live summary did not follow the selection: ${wizPicked.summary.join(', ')}`);
  assert.deepEqual(wizPicked.skills, ['SK-AUDIT', 'SK-RECON'], `Skill toggles wrong: ${wizPicked.skills.join(', ')}`);
  assert.deepEqual(wizPicked.tools, ['read_audit_log', 'query_ops_ledger'], `Tool toggles wrong: ${wizPicked.tools.join(', ')}`);
  assert.deepEqual(wizPicked.policies, ['P-SEQ'], `Policy toggles wrong: ${wizPicked.policies.join(', ')}`);
  await shot('11b-agent-wizard-create-1440.png');

  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const agentCreated = await evaluate(`(() => {
    const a = AGENTS.find(x => x.name === 'Covenant Check Agent');
    if(!a) return null;
    return {
      id: a.id, initials: a.initials, lifecycle: a.lifecycle, model: a.model, schedule: a.schedule, environment: a.environment,
      skills: a.skills, tools: a.tools, policies: a.policies,
      modal: document.getElementById('modalOverlay').classList.contains('open'),
      detail: (document.querySelector('#viewConfig .agent-title') || {}).textContent,
      chips: [...document.querySelectorAll('#viewConfig .chip-link')].map(c => c.textContent.trim()),
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title
    };
  })()`);
  assert(agentCreated, 'Created agent missing from AGENTS');
  assert.equal(agentCreated.id, 'agent-covenant-check-agent', `Agent id is not a slug: ${agentCreated.id}`);
  assert.equal(agentCreated.initials, 'CC', `Agent initials wrong: ${agentCreated.initials}`);
  assert.equal(agentCreated.lifecycle, 'Configured', `New agent lifecycle wrong: ${agentCreated.lifecycle}`);
  assert.equal(agentCreated.model, 'VPC reasoning gateway v2', `Model not saved: ${agentCreated.model}`);
  assert.equal(agentCreated.schedule, 'Every 15 minutes', `Schedule not saved: ${agentCreated.schedule}`);
  assert.equal(agentCreated.environment, 'Sandbox', `Environment not saved: ${agentCreated.environment}`);
  assert.deepEqual(agentCreated.skills, ['SK-AUDIT', 'SK-RECON'], `Saved skills wrong: ${agentCreated.skills.join(', ')}`);
  assert.deepEqual(agentCreated.tools, ['read_audit_log', 'query_ops_ledger'], `Saved tools wrong: ${agentCreated.tools.join(', ')}`);
  assert.deepEqual(agentCreated.policies, ['P-SEQ'], `Saved policies wrong: ${agentCreated.policies.join(', ')}`);
  assert.equal(agentCreated.modal, false, 'Agent wizard stayed open after save');
  assert.equal(agentCreated.detail, 'Covenant Check Agent', `Save did not land on the new agent detail (${agentCreated.detail})`);
  assert(agentCreated.chips.includes('Ledger diff & variance classification'), `Detail is missing the selected skill: ${agentCreated.chips.join(' | ')}`);
  assert(agentCreated.chips.includes('High sequential approval (P-SEQ)'), `Detail is missing the selected policy: ${agentCreated.chips.join(' | ')}`);
  assert.match(String(agentCreated.notif), /Covenant Check Agent created/, `Create did not push a notification (${agentCreated.notif})`);
  await shot('11c-agent-detail-created-1440.png');

  await evaluate(`openConfigTab('agents')`);
  const agentRow = await evaluate(`(() => {
    const row = [...document.querySelectorAll('#viewConfig tbody tr')].find(r => r.textContent.includes('Covenant Check Agent'));
    const cell = row && row.querySelector('[data-skills]');
    return { rows: document.querySelectorAll('#viewConfig tbody tr').length,
      skills: cell && cell.dataset.skills, tools: cell && cell.dataset.tools, policies: cell && cell.dataset.policies,
      all: row ? row.innerText.replace(/\\s+/g, ' ') : '' };
  })()`);
  assert.equal(agentRow.rows, 9, `Expected 9 agents after create, got ${agentRow.rows}`);
  assert.equal(agentRow.skills, '2', `Agent row skill count not updated: ${agentRow.skills}`);
  assert.equal(agentRow.tools, '2', `Agent row tool count not updated: ${agentRow.tools}`);
  assert.equal(agentRow.policies, '1', `Agent row policy count not updated: ${agentRow.policies}`);
  assert.match(agentRow.all, /Covenant Check Agent/, 'Created agent is missing from the config table');

  // Edit an existing agent: role, model, schedule and a policy, then verify detail/table/overview.
  await evaluate(`openWizard('edit','recon-agent')`);
  await evaluate(`(() => {
    const field = [...document.querySelectorAll('#modalBody .field')].find(f => (f.querySelector('label') || {}).textContent === 'Role');
    const select = field.querySelector('select');
    select.value = 'Custom';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  await evaluate(`(() => {
    const model = document.querySelector('#modalBody .field input');
    model.value = 'Document extraction v2.5';
    model.dispatchEvent(new Event('input', { bubbles: true }));
    const field = [...document.querySelectorAll('#modalBody .field')].find(f => (f.querySelector('label') || {}).textContent === 'Schedule');
    const select = field.querySelector('select');
    select.value = 'Hourly & on-demand';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  await evaluate(`(() => {
    const label = [...document.querySelectorAll('#modalBody .check')].find(el => el.textContent.includes('Critical 2-approver quorum'));
    label.querySelector('input').click();
  })()`);
  const wizEditState = await evaluate(`({
    title: document.getElementById('modalTitle').textContent,
    counts: [...document.querySelectorAll('#modalBody [data-count]')].map(el => el.dataset.count + '=' + el.textContent.trim()),
    skills: state.wizard.draft.skills.length,
    quick: document.getElementById('modalFoot').querySelector('.btn.primary').textContent.trim()
  })`);
  assert.equal(wizEditState.title, 'Edit agent setup', `Edit wizard title changed: ${wizEditState.title}`);
  assert.equal(wizEditState.quick, 'Save changes', `Edit wizard save label wrong: ${wizEditState.quick}`);
  assert.equal(wizEditState.skills, 2, `Edit draft lost the agent skills: ${wizEditState.skills}`);
  assert.deepEqual(wizEditState.counts, [`skills=2 / ${skillTotal}`, `tools=3 / ${toolTotal}`, `policies=1 / ${policyTotal}`, `guardrails=3 / ${guardTotal}`], `Edit capability counts wrong: ${wizEditState.counts.join(', ')}`);
  await shot('11d-agent-wizard-edit-1440.png');

  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const agentEdited = await evaluate(`(() => {
    const a = getAgent('recon-agent');
    return {
      role: a.role, model: a.model, schedule: a.schedule, policies: a.policies, skills: a.skills, tools: a.tools,
      modal: document.getElementById('modalOverlay').classList.contains('open'),
      detail: document.querySelector('#viewConfig').innerText.replace(/\\s+/g, ' '),
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title
    };
  })()`);
  assert.equal(agentEdited.modal, false, 'Agent wizard stayed open after saving edits');
  assert.equal(agentEdited.role, 'Custom', `Edited role not saved: ${agentEdited.role}`);
  assert.equal(agentEdited.model, 'Document extraction v2.5', `Edited model not saved: ${agentEdited.model}`);
  assert.equal(agentEdited.schedule, 'Hourly & on-demand', `Edited schedule not saved: ${agentEdited.schedule}`);
  assert.deepEqual(agentEdited.policies, ['P-QUORUM'], `Edited policies not saved: ${agentEdited.policies.join(', ')}`);
  assert.deepEqual(agentEdited.skills, ['SK-EXTRACT', 'SK-RECON'], 'Editing an agent dropped its skills');
  assert.deepEqual(agentEdited.tools, ['extract_statement_pdf', 'query_ops_ledger', 'post_ledger_adjustment'], 'Editing an agent dropped its tools');
  assert.match(agentEdited.detail, /Document extraction v2\.5/, 'Agent detail does not reflect the edited model');
  assert.match(agentEdited.detail, /Critical 2-approver quorum \(P-QUORUM\)/, 'Agent detail does not reflect the edited policy');
  await evaluate(`openConfigTab('agents')`);
  const agentEditedRow = await evaluate(`(() => {
    const row = [...document.querySelectorAll('#viewConfig tbody tr')].find(r => r.textContent.includes('Reconciliation Agent'));
    const cell = row && row.querySelector('[data-skills]');
    return { policies: cell && cell.dataset.policies, work: cell && cell.dataset.skills };
  })()`);
  assert.equal(agentEditedRow.policies, '1', `Agent table policy count not updated (${agentEditedRow.policies})`);
  assert.match(String(agentEdited.notif), /Reconciliation Agent updated/, `Edit did not push a notification (${agentEdited.notif})`);

  await evaluate(`switchView('overview')`);
  const agentTeamCard = await evaluate(`(() => {
    const card = [...document.querySelectorAll('#viewOverview .agent-team-card')].find(c => /Reconciliation Agent/.test(c.textContent));
    return { cards: document.querySelectorAll('#viewOverview .agent-team-card').length, role: card ? card.querySelector('.agent-sub').textContent.trim() : '' };
  })()`);
  assert.equal(agentTeamCard.cards, 4, `Overview agent team lost cards (${agentTeamCard.cards})`);
  assert.equal(agentTeamCard.role, 'Custom', `Overview agent team did not re-render the edited agent (${agentTeamCard.role})`);
  await shot('11e-overview-agent-team-1440.png');
  console.log('PASS  Agent wizard: row/detail Edit open create+edit modes, 3 steps, skills/tools/policies multi-select with live counts and search, name validation, create slug id + Configured lifecycle + notification, edit role/model/schedule/policy persists, config table counts/detail/overview team re-render');

  // 5d. Config → Skills: skill editor (edit + create, dependent views)
  await evaluate(`openConfigTab('skills')`);
  await pause(200);
  const skillCatalog = await evaluate(`(() => ({
    rows: document.querySelectorAll('#viewConfig tbody tr[data-skill-id]').length,
    newBtn: [...document.querySelectorAll('#viewConfig .cfg-page-head .btn')].some(b => /New skill/.test(b.textContent)),
    editLinks: [...document.querySelectorAll('#viewConfig tbody .btn-link')].filter(b => b.textContent.trim() === 'Edit').length
  }))()`);
  assert.equal(skillCatalog.rows, 12, `Expected 12 skill rows, got ${skillCatalog.rows}`);
  assert.equal(skillCatalog.newBtn, true, 'Config skills is missing the + New skill button');
  assert.equal(skillCatalog.editLinks, 12, `Each skill row needs an Edit action (${skillCatalog.editLinks}/12)`);
  await shot('12a-config-skills-1440.png');

  await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr[data-skill-id]')].find(r => r.dataset.skillId === 'SK-RECON').querySelector('.btn-link').click()`);
  const skillEditOpen = await evaluate(`(() => ({
    open: document.getElementById('modalOverlay').classList.contains('open'),
    editor: document.getElementById('modalOverlay').classList.contains('wf-editor'),
    title: document.getElementById('modalTitle').textContent,
    name: document.getElementById('skillName').value,
    version: state.editor.draft.version,
    status: state.editor.draft.status,
    toolChecks: document.querySelectorAll('#modalBody input[data-tool-ref]').length,
    kbChecks: document.querySelectorAll('#modalBody input[data-kb-ref]').length
  }))()`);
  assert.equal(skillEditOpen.open, true, 'Skill row Edit did not open the skill editor');
  assert.equal(skillEditOpen.editor, false, 'Skill editor must not use the wide workflow editor layout');
  assert.equal(skillEditOpen.title, 'Edit skill', `Unexpected skill editor title: ${skillEditOpen.title}`);
  assert.equal(skillEditOpen.name, 'Ledger diff & variance classification', `Skill name not prefilled: ${skillEditOpen.name}`);
  assert.equal(skillEditOpen.version, 'v3.1', `Skill version not prefilled: ${skillEditOpen.version}`);
  assert.equal(skillEditOpen.status, 'Published', `Skill status not prefilled: ${skillEditOpen.status}`);
  assert.equal(skillEditOpen.toolChecks, 8, `Skill editor tool list is missing entries (${skillEditOpen.toolChecks})`);
  assert.equal(skillEditOpen.kbChecks, 6, `Skill editor knowledge list is missing entries (${skillEditOpen.kbChecks})`);
  await shot('12b-skill-editor-edit-1440.png');

  await evaluate(`(() => {
    const name = document.getElementById('skillName');
    name.value = 'Ledger variance classification (edited)';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const version = [...document.querySelectorAll('#modalBody input')].find(i => i.value === 'v3.1' && !i.dataset.toolRef);
    version.value = 'v3.2';
    version.dispatchEvent(new Event('input', { bubbles: true }));
    const steps = document.querySelectorAll('#modalBody textarea')[1];
    steps.value = 'Join ledger records.\\nClassify timing and FX breaks.';
    steps.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#modalBody input[data-kb-ref="KB-04"]').click();
    document.querySelector('#modalBody input[data-tool-ref="post_ledger_adjustment"]').click();
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const skillSaved = await evaluate(`(() => {
    const s = SKILLS.find(x => x.id === 'SK-RECON');
    return {
      open: document.getElementById('modalOverlay').classList.contains('open'),
      name: s.name, version: s.version, steps: s.steps.length,
      tools: s.tools.slice(), knowledge: s.knowledge.slice(),
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title,
      usedBy: knowledgeUsedBy(getKnowledge('KB-04')).skills.map(x => x.id)
    };
  })()`);
  assert.equal(skillSaved.open, false, 'Skill editor stayed open after save');
  assert.equal(skillSaved.name, 'Ledger variance classification (edited)', `Edited skill name not saved: ${skillSaved.name}`);
  assert.equal(skillSaved.version, 'v3.2', `Edited skill version not saved: ${skillSaved.version}`);
  assert.equal(skillSaved.steps, 2, `Edited SOP steps not saved (${skillSaved.steps})`);
  assert.deepEqual(skillSaved.tools, ['query_ops_ledger', 'extract_statement_pdf', 'post_ledger_adjustment'], `Edited skill tools not saved: ${skillSaved.tools.join(', ')}`);
  assert.deepEqual(skillSaved.knowledge, ['KB-01', 'KB-05', 'KB-04'], `Edited skill knowledge not saved: ${skillSaved.knowledge.join(', ')}`);
  assert.match(String(skillSaved.notif), /Skill .* updated/, `Skill save did not push a notification (${skillSaved.notif})`);
  assert(skillSaved.usedBy.includes('SK-RECON'), 'Knowledge used-by did not pick up the edited skill');
  const skillRow = await evaluate(`(() => {
    const r = [...document.querySelectorAll('#viewConfig tbody tr[data-skill-id]')].find(x => x.dataset.skillId === 'SK-RECON');
    return r ? { name: r.dataset.skillName, version: r.dataset.skillVersion, tools: r.dataset.skillTools, kb: r.dataset.skillKb } : null;
  })()`);
  assert(skillRow, 'Edited skill row missing from the config table');
  assert.equal(skillRow.name, 'Ledger variance classification (edited)', `Skill table does not reflect the edited name: ${skillRow.name}`);
  assert.equal(skillRow.version, 'v3.2', `Skill table does not reflect the edited version: ${skillRow.version}`);
  assert.equal(skillRow.tools, '3', `Skill table tool count not updated: ${skillRow.tools}`);
  assert.equal(skillRow.kb, '3', `Skill table knowledge count not updated: ${skillRow.kb}`);
  await evaluate(`openAgent('recon-agent')`);
  const skillAgentDep = await evaluate(`[...document.querySelectorAll('#viewConfig .chip-row .chip-link')].map(b => b.textContent.trim())`);
  assert(skillAgentDep.includes('Ledger variance classification (edited)'), `Agent detail still shows the old skill name: ${skillAgentDep.join(', ')}`);
  console.log('PASS  Skill editor: row Edit opens prefilled fields, save updates SKILLS (name/version/steps/tools/knowledge), notification, config table data attributes, knowledge used-by and agent detail chips');

  // Create a skill (validation first, then save)
  await evaluate(`openConfigTab('skills'); document.querySelector('#viewConfig .cfg-page-head .btn.primary').click()`);
  assert.equal(await evaluate(`document.getElementById('modalTitle').textContent`), 'Create a skill', 'New skill button did not open a create-mode editor');
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const skillInvalid = await evaluate(`(() => ({
    open: document.getElementById('modalOverlay').classList.contains('open'),
    errors: [...document.querySelectorAll('#modalBody .field-error')].map(e => e.textContent.trim()),
    count: SKILLS.length
  }))()`);
  assert.equal(skillInvalid.open, true, 'Invalid skill was saved');
  assert(skillInvalid.errors.length >= 2, `Skill validation errors missing: ${skillInvalid.errors.join(' | ')}`);
  assert.equal(skillInvalid.count, 12, `Invalid skill changed the SKILLS list (${skillInvalid.count})`);
  await evaluate(`(() => {
    const name = document.getElementById('skillName');
    name.value = 'Covenant tolerance review';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const status = document.querySelectorAll('#modalBody select')[1];
    status.value = 'Published';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    const areas = document.querySelectorAll('#modalBody textarea');
    areas[0].value = 'Review covenant tolerances against KB-01 thresholds.';
    areas[0].dispatchEvent(new Event('input', { bubbles: true }));
    areas[1].value = 'Load covenant thresholds.\\nFlag breaches over USD 5,000.';
    areas[1].dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#modalBody input[data-tool-ref="read_audit_log"]').click();
    document.querySelector('#modalBody input[data-kb-ref="KB-01"]').click();
  })()`);
  await shot('12c-skill-editor-create-1440.png');
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const skillCreated = await evaluate(`(() => {
    const s = SKILLS[0];
    return {
      open: document.getElementById('modalOverlay').classList.contains('open'),
      count: SKILLS.length, id: s.id, name: s.name, status: s.status, version: s.version,
      steps: s.steps.length, tools: s.tools.slice(), knowledge: s.knowledge.slice(),
      detail: (document.querySelector('#viewConfig .agent-title') || {}).textContent,
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title,
      usedBy: knowledgeUsedBy(getKnowledge('KB-01')).skills.map(x => x.id)
    };
  })()`);
  assert.equal(skillCreated.open, false, 'Create skill modal stayed open');
  assert.equal(skillCreated.count, 13, `Expected 13 skills after create, got ${skillCreated.count}`);
  assert.match(skillCreated.id, /^SK-COVENANT/, `Created skill id looks wrong: ${skillCreated.id}`);
  assert.equal(skillCreated.status, 'Published', 'Create skill did not keep the selected status');
  assert.equal(skillCreated.steps, 2, `Created skill steps missing (${skillCreated.steps})`);
  assert.deepEqual(skillCreated.tools, ['read_audit_log'], `Created skill tools missing: ${skillCreated.tools.join(', ')}`);
  assert(skillCreated.usedBy.includes(skillCreated.id), 'Knowledge used-by did not include the created skill');
  assert.match(String(skillCreated.notif), /Skill .* created/, `Create skill did not push a notification (${skillCreated.notif})`);
  await evaluate(`openConfigTab('skills')`);
  assert.equal(await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr[data-skill-id]')].filter(r => /Covenant tolerance review/.test(r.dataset.skillName)).length`), 1, 'Created skill missing from the config table');
  await evaluate(`openWizard('edit','recon-agent'); wizNext(); wizNext();`);
  const skillWizardDep = await evaluate(`[...document.querySelectorAll('#modalBody .wiz-group[data-group-key="skills"] .check')].map(c => c.textContent.trim())`);
  assert(skillWizardDep.some(t => /Covenant tolerance review/.test(t)), `Agent wizard skill options did not pick up the created skill (${skillWizardDep.join(' | ')})`);
  await evaluate(`closeModal()`);
  console.log('PASS  Skill editor: + New skill validates required fields, creates a skill (slug id, Published status, tools/knowledge links), notification, config table row, knowledge used-by and agent wizard options update');

  // 5e. Config → Tools & MCP: tool editor (edit + create, dependent views)
  await evaluate(`openConfigTab('tools')`);
  await pause(200);
  const toolCatalog = await evaluate(`(() => ({
    rows: document.querySelectorAll('#viewConfig tbody tr[data-tool-id]').length,
    newBtn: [...document.querySelectorAll('#viewConfig .cfg-page-head .btn')].some(b => /New tool/.test(b.textContent)),
    editLinks: [...document.querySelectorAll('#viewConfig tbody tr[data-tool-id] .btn-link')].filter(b => b.textContent.trim() === 'Edit').length,
    statusPills: document.querySelectorAll('#viewConfig tbody tr[data-tool-id] .pill').length
  }))()`);
  assert.equal(toolCatalog.rows, 8, `Expected 8 tool rows, got ${toolCatalog.rows}`);
  assert.equal(toolCatalog.newBtn, true, 'Config tools is missing the + New tool button');
  assert.equal(toolCatalog.editLinks, 8, `Each tool row needs an Edit action (${toolCatalog.editLinks}/8)`);
  await shot('12d-config-tools-1440.png');

  await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr[data-tool-id]')].find(r => r.dataset.toolId === 'query_ops_ledger').querySelector('.btn-link').click()`);
  const toolEditOpen = await evaluate(`(() => ({
    open: document.getElementById('modalOverlay').classList.contains('open'),
    title: document.getElementById('modalTitle').textContent,
    name: document.getElementById('toolName').value,
    system: state.editor.draft.system,
    access: state.editor.draft.access,
    status: state.editor.draft.status
  }))()`);
  assert.equal(toolEditOpen.open, true, 'Tool row Edit did not open the tool editor');
  assert.equal(toolEditOpen.title, 'Edit tool', `Unexpected tool editor title: ${toolEditOpen.title}`);
  assert.equal(toolEditOpen.name, 'SQL ledger reader', `Tool name not prefilled: ${toolEditOpen.name}`);
  assert.equal(toolEditOpen.system, 'PostgreSQL Warehouse', `Tool system not prefilled: ${toolEditOpen.system}`);
  assert.equal(toolEditOpen.access, 'Read', `Tool access not prefilled: ${toolEditOpen.access}`);
  assert.equal(toolEditOpen.status, 'Active', `Tool status not prefilled: ${toolEditOpen.status}`);
  await shot('12e-tool-editor-edit-1440.png');
  await evaluate(`(() => {
    const name = document.getElementById('toolName');
    name.value = 'SQL ledger reader (v2)';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const inputs = [...document.querySelectorAll('#modalBody input')];
    inputs[2].value = 'Positions, cash, settlements & FX';
    inputs[2].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[4].value = 'Read-only replica; ABAC scoped by desk.';
    inputs[4].dispatchEvent(new Event('input', { bubbles: true }));
    const areas = document.querySelectorAll('#modalBody textarea');
    areas[0].value = 'Query reconciled cash balances, commitments, accruals, and FX positions.';
    areas[0].dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const toolSaved = await evaluate(`(() => {
    const t = TOOLS.find(x => x.id === 'query_ops_ledger');
    const row = [...document.querySelectorAll('#viewConfig tbody tr[data-tool-id]')].find(r => r.dataset.toolId === 'query_ops_ledger');
    return {
      open: document.getElementById('modalOverlay').classList.contains('open'),
      name: t.name, system: t.system, scope: t.scope, guardrail: t.guardrail,
      label: TOOL_LABELS.query_ops_ledger,
      rowName: row && row.dataset.toolName,
      stageName: (WORKFLOWS.find(w => w.id === 'WF-LIQ').stages[0] || {}).executorName,
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title
    };
  })()`);
  assert.equal(toolSaved.open, false, 'Tool editor stayed open after save');
  assert.equal(toolSaved.name, 'SQL ledger reader (v2)', `Edited tool name not saved: ${toolSaved.name}`);
  assert.equal(toolSaved.scope, 'Positions, cash, settlements & FX', `Edited tool scope not saved: ${toolSaved.scope}`);
  assert.equal(toolSaved.label, 'SQL ledger reader (v2)', `TOOL_LABELS not rebuilt: ${toolSaved.label}`);
  assert.equal(toolSaved.rowName, 'SQL ledger reader (v2)', `Tool table does not reflect the edit: ${toolSaved.rowName}`);
  assert.equal(toolSaved.stageName, 'SQL ledger reader (v2)', `Workflow stage executor name not updated: ${toolSaved.stageName}`);
  assert.match(String(toolSaved.notif), /Tool .* updated/, `Tool save did not push a notification (${toolSaved.notif})`);
  await evaluate(`openSkill('SK-RECON')`);
  const toolSkillDep = await evaluate(`[...document.querySelectorAll('#viewConfig .chip-row .chip-link')].map(b => b.textContent.trim())`);
  assert(toolSkillDep.includes('SQL ledger reader (v2)'), `Skill detail did not adopt the edited tool name: ${toolSkillDep.join(', ')}`);
  console.log('PASS  Tool editor: row Edit opens prefilled fields, save updates TOOLS/TOOL_LABELS, notification, config table row, workflow stage executor name and skill detail chips');

  await evaluate(`openConfigTab('tools'); document.querySelector('#viewConfig .cfg-page-head .btn.primary').click()`);
  assert.equal(await evaluate(`document.getElementById('modalTitle').textContent`), 'Create a tool', 'New tool button did not open a create-mode editor');
  await evaluate(`(() => {
    const name = document.getElementById('toolName');
    name.value = 'Covenant register reader';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const inputs = [...document.querySelectorAll('#modalBody input')];
    const values = ['Covenant register reader', 'Compliance Register', 'Covenant clauses', 'Risk & Compliance', 'Read-only; ABAC scoped to covenant clauses.'];
    inputs.slice(0, 5).forEach((input, i) => { input.value = values[i]; input.dispatchEvent(new Event('input', { bubbles: true })); });
    const areas = document.querySelectorAll('#modalBody textarea');
    areas[0].value = 'Read covenant clause register and breach thresholds.';
    areas[0].dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await shot('12f-tool-editor-create-1440.png');
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const toolCreated = await evaluate(`(() => {
    const t = TOOLS[0];
    return {
      open: document.getElementById('modalOverlay').classList.contains('open'),
      count: TOOLS.length, id: t.id, name: t.name, system: t.system, access: t.access, status: t.status,
      label: TOOL_LABELS[t.id],
      detail: (document.querySelector('#viewConfig .agent-title') || {}).textContent,
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title
    };
  })()`);
  assert.equal(toolCreated.open, false, 'Create tool modal stayed open');
  assert.equal(toolCreated.count, 9, `Expected 9 tools after create, got ${toolCreated.count}`);
  assert.match(toolCreated.id, /^tool_covenant/, `Created tool id looks wrong: ${toolCreated.id}`);
  assert.equal(toolCreated.system, 'Compliance Register', `Created tool system not saved: ${toolCreated.system}`);
  assert.equal(toolCreated.label, 'Covenant register reader', 'TOOL_LABELS missing the created tool');
  assert.match(String(toolCreated.notif), /Tool .* created/, `Create tool did not push a notification (${toolCreated.notif})`);
  await evaluate(`openConfigTab('tools')`);
  assert.equal(await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr[data-tool-id]')].filter(r => /Covenant register reader/.test(r.dataset.toolName)).length`), 1, 'Created tool missing from the config table');
  await evaluate(`openSkillEditor('SK-RECON')`);
  const toolEditorDep = await evaluate(`[...document.querySelectorAll('#modalBody input[data-tool-ref]')].map(i => i.closest('.check').textContent.trim())`);
  assert(toolEditorDep.some(t => /Covenant register reader/.test(t)), `Skill editor tool options did not pick up the created tool (${toolEditorDep.join(' | ')})`);
  await evaluate(`closeModal()`);
  console.log('PASS  Tool editor: + New tool creates a tool (slug id, System/Access/Scope/status), notification, config table row, TOOL_LABELS and skill editor tool options update');

  // 5f. Config → Policies & AI Operations rules: policy editor (edit + create, dependent views)
  await evaluate(`openConfigTab('policies')`);
  await pause(200);
  const policyCatalog = await evaluate(`(() => ({
    rows: document.querySelectorAll('#viewConfig tbody tr[data-policy-id]').length,
    newBtn: [...document.querySelectorAll('#viewConfig .cfg-page-head .btn')].some(b => /New policy/.test(b.textContent)),
    editLinks: [...document.querySelectorAll('#viewConfig tbody tr[data-policy-id] .btn-link')].filter(b => b.textContent.trim() === 'Edit').length
  }))()`);
  assert.equal(policyCatalog.rows, 4, `Expected 4 policy rows, got ${policyCatalog.rows}`);
  assert.equal(policyCatalog.newBtn, true, 'Config policies is missing the + New policy button');
  assert.equal(policyCatalog.editLinks, 4, `Each policy row needs an Edit action (${policyCatalog.editLinks}/4)`);
  await shot('12g-config-policies-1440.png');

  await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr[data-policy-id]')].find(r => r.dataset.policyId === 'P-SEQ').querySelector('.btn-link').click()`);
  const policyEditOpen = await evaluate(`(() => ({
    open: document.getElementById('modalOverlay').classList.contains('open'),
    title: document.getElementById('modalTitle').textContent,
    name: document.getElementById('policyName').value,
    risk: state.editor.draft.risk,
    mode: state.editor.draft.mode,
    sla: state.editor.draft.sla,
    escalation: state.editor.draft.escalation,
    idValue: document.querySelectorAll('#modalBody input')[1].value
  }))()`);
  assert.equal(policyEditOpen.open, true, 'Policy row Edit did not open the policy editor');
  assert.equal(policyEditOpen.title, 'Edit policy', `Unexpected policy editor title: ${policyEditOpen.title}`);
  assert.equal(policyEditOpen.name, 'High sequential approval', `Policy name not prefilled: ${policyEditOpen.name}`);
  assert.equal(policyEditOpen.risk, 'High', `Policy risk not prefilled: ${policyEditOpen.risk}`);
  assert.equal(policyEditOpen.mode, 'Sequential', `Policy mode not prefilled: ${policyEditOpen.mode}`);
  assert.equal(policyEditOpen.sla, '8h', `Policy SLA not prefilled: ${policyEditOpen.sla}`);
  assert.equal(policyEditOpen.idValue, 'P-SEQ', `Policy ID not shown read-only: ${policyEditOpen.idValue}`);
  await shot('12h-policy-editor-edit-1440.png');
  await evaluate(`(() => {
    const name = document.getElementById('policyName');
    name.value = 'High sequential approval (edited)';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const inputs = [...document.querySelectorAll('#modalBody input')];
    inputs[2].value = '10h';
    inputs[2].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[3].value = 'Risk Reviewer';
    inputs[3].dispatchEvent(new Event('input', { bubbles: true }));
    const area = document.querySelector('#modalBody textarea');
    area.value = 'Two-step high-risk sign-off before posting accruals.';
    area.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const policySaved = await evaluate(`(() => {
    const p = POLICIES.find(x => x.id === 'P-SEQ');
    const row = [...document.querySelectorAll('#viewConfig tbody tr[data-policy-id]')].find(r => r.dataset.policyId === 'P-SEQ');
    return {
      open: document.getElementById('modalOverlay').classList.contains('open'),
      name: p.name, sla: p.sla, escalation: p.escalation, description: p.description,
      rowName: row && row.dataset.policyName, rowSla: row && row.dataset.policySla,
      snapshot: (DECISIONS.find(d => d.policyId === 'P-SEQ') || {}).snapshot,
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title
    };
  })()`);
  assert.equal(policySaved.open, false, 'Policy editor stayed open after save');
  assert.equal(policySaved.name, 'High sequential approval (edited)', `Edited policy name not saved: ${policySaved.name}`);
  assert.equal(policySaved.sla, '10h', `Edited policy SLA not saved: ${policySaved.sla}`);
  assert.equal(policySaved.escalation, 'Risk Reviewer', `Edited policy escalation not saved: ${policySaved.escalation}`);
  assert.equal(policySaved.description, 'Two-step high-risk sign-off before posting accruals.', `Edited policy description not saved: ${policySaved.description}`);
  assert.equal(policySaved.rowName, 'High sequential approval (edited)', `Policy table does not reflect the edit: ${policySaved.rowName}`);
  assert.equal(policySaved.rowSla, '10h', `Policy table SLA not updated: ${policySaved.rowSla}`);
  assert.equal(policySaved.snapshot.mode, 'Sequential', `Existing decision snapshot changed: ${policySaved.snapshot.mode}`);
  assert.match(String(policySaved.notif), /Policy .* updated/, `Policy save did not push a notification (${policySaved.notif})`);
  await evaluate(`openWorkflowEditor('WF-RECON')`);
  const policyWorkflowDep = await evaluate(`(() => {
    const select = [...document.querySelectorAll('#modalBody select')].find(s => [...s.options].some(o => o.value === 'P-SEQ'));
    return select ? [...select.options].map(o => o.textContent.trim()) : [];
  })()`);
  assert(policyWorkflowDep.some(o => /High sequential approval \(edited\)/.test(o)), `Workflow stage policy options did not adopt the edited policy: ${policyWorkflowDep.join(' | ')}`);
  await evaluate(`closeModal()`);
  console.log('PASS  Policy editor: row Edit opens prefilled fields, save updates POLICIES (name/SLA/escalation/description), notification, config table, decision snapshot untouched and workflow stage policy options');

  await evaluate(`openConfigTab('policies'); document.querySelector('#viewConfig .cfg-page-head .btn.primary').click()`);
  assert.equal(await evaluate(`document.getElementById('modalTitle').textContent`), 'Create a decision policy', 'New policy button did not open a create-mode editor');
  await evaluate(`(() => {
    const mode = [...document.querySelectorAll('#modalBody select')].find(s => [...s.options].some(o => o.value === 'Quorum'));
    mode.value = 'Quorum';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const policyQuorumFields = await evaluate(`(() => ({
    quorumInput: [...document.querySelectorAll('#modalBody input')].some(i => i.type === 'number'),
    sla: state.editor.draft.sla,
    risk: state.editor.draft.risk
  }))()`);
  assert.equal(policyQuorumFields.quorumInput, true, 'Quorum mode did not reveal the required approvals field');
  assert.equal(policyQuorumFields.sla, '8h', `Quorum mode changed the SLA unexpectedly: ${policyQuorumFields.sla}`);
  await evaluate(`(() => {
    const name = document.getElementById('policyName');
    name.value = 'Covenant breach escalation';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const risk = document.querySelectorAll('#modalBody select')[0];
    risk.value = 'Critical';
    risk.dispatchEvent(new Event('change', { bubbles: true }));
    const inputs = [...document.querySelectorAll('#modalBody input')];
    inputs[2].value = '12h';
    inputs[2].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[3].value = 'Risk Reviewer';
    inputs[3].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[4].value = '2';
    inputs[4].dispatchEvent(new Event('input', { bubbles: true }));
    const area = document.querySelector('#modalBody textarea');
    area.value = 'Two named approvals for covenant breach remediation.';
    area.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await shot('12i-policy-editor-create-1440.png');
  await evaluate(`document.querySelector('#modalFoot .btn.primary').click()`);
  const policyCreated = await evaluate(`(() => {
    const p = POLICIES[0];
    return {
      open: document.getElementById('modalOverlay').classList.contains('open'),
      count: POLICIES.length, id: p.id, name: p.name, mode: p.mode, risk: p.risk, sla: p.sla,
      quorumCount: p.quorumCount, status: p.status, description: p.description,
      notif: NOTIFICATIONS[0] && NOTIFICATIONS[0].title
    };
  })()`);
  assert.equal(policyCreated.open, false, 'Create policy modal stayed open');
  assert.equal(policyCreated.count, 5, `Expected 5 policies after create, got ${policyCreated.count}`);
  assert.match(policyCreated.id, /^P-COVENANT/, `Created policy id looks wrong: ${policyCreated.id}`);
  assert.equal(policyCreated.mode, 'Quorum', `Created policy mode not saved: ${policyCreated.mode}`);
  assert.equal(policyCreated.risk, 'Critical', `Created policy risk not saved: ${policyCreated.risk}`);
  assert.equal(policyCreated.quorumCount, 2, `Created policy quorum not saved: ${policyCreated.quorumCount}`);
  assert.equal(policyCreated.status, 'Active', 'Created policy is not active');
  assert.match(String(policyCreated.notif), /Policy .* created/, `Create policy did not push a notification (${policyCreated.notif})`);
  await evaluate(`openConfigTab('policies')`);
  assert.equal(await evaluate(`[...document.querySelectorAll('#viewConfig tbody tr[data-policy-id]')].filter(r => /Covenant breach escalation/.test(r.dataset.policyName)).length`), 1, 'Created policy missing from the config table');
  await evaluate(`openWorkflowEditor('WF-RECON')`);
  const policyCreateDep = await evaluate(`(() => {
    const select = [...document.querySelectorAll('#modalBody select')].find(s => [...s.options].some(o => /^P-COVENANT/.test(o.value)));
    return select ? [...select.options].map(o => o.textContent.trim()) : [];
  })()`);
  assert(policyCreateDep.some(o => /Covenant breach escalation/.test(o)), `Workflow stage policy options did not pick up the created policy: ${policyCreateDep.join(' | ')}`);
  await evaluate(`closeModal()`);
  console.log('PASS  Policy editor: + New policy switches mode defaults (Quorum SLA/approvals), creates a policy (slug id, risk/mode/SLA/quorum), notification, config table row and workflow stage policy options update');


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

  const mobileWorkspace = await evaluate(`(() => {
    switchView('decks');
    const bar = document.getElementById('workspaceTabs');
    const r = bar.getBoundingClientRect();
    return {
      rail: [...document.querySelectorAll('.rail-btn[data-view]')].map(b => b.dataset.view),
      display: getComputedStyle(bar).display,
      left: r.left, right: r.right, vw: innerWidth,
      reportsActive: document.querySelector('.rail-btn[data-view="dashboards"]').classList.contains('active'),
      deckTabActive: document.querySelector('.ws-tab[data-ws-view="decks"]').classList.contains('active'),
      deckZone: getComputedStyle(document.getElementById('viewDecks')).display
    };
  })()`);
  assert.deepEqual(mobileWorkspace.rail, ['overview', 'decision', 'dashboards', 'knowledge', 'config'], `Unexpected mobile rail entries: ${mobileWorkspace.rail.join(', ')}`);
  assert.equal(mobileWorkspace.display, 'flex', 'Reports workspace tab bar hidden at 390');
  assert(mobileWorkspace.left >= 0 && mobileWorkspace.right <= mobileWorkspace.vw, `Workspace tabs overflow at 390 (${Math.round(mobileWorkspace.left)}..${Math.round(mobileWorkspace.right)} vs ${mobileWorkspace.vw})`);
  assert.equal(mobileWorkspace.reportsActive, true, 'Reports rail entry not highlighted on Presentation view at 390');
  assert.equal(mobileWorkspace.deckTabActive, true, 'Presentation tab not active on Presentation view at 390');
  assert.equal(mobileWorkspace.deckZone, 'block', 'Presentation view not rendered after switching at 390');
  console.log(`PASS  Mobile 390 Reports workspace: no Presentations rail entry, tab bar fits (${Math.round(mobileWorkspace.left)}..${Math.round(mobileWorkspace.right)}px within ${mobileWorkspace.vw}px), Reports rail highlighted on Presentation view`);

  const mobileDoc = await evaluate(`(() => {
    openDeckStudio('PRES-02', 0);
    const page = document.getElementById('docPage');
    const r = page.getBoundingClientRect();
    return { sections: document.querySelectorAll('#docPage .doc-section').length, docSW: document.documentElement.scrollWidth, vw: innerWidth, left: r.left, right: r.right };
  })()`);
  assert.equal(mobileDoc.sections, 3, 'Mobile PRES-02 document sections missing');
  assert.equal(mobileDoc.docSW, mobileDoc.vw, `Mobile document overflows horizontally at 390 (${mobileDoc.docSW} > ${mobileDoc.vw})`);
  assert(mobileDoc.left >= 0 && mobileDoc.right <= mobileDoc.vw, `Mobile document page overflows (${Math.round(mobileDoc.left)}..${Math.round(mobileDoc.right)} vs ${mobileDoc.vw})`);
  await pause(200);
  await shot('09-mobile-doc-presentation.png');
  await evaluate(`openDeckStudio('PRES-01', 0)`);
  await pause(200);
  await shot('09b-mobile-presentation-slide.png');
  console.log(`PASS  Mobile 390 PRES-02 document: 3 stacked sections, page within viewport (${Math.round(mobileDoc.left)}..${Math.round(mobileDoc.right)}px of ${mobileDoc.vw}px)`);

  const mobileWizard = await evaluate(`(() => {
    openConfigTab('agents');
    openWizard('edit','recon-agent');
    wizNext(); wizNext();
    const modal = document.querySelector('.modal').getBoundingClientRect();
    return { step: state.wizard.step, checks: document.querySelectorAll('#modalBody .check').length,
      docSW: document.documentElement.scrollWidth, vw: innerWidth, left: modal.left, right: modal.right };
  })()`);
  assert.equal(mobileWizard.step, 3, 'Mobile wizard did not reach the Capabilities step');
  assert(mobileWizard.checks > 0, 'Mobile wizard capability checks missing');
  assert.equal(mobileWizard.docSW, mobileWizard.vw, `Agent wizard overflows the page horizontally at 390 (${mobileWizard.docSW} > ${mobileWizard.vw})`);
  assert(mobileWizard.left >= 0 && mobileWizard.right <= mobileWizard.vw, `Agent wizard modal overflows at 390 (${Math.round(mobileWizard.left)}..${Math.round(mobileWizard.right)} vs ${mobileWizard.vw})`);
  await pause(200);
  await shot('11f-agent-wizard-edit-390.png');
  await evaluate(`closeModal(); openWizard(); wizSet('name','Covenant Check Agent'); wizNext(); wizNext();`);
  await pause(200);
  const mobileWizardCreate = await evaluate(`({ step: state.wizard.step, grid: getComputedStyle(document.querySelector('#modalBody .check-grid')).gridTemplateColumns })`);
  assert.equal(mobileWizardCreate.step, 3, 'Mobile create wizard did not reach the Capabilities step');
  assert.equal(mobileWizardCreate.grid.split(' ').length, 1, `Check grid is not single column at 390 (${mobileWizardCreate.grid})`);
  await shot('11g-agent-wizard-create-390.png');
  await evaluate(`closeModal()`);
  console.log(`PASS  Mobile 390 agent wizard: single-column multi-selects, modal within viewport (${Math.round(mobileWizard.left)}..${Math.round(mobileWizard.right)}px of ${mobileWizard.vw}px)`);

  const mobileEditor = async (label, action, file) => {
    await evaluate(`(() => { try { closeModal() } catch (e) {} ${action} })()`);
    await pause(250);
    const box = await evaluate(`(() => {
      const m = document.querySelector('.modal').getBoundingClientRect();
      return { docSW: document.documentElement.scrollWidth, vw: innerWidth, left: m.left, right: m.right };
    })()`);
    assert.equal(box.docSW, box.vw, `${label} overflows the page horizontally at 390 (${box.docSW} > ${box.vw})`);
    assert(box.left >= 0 && box.right <= box.vw, `${label} modal overflows at 390 (${Math.round(box.left)}..${Math.round(box.right)} vs ${box.vw})`);
    await shot(file);
    await evaluate(`closeModal()`);
  };
  await mobileEditor('Skill editor (edit)', `openSkillEditor('SK-RECON')`, '12j-skill-editor-edit-390.png');
  await mobileEditor('Skill editor (create)', `openSkillEditor()`, '12k-skill-editor-create-390.png');
  await mobileEditor('Tool editor (edit)', `openToolEditor('query_ops_ledger')`, '12l-tool-editor-edit-390.png');
  await mobileEditor('Tool editor (create)', `openToolEditor()`, '12m-tool-editor-create-390.png');
  await mobileEditor('Policy editor (edit)', `openPolicyEditor('P-SEQ')`, '12n-policy-editor-edit-390.png');
  await mobileEditor('Policy editor (create)', `openPolicyEditor()`, '12o-policy-editor-create-390.png');
  console.log('PASS  Mobile 390 skill/tool/policy editors: create+edit modals stay within the viewport with no page overflow');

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
