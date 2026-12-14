import { createRequire } from 'node:module'; const puppeteer = createRequire('/opt/npm-tools/node_modules/')('puppeteer');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
const wait = ms => new Promise(r => setTimeout(r, ms)); const res = []; const rec = (t, ok, info = '') => res.push(`${ok ? '✓' : '✗'} ${t}${info ? ' — ' + info : ''}`);
const log = () => page.evaluate(() => window.__mockLog.slice());
const text = () => page.evaluate(() => document.body.innerText);
async function login(who, mobile = false) {
  await page.setViewport(mobile ? { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { width: 1360, height: 860 });
  await page.goto('http://127.0.0.1:8766/index.html'); await page.evaluate(() => sessionStorage.clear()); await page.goto('http://127.0.0.1:8766/index.html');
  await page.waitForSelector('input[name=email]'); await page.type('input[name=email]', `planner-${who}@example.invalid`); await page.type('input[name=password]', 'x');
  await page.click('button.isPrimary'); await page.waitForSelector('.lgMain'); await wait(700);
}
async function block(name) { await page.evaluate(() => { const s = document.querySelector('.lgCalScroll'); if (s) s.scrollTop = 0; window.scrollTo(0, 0); }); const all = await page.$$('.lgBlock'); for (const b of all) if ((await b.evaluate(e => e.textContent)).includes(name)) return b; return null; }
async function col(i) { const cols = await page.$$('.lgDayCol'); return cols[i].boundingBox(); }

// --- A: presun myšou, Späť
await login('a');
let b = await block('súkromná'); let bb = await b.boundingBox(); const c1 = await col(1);
const y13 = c1.y + c1.height * ((13 - 6) / 16) + 2;
await page.mouse.move(bb.x + 20, bb.y + 6); await page.mouse.down(); await new Promise(r => setTimeout(r, 200)); await page.mouse.move(bb.x + 60, bb.y + 40, { steps: 4 });
await page.mouse.move(c1.x + 30, y13, { steps: 8 }); const ghost = await page.$('.lgGhost'); rec('A: počas ťahania je viditeľný cieľ', !!ghost, ghost ? await ghost.evaluate(e => e.textContent) : '');
await page.mouse.up(); await wait(400);
let l = await log(); const patch = l.filter(x => x.startsWith('PATCH') && x.includes('calendar_slots')).pop();
rec('A: presun uložený s kontrolou verzie', !!patch && patch.includes('write_version=eq.1'));
let t = await text(); rec('A: toast s časom a Späť', /Presunuté na .* 13:00/.test(t) && t.includes('Späť'), (t.match(/Presunuté na [^\n]*/) || [''])[0]);
b = await block('súkromná'); rec('A: blok 13:00–14:00 (trvanie bez zmeny)', (await b.evaluate(e => e.textContent)).includes('13:00–14:00'));
await page.evaluate(() => [...document.querySelectorAll('.lgToast button')].find(x => x.textContent === 'Späť').click()); await wait(400);
b = await block('súkromná'); rec('A: Späť vrátil blok na 09:00', (await b.evaluate(e => e.textContent)).includes('09:00–10:00'));
// --- klik do voľného slotu
const c2 = await col(2); await page.mouse.click(c2.x + 40, c2.y + c2.height * ((15.2 - 6) / 16)); await wait(300);
const startVal = await page.$eval('#lgTaskForm select', s => s.value).catch(() => null);
const vals = await page.$$eval('#lgTaskForm input, #lgTaskForm select', els => els.map(e => e.value));
rec('Klik do voľného slotu predvyplní dátum a čas 15:00 / 30 min', vals.includes('15:00') && vals.includes('0.5'), vals.join(' | '));
await page.type('#lgTaskForm input', 'QA nová úloha'); await page.click('.lgSheetFoot button[type=submit]'); await wait(500);
l = await log(); rec('Uloženie vytvorí úlohu a blok', l.some(x => x.startsWith('POST /rest/v1/tasks')) && l.some(x => x.startsWith('POST /rest/v1/calendar_slots')));
rec('Nový blok je v kalendári', !!(await block('QA nová úloha')));
// --- Späť bez uloženia
b = await block('súkromná'); await b.evaluate(e => e.scrollIntoView({ block: 'center' })); await wait(200); await b.click(); await wait(300);
rec('Ťuk otvorí detail', (await text()).includes('Detail úlohy'));
await page.evaluate(() => [...document.querySelectorAll('.lgSheetFoot button')].find(x => x.textContent === 'Upraviť').click()); await wait(200);
await page.evaluate(() => [...document.querySelectorAll('.lgSheetFoot button')].find(x => x.textContent === 'Späť bez uloženia').click()); await wait(200);
rec('Bez zmeny sa vráti hneď (do detailu)', (await text()).includes('Detail úlohy') && !(await text()).includes('Máte neuložené zmeny'));
await page.evaluate(() => [...document.querySelectorAll('.lgSheetFoot button')].find(x => x.textContent === 'Upraviť').click()); await wait(200);
await page.click('#lgTaskForm input', { clickCount: 3 }); await page.type('#lgTaskForm input', 'Zmenené');
await page.click('.lgBack'); await wait(200); t = await text();
rec('Pri zmene ponúkne Pokračovať v úprave / Zahodiť zmeny', t.includes('Pokračovať v úprave') && t.includes('Zahodiť zmeny'));
await page.evaluate(() => [...document.querySelectorAll('.lgConfirm button')].find(x => x.textContent === 'Pokračovať v úprave').click()); await wait(150);
const kept = await page.$eval('#lgTaskForm input', i => i.value); rec('Pokračovať zachová rozpracovaný text', kept !== 'SYN A · súkromná úloha' && kept.includes('Zmenené'), kept);
await page.keyboard.press('Escape'); await wait(150);
await page.evaluate(() => [...document.querySelectorAll('.lgConfirm button')].find(x => x.textContent === 'Zahodiť zmeny').click()); await wait(200);
t = await text(); l = await log();
rec('Zahodiť zmeny: späť v detaile s pôvodným názvom, bez zápisu', t.includes('SYN A · súkromná úloha') && !l.some(x => x.startsWith('PATCH /rest/v1/tasks')));
// zobraziť v kalendári
await page.evaluate(() => [...document.querySelectorAll('.lgSheetFoot button')].find(x => x.textContent === 'Zobraziť v kalendári').click()); await wait(400);
rec('Zobraziť v kalendári zvýrazní blok', !!(await page.$('.lgBlock.isFocused')));
// téma
await page.click('button[aria-label=Menu]'); await page.evaluate(() => [...document.querySelectorAll('.lgMenu button')].find(x => x.textContent === 'Tmavá').click()); await wait(150);
rec('Prepnutie na tmavú tému', (await page.$eval('.lgApp', e => e.dataset.mode)) === 'dark');
await page.evaluate(() => [...document.querySelectorAll('.lgMenu button')].find(x => x.textContent === 'Tabuľka').click()); await wait(150);
await page.evaluate(() => [...document.querySelectorAll('.lgMenu button')].find(x => x.textContent === 'Odhlásiť sa').click()); await wait(400);
t = await text(); rec('Odhlásenie vráti prihlasovací formulár', t.includes('Boli ste odhlásený') && t.includes('Prihlásiť sa'));

// --- B: iný predvolený pohľad
await login('b'); await page.click('button[aria-label=Menu]'); await page.evaluate(() => [...document.querySelectorAll('.lgMenu button')].find(x => x.textContent === 'Kanban').click());
await page.evaluate(() => sessionStorage.clear()); await login('b'); rec('B: uložený vlastný predvolený pohľad (Kanban)', !!(await page.$('.lgKanban')));
await login('a'); rec('A: zostáva Tabuľka (iný predvolený pohľad)', !!(await page.$('.lgTable')));

// --- C: cudziu zdieľanú nemôže presunúť
await login('c'); const before = (await log()).length;
b = await block('zdieľaná'); bb = await b.boundingBox(); const cc = await col(2);
await page.mouse.move(bb.x + 20, bb.y + 6); await page.mouse.down(); await page.mouse.move(cc.x + 30, cc.y + 300, { steps: 8 }); await page.mouse.up(); await wait(300);
l = (await log()).slice(before); rec('C: cudzí zdieľaný blok sa nedá presunúť', !l.some(x => x.startsWith('PATCH')) && !(await page.$('.lgGhost')));
b = await block('zdieľaná'); await b.evaluate(e => e.scrollIntoView({ block: 'center' })); await b.click(); await wait(300); const ct = await text(); rec('C: detail cudzej zdieľanej úlohy bez Upraviť', ct.includes('Detail úlohy') && !(await page.$$eval('.lgSheetFoot button', bs => bs.map(x => x.textContent))).includes('Upraviť') && ct.includes('iba na čítanie')); await page.click('.lgBack'); await wait(200);

// --- dotyk: dlhé podržanie a ťahanie
await login('a', true); await page.evaluate(() => [...document.querySelectorAll('.lgToolbar .lgSegment button')].find(x => x.textContent === 'Kalendár').click()); await wait(400);
b = await block('súkromná'); bb = await b.boundingBox(); const tc = await col(0);
const cdp = await page.createCDPSession();
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
await touch('touchStart', bb.x + 20, bb.y + 8); await wait(550);
for (let i = 1; i <= 10; i++) { await touch('touchMove', bb.x + 20, bb.y + 8 + i * 22); await wait(20); }
const touchGhost = !!(await page.$('.lgGhost')); await touch('touchEnd'); await wait(400);
l = await log(); rec('Dotyk: dlhé podržanie + ťahanie presunie blok', touchGhost && l.filter(x => x.startsWith('PATCH') && x.includes('calendar_slots')).length >= 1, touchGhost ? '' : 'cieľ sa nezobrazil');
// swipe bez podržania nesmie presúvať
const n0 = (await log()).filter(x => x.startsWith('PATCH')).length;
b = await block('zdieľaná'); bb = await b.boundingBox();
await touch('touchStart', bb.x + 20, bb.y + 8); for (let i = 1; i <= 6; i++) { await touch('touchMove', bb.x + 20, bb.y + 8 + i * 30); await wait(15); } await touch('touchEnd'); await wait(300);
rec('Dotyk: obyčajný swipe nepresúva blok', (await log()).filter(x => x.startsWith('PATCH')).length === n0);

console.log(res.join('\n')); console.log('chyby stránky:', JSON.stringify(errors));
await browser.close();
