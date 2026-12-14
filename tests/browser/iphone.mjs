import { createRequire } from 'node:module'; const puppeteer = createRequire('/opt/npm-tools/node_modules/')('puppeteer');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1');
await page.setViewport({ width: 390, height: 664, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const base = 'http://127.0.0.1:8766/index.html';
await page.goto(base); await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await page.goto(base);
await page.waitForSelector('input[name=email]');
const loginFont = await page.$eval('input[name=email]', e => getComputedStyle(e).fontSize);
await page.type('input[name=email]', 'planner-b@example.invalid'); await page.type('input[name=password]', 'x');
await page.click('button.isPrimary'); await page.waitForSelector('.lgMain'); await new Promise(r => setTimeout(r, 700));
const r = await page.evaluate(() => ({ bar: getComputedStyle(document.querySelector('.lgBottomBar')).bottom, scrollW: document.documentElement.scrollWidth, vw: innerWidth,
  fonts: [...new Set([...document.querySelectorAll('.lgApp input:not([type=checkbox]), .lgApp select')].map(e => getComputedStyle(e).fontSize))] }));
await page.screenshot({ path: import.meta.dirname + '/iphone-b.png' });
console.log(JSON.stringify({ loginFont, ...r }));
await browser.close();
