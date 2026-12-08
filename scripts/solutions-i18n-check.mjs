import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:5173/ai-solutions-platform/poc/index.html';
const chromePath = process.env.CHROME_PATH || `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'poc-i18n-'));
const chrome = spawn(chromePath, ['--headless=new', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (probe, message, timeout = 30000) => {
  const end = Date.now() + timeout;
  do { if (await probe()) return; await pause(100); } while (Date.now() < end);
  throw new Error(message);
};
const portFile = path.join(profile, 'DevToolsActivePort');
await until(() => fs.existsSync(portFile), 'Chrome did not start');
const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 0;
const pending = new Map();
ws.onmessage = event => {
  const message = JSON.parse(event.data);
  const request = pending.get(message.id);
  if (request) { pending.delete(message.id); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
};

const ALLOW = /\b(Control Tower|EOD|Light-ML|Light ML|ML|Z-Score|IQR|RAG|MCP|A2A|AG-UI|SSE|SQL|Python|Java|React|HTML|PDF|CSV|API|LLM|AI|KPI|SLA|VPC|CRM|GitHub|Happy Liang|USD|PRES-\d+|WF-[A-Z]+|D-[A-Z]+-\d+|AL-[A-Z]+-\d+|KB-\d+|BRF-\d+|ST-\d+|R-\d+|SK-[A-Z]+|P-[A-Z]+|ML-\d+|v\d+(?:\.\d+)*|[A-Za-z_]+_[A-Za-z_0-9]+|[A-Za-z_]+\.(?:pdf|md|json|html)|p\.\d+|#?[A-Z]{2,}-\d+|presentation\.[a-z_]+)\b/g;
const englishSentences = `(() => {
  const out = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const p = w.currentNode.parentElement;
    if (p && p.closest('script,style,textarea,code,pre')) continue;
    const t = w.currentNode.nodeValue.trim();
    if (!t || !/[A-Za-z]{4,}/.test(t)) continue;
    const stripped = t.replace(${ALLOW}, '').replace(/[\\d\\s.,%$€£:;()\\-–—\\/→←↗+<>=·|&]/g, ' ');
    if (/[A-Za-z]{4,}\\s+[A-Za-z]{2,}/.test(stripped)) out.add(t.slice(0, 160));
  }
  return [...out];
})()`;

let failures = 0;
const check = (name, ok, detail = '') => { if (ok) console.log('PASS', name); else { failures++; console.log('FAIL', name, detail); } };

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await until(() => evaluate(`document.title.includes('Control Tower')`), 'PoC did not render');
await pause(1200);

const views = ['overview', 'decision', 'dashboards', 'decks', 'knowledge', 'config'];
for (const lang of ['hant', 'hans']) {
  await evaluate(`setLang('${lang}')`);
  await pause(900);
  check(`${lang}: html lang`, await evaluate(`document.documentElement.lang`) === (lang === 'hant' ? 'zh-Hant' : 'zh-Hans'), await evaluate(`document.documentElement.lang`));
  for (const view of views) {
    await evaluate(`switchView('${view}')`);
    await pause(500);
    const left = await evaluate(englishSentences);
    check(`${lang}/${view}: no English sentences`, left.length === 0, JSON.stringify(left.slice(0, 6)));
  }
  const states = [
    ['decision-detail', `openDecision('D-BRF-1042')`],
    ['signal-drawer', `openSignal('AL-FEED-01')`],
    ['guide', `openMap('card','guide')`],
    ['main-agent', `openMainAgent('ask')`],
    ['notifications', `toggleNotifPanel()`],
    ['report-builder', `openReportBuilder()`],
    ['wizard-create', `openWizard()`],
    ['wizard-work', `openWizard(); wizSet('name','Reconciliation Agent'); wizNext()`],
    ['wizard-capabilities', `openWizard(); wizSet('name','Reconciliation Agent'); wizNext(); wizNext()`],
    ['wizard-edit', `openWizard('edit','recon-agent')`],
    ['workflow-editor', `openWorkflowEditor()`],
    ['workflow-editor-gate', `openWorkflowEditor(); wfStageChange(0,'executor','gate')`],
    ['skill-editor-create', `openSkillEditor()`],
    ['skill-editor-edit', `openSkillEditor('SK-RECON')`],
    ['tool-editor-create', `openToolEditor()`],
    ['tool-editor-edit', `openToolEditor('query_ops_ledger')`],
    ['policy-editor-create', `openPolicyEditor()`],
    ['policy-editor-edit', `openPolicyEditor('P-SEQ')`],
    ['policy-editor-auto', `openPolicyEditor('P-AUTO')`]
  ];
  for (const [name, action] of states) {
    await evaluate(`(() => { try { ${action} } catch (e) {} })()`);
    await pause(600);
    const left = await evaluate(englishSentences);
    check(`${lang}/${name}: no English sentences`, left.length === 0, JSON.stringify(left.slice(0, 5)));
    await evaluate(`(() => { try{closeModal()}catch(e){} try{closeDrawer()}catch(e){} try{closeMap()}catch(e){} try{closeMainAgent()}catch(e){} try{ if(state.notifOpen) toggleNotifPanel() }catch(e){} })()`);
    await pause(200);
  }
}

await evaluate(`setLang('en')`);
await pause(800);
const cjk = await evaluate(`(() => { const m = document.body.innerText.match(/[\\u4e00-\\u9fff]/g); return m ? m.length : 0; })()`);
check('en: no CJK after round-trip', cjk === 0, String(cjk));
check('en: html lang', await evaluate(`document.documentElement.lang`) === 'en');

console.log(`i18n checks: ${failures} failure(s)`);
ws.close();
chrome.kill();
process.exit(failures ? 1 : 0);
