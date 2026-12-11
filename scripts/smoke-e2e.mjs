// Optional browser smoke test. Requires Playwright (not a project dependency):
//   npm i -g playwright && npx playwright install chromium
//   BASE=http://127.0.0.1:4173/ OUT=/tmp node scripts/smoke-e2e.mjs
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://127.0.0.1:4173/';
const OUT = process.env.OUT ?? '.';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const step = async (name, fn) => { try { await fn(); console.log('OK  ', name); } catch (e) { console.log('FAIL', name, '-', e.message.split('\n')[0]); } };
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });

await page.goto(BASE, { waitUntil: 'networkidle' });
await step('canvas renders nodes', async () => { await page.waitForSelector('.react-flow__node', { timeout: 10000 }); console.log('     nodes:', await page.locator('.react-flow__node').count()); });
await shot('01-canvas');
await step('select node shows inspector', async () => { await page.locator('.react-flow__node').filter({ hasText: 'API Key' }).first().click(); await page.getByText('Configuration').first().waitFor(); });
await shot('02-inspector');
await step('bottom panel generated code', async () => { await page.getByRole('button', { name: 'Generated code' }).click(); await page.waitForSelector('.monaco-editor', { timeout: 15000 }); });
await shot('03-code');
await step('validation tab', async () => { await page.getByRole('button', { name: /^Validation/ }).click(); });
await step('add node by double-click palette', async () => { const before = await page.locator('.react-flow__node').count(); await page.locator('aside').first().getByText('Request headers', { exact: true }).dblclick(); await page.waitForTimeout(300); const after = await page.locator('.react-flow__node').count(); if (after !== before + 1) throw new Error(`${before}->${after}`); });
await step('undo removes it', async () => { const before = await page.locator('.react-flow__node').count(); await page.getByTitle('Undo (Ctrl+Z)').click(); await page.waitForTimeout(300); const after = await page.locator('.react-flow__node').count(); if (after !== before - 1) throw new Error(`${before}->${after}`); });
await step('redo restores it', async () => { const before = await page.locator('.react-flow__node').count(); await page.getByTitle('Redo (Ctrl+Shift+Z)').click(); await page.waitForTimeout(300); const after = await page.locator('.react-flow__node').count(); if (after !== before + 1) throw new Error(`${before}->${after}`); });
await step('drag from palette', async () => {
  const before = await page.locator('.react-flow__node').count();
  await page.locator('aside').first().getByText('Polling interval', { exact: true }).dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 500, y: 600 } });
  await page.waitForTimeout(300);
  const after = await page.locator('.react-flow__node').count(); if (after !== before + 1) throw new Error(`${before}->${after}`);
});
await step('examples dialog: open each', async () => {
  for (const t of ['API key authentication', 'Basic authentication', 'OAuth 2.0 client credentials', 'OAuth 2.0 authorization code + refresh', 'Paginated REST API ingestion', 'Custom JSON audit log ingestion']) {
    await page.getByRole('button', { name: 'Examples' }).click();
    await page.getByRole('button', { name: new RegExp(t.replace(/[.+]/g, '\\$&')) }).click();
    await page.waitForTimeout(250);
    const v = await page.locator('header button').filter({ hasText: 'Validate' }).innerText();
    console.log('     ', t, '-> errors/warnings', v.split('\n').pop());
  }
});
await shot('04-audit-example');
await step('playground mock send', async () => {
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByRole('button', { name: /API key authentication/ }).click();
  await page.getByRole('button', { name: 'Playground' }).click();
  await page.getByRole('button', { name: 'Load from workflow' }).click();
  await page.getByPlaceholder('API key').fill('demo-key');
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.getByText('200 OK').waitFor({ timeout: 5000 });
});
await step('playground events + pagination', async () => {
  await page.getByRole('button', { name: /^Events \(10\)/ }).click();
  await page.getByRole('button', { name: /^Pagination/ }).click();
  await page.getByRole('button', { name: 'Fetch next page' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Fetch next page' }).click();
  await page.waitForTimeout(400);
  const txt = await page.getByText(/Total events collected/).innerText(); console.log('     ', txt);
});
await shot('05-playground');
await step('jwt tab via oauth example token', async () => {
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByRole('button', { name: /OAuth 2.0 client credentials/ }).click();
  await page.getByRole('button', { name: 'Playground' }).click();
  await page.getByPlaceholder('Client ID').fill('demo');
  await page.getByPlaceholder('Client secret').fill('demo');
  await page.getByRole('button', { name: 'Request token' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'JWT' }).click();
  await page.getByText('https://auth.contoso.example').first().waitFor({ timeout: 3000 });
});
await shot('06-jwt');
await step('generate schema -> designer -> apply', async () => {
  await page.getByRole('button', { name: 'Load from workflow' }).click();
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.getByText('200 OK').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Generate table schema' }).click();
  await page.getByText(/Source → destination mapping/).waitFor();
});
await shot('07-schema');
await step('import generated solution', async () => {
  await page.getByRole('button', { name: 'Workflow' }).click();
  await page.getByRole('button', { name: 'Generated code' }).click();
  await page.getByRole('button', { name: 'Solution mainTemplate' }).click();
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByRole('dialog').locator('textarea.input').fill(JSON.stringify({ kind: 'RestApiPoller', name: 'X', properties: { auth: { type: 'Basic', UserName: "[[parameters('u')]", Password: "[[parameters('p')]" }, request: { apiEndpoint: 'https://api.contoso.example/alerts' }, response: { eventsJsonPaths: ['$.alerts'], format: 'json' }, dcrConfig: { streamName: 'Custom-X' } } }));
  await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
  await page.getByText('Import complete').waitFor();
  await page.getByRole('button', { name: 'Open workflow' }).click();
});
await shot('08-imported');
await step('export zip', async () => {
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByRole('button', { name: /Custom JSON audit/ }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export ZIP' }).click()]);
  const p = `${OUT}/${dl.suggestedFilename()}`; await dl.saveAs(p); console.log('     saved', p);
});
await step('autosave persists across reload', async () => {
  await page.waitForTimeout(1200);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.react-flow__node');
  const name = await page.locator('header').innerText(); if (!/Contoso Audit JSON/.test(name)) throw new Error('not restored');
});
console.log('ERRORS:', errors.length ? errors : 'none');
await browser.close();
