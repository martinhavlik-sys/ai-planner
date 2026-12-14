import { createRequire } from 'node:module'; const puppeteer = createRequire('/opt/npm-tools/node_modules/')('puppeteer');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
const base = process.argv[2] || 'http://127.0.0.1:8766/index.html';
const out = [];
for (const [w, h] of [[375, 667], [390, 844], [430, 932]]) for (const who of ['a', 'b', 'd']) {
  await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.goto(base); await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await page.goto(base);
  await page.waitForSelector('input[name=email]'); await page.type('input[name=email]', `planner-${who}@example.invalid`); await page.type('input[name=password]', 'x');
  await page.click('button.isPrimary'); await page.waitForSelector('.lgMain'); await new Promise(r => setTimeout(r, 600));
  for (const view of who === 'd' ? ['Report'] : ['Kalendár', 'Tabuľka', 'Kanban', 'Report']) {
    await page.evaluate(v => { if (v === 'Report') [...document.querySelectorAll('.lgBottomBar button')].find(b => b.textContent.includes('Report'))?.click();
      else { [...document.querySelectorAll('.lgBottomBar button')].find(b => b.textContent.includes('Plocha'))?.click(); setTimeout(() => [...document.querySelectorAll('.lgToolbar .lgSegment button')].find(b => b.textContent === v)?.click(), 50); } }, view);
    await new Promise(r => setTimeout(r, 400));
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll('.lgApp *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.right > vw + 1 || b.left < -1) && !e.closest('.lgCalScroll, .lgKanban, .lgTableWrap'); })
        .slice(0, 4).map(e => (e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().right));
      return { scrollW: document.documentElement.scrollWidth, vw, wide };
    });
    out.push(`${w} ${who} ${view}: ${r.scrollW > r.vw ? '✗ presah ' + (r.scrollW - r.vw) + 'px ' + r.wide.join(', ') : '✓'}`);
  }
}
console.log(out.join('\n')); await browser.close();
