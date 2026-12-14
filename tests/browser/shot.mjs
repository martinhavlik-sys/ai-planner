import { createRequire } from 'node:module'; const puppeteer = createRequire('/opt/npm-tools/node_modules/')('puppeteer');
const [,, scenario] = process.argv;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
async function login(who, mobile = false, dark = false) {
  await page.setViewport(mobile ? { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { width: 1360, height: 860 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
  await page.goto('http://127.0.0.1:8765/index.html'); await page.evaluate(() => sessionStorage.clear());
  await page.goto('http://127.0.0.1:8765/index.html');
  await page.waitForSelector('input[name=email]');
  await page.type('input[name=email]', `planner-${who}@example.invalid`); await page.type('input[name=password]', 'x');
  await page.click('button.isPrimary'); await page.waitForSelector('.lgTop h1'); await new Promise(r => setTimeout(r, 600));
}
const out = (n) => page.screenshot({ path: `/home/claude/qa/${n}.png` });
const s = scenario;
if (s === 'desktop') { await page.setViewport({ width: 1360, height: 860 }); await page.goto('http://127.0.0.1:8765/index.html'); await page.waitForSelector('input[name=email]'); await out('00-login'); await login('a'); await out('01-a-calendar'); }
if (s === 'mobile') { await login('a', true); await out('02-a-mobile'); await page.tap('.lgFab'); await new Promise(r => setTimeout(r, 300)); await out('03-a-mobile-new'); }
if (s === 'darkreport') { await login('a', false, true); await page.click('.lgTabs button:nth-child(2)'); await new Promise(r => setTimeout(r, 500)); await out('04-a-report-dark'); }
if (s === 'analyst') { await login('d', true); await new Promise(r => setTimeout(r, 800)); await out('05-d-mobile-report'); }
if (s === 'detailC') { await login('c'); const b = await page.$$('.lgBlock'); for (const x of b) { const t = await x.evaluate(e => e.textContent); if (t.includes('zdieľaná')) { await x.click(); break; } } await new Promise(r => setTimeout(r, 300)); await out('06-c-detail-readonly'); }
console.log(JSON.stringify({ errors: errors.slice(0, 5), log: await page.evaluate(() => (window.__mockLog || []).slice(-6)) }));
await browser.close();
