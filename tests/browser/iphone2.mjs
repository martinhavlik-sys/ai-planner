import { createRequire } from 'node:module'; const puppeteer = createRequire('/opt/npm-tools/node_modules/')('puppeteer');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1');
const base = 'http://127.0.0.1:8766/index.html'; const out = [];
for (const [w, h, name] of [[375, 668, '375'], [390, 750, '390'], [1360, 860, 'desktop']]) {
  await page.setViewport({ width: w, height: h, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 2 });
  await page.goto(base); await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await page.goto(base);
  await page.waitForSelector('input[name=email]'); await page.type('input[name=email]', 'planner-a@example.invalid'); await page.type('input[name=password]', 'x');
  await page.click('button.isPrimary'); await page.waitForSelector('.lgMain'); await new Promise(r => setTimeout(r, 700));
  for (const v of ['Kalendár', 'Tabuľka']) {
    await page.evaluate(v => [...document.querySelectorAll('.lgViewSeg button')].find(b => b.textContent === v)?.click(), v); await new Promise(r => setTimeout(r, 300));
    const r = await page.evaluate(() => { const cs = document.querySelector('.lgCalScroll')?.getBoundingClientRect(); const bar = document.querySelector('.lgBottomBar'); const bb = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect() : null;
      const segRows = [...document.querySelectorAll('.lgSegment')].filter(s => s.offsetParent).map(s => Math.round(s.getBoundingClientRect().height));
      return { overflow: document.documentElement.scrollWidth - innerWidth, calTop: cs && Math.round(cs.top), calBottom: cs && Math.round(cs.bottom), barTop: bb && Math.round(bb.top), segHeights: segRows }; });
    out.push(`${name} ${v}: ${JSON.stringify(r)}`);
    if (v === 'Kalendár') await page.screenshot({ path: `${import.meta.dirname}/m-${name}.png` });
  }
}
console.log(out.join('\n')); await browser.close();
