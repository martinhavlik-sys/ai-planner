import { createRequire } from 'node:module'; const puppeteer = createRequire('/opt/npm-tools/node_modules/')('puppeteer');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
const wait = ms => new Promise(r => setTimeout(r, ms)); const res = []; const rec = (t, ok, info = '') => res.push(`${ok ? '✓' : '✗'} ${t}${info ? ' — ' + info : ''}`);
const ev = (f, ...a) => page.evaluate(f, ...a); const text = () => ev(() => document.body.innerText);
const clickText = (sel, t) => page.evaluate((sel, t) => { const b = [...document.querySelectorAll(sel)].find(x => x.textContent.trim() === t); if (!b) throw new Error('nenájdené: ' + t); b.click(); }, sel, t);
const posts = p => ev(p => window.__mockLog.filter(x => x.startsWith('POST ' + p)).length, p);
async function login(who, tz) {
  await page.setViewport({ width: 1360, height: 860 }); if (tz) await page.emulateTimezone(tz);
  await page.goto('http://127.0.0.1:8765/index.html'); await ev(() => { sessionStorage.clear(); localStorage.clear(); }); await page.goto('http://127.0.0.1:8765/index.html');
  await page.waitForSelector('input[name=email]'); await page.type('input[name=email]', `planner-${who}@example.invalid`); await page.type('input[name=password]', 'x');
  await page.click('button.isPrimary'); await page.waitForSelector('.lgMain'); await wait(700);
}
async function block(name) { const all = await page.$$('.lgBlock'); for (const b of all) if ((await b.evaluate(e => e.textContent)).includes(name)) return b; return null; }
async function dragTo(name, dayIdx, hour) {
  const b = await block(name); await b.evaluate(e => e.scrollIntoView({ block: 'center' })); await wait(150); const bb = await b.boundingBox();
  const cols = await page.$$('.lgDayCol'); const c = await cols[dayIdx].boundingBox();
  await page.mouse.move(bb.x + 20, bb.y + 6); await page.mouse.down(); await wait(200); await page.mouse.move(bb.x + 40, bb.y + 30, { steps: 4 });
  await page.mouse.move(c.x + 30, c.y + c.height * ((hour - 6) / 16) + 6, { steps: 8 }); await page.mouse.up(); await wait(500);
}
async function newTask(title, opts = {}) {
  if (await page.$('.lgSheet')) { await page.keyboard.press('Escape'); await wait(250); }
  await page.click('.lgDesktopOnly'); await wait(250); await page.type('#lgTaskForm input', title);
  if (opts.dbl) await ev(() => { const b = document.querySelector('.lgSheetFoot button[type=submit]'); b.click(); b.click(); b.click(); });
  else await page.click('.lgSheetFoot button[type=submit]');
  await wait(700);
}
const count = t => ev(t => window.__tasks().filter(x => x.title === t).length, t);

try {
// --- relácia
await login('a');
await ev(() => window.__expireToken());
await dragTo('súkromná', 1, 13);
let t = await text(); let r = await ev(() => window.__mock.refreshes);
rec('Vypršaný JWT: akcia sa po obnove tokenu dokončí', /Presunuté na/.test(t) && r === 1, `obnovy: ${r}`);
await ev(() => { const k = 'ai-planner-cloud-session-v1'; const s = JSON.parse(sessionStorage.getItem(k)); s.expiresAt = Math.floor(Date.now() / 1000) + 20; sessionStorage.setItem(k, JSON.stringify(s)); });
// relácia v pamäti aplikácie sa obnoví pri návrate do karty
await ev(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }); await wait(400);
rec('Návrat do karty skontroluje reláciu bez chyby', !(await text()).includes('Prihlásiť sa'));
await ev(() => { window.__mock.offline = true; window.__expireToken(); }); 
await ev(() => [...document.querySelectorAll('.lgMenu button, button')].find(x => x.getAttribute('aria-label') === 'Menu').click()); await clickText('.lgMenu button', 'Obnoviť údaje'); await wait(600);
t = await text(); rec('Bez siete: relácia ostane, zobrazí sa chyba siete', !t.includes('Prihlásiť sa') && t.includes('nie je dostupné'), (t.match(/Testovacie prostredie[^\n]*/) || [''])[0]);
await ev(() => { window.__mock.offline = false; window.__mock.failRefresh = true; window.__expireToken(); });
await ev(() => document.querySelector('button[aria-label=Menu]').click()); await clickText('.lgMenu button', 'Obnoviť údaje'); await wait(700);
t = await text(); rec('Zamietnutá obnova: odhlásenie so správou', t.includes('Prihlásiť sa') && t.includes('Relácia vypršala'));
await ev(() => { window.__mock.failRefresh = false; });

// --- duplicity
await login('a');
let p0 = await posts('/rest/v1/tasks'); await newTask('QA dvojklik', { dbl: true });
const pd = (await posts('/rest/v1/tasks')) - p0, cd = await count('QA dvojklik'); rec('Trojitý klik na Uložiť vytvorí jednu úlohu', pd === 1 && cd === 1, `POST ${pd}, úloh ${cd}`);
await ev(() => { window.__mock.dropAfterCommit = 'tasks'; }); await newTask('QA výpadok'); await wait(800);
t = await text(); rec('Výpadok siete po uložení: druhá kópia nevznikne', (await count('QA výpadok')) === 1 && t.includes('úloha sa však uložila'), `úloh ${await count('QA výpadok')}; ${(t.match(/Spojenie[^\n]*|Testovacie prostredie[^\n]*/) || [''])[0]}`);
await page.click('.lgSheetFoot button[type=submit]'); await wait(600);
rec('… a ďalší pokus iba doplní blok', (await count('QA výpadok')) === 1 && !!(await block('QA výpadok')));
await ev(() => { window.__mock.failSlotPost = true; }); await newTask('QA blok zlyhal');
t = await text(); rec('Zlyhaný blok: úloha uložená raz, formulár ostane otvorený', (await count('QA blok zlyhal')) === 1 && t.includes('blok v kalendári nie'));
await page.click('.lgSheetFoot button[type=submit]'); await wait(600);
rec('… opakovanie doplní blok bez duplicitnej úlohy', (await count('QA blok zlyhal')) === 1 && !!(await block('QA blok zlyhal')));

// --- súbežná úprava
const openEdit = async name => { while (await page.$('.lgSheet')) { await page.keyboard.press('Escape'); await wait(250); if (await page.$('.lgConfirm')) await clickText('.lgConfirm button', 'Zahodiť zmeny'); } const b = await block(name); await b.evaluate(e => e.scrollIntoView({ block: 'center' })); await wait(150); await b.click(); await wait(300); await clickText('.lgSheetFoot button', 'Upraviť'); await wait(250); };
await openEdit('súkromná');
await page.click('#lgTaskForm textarea', { clickCount: 3 }); await page.type('#lgTaskForm textarea', 'moja poznámka');
await ev(() => window.__bump(1, { status: 'Caka' }));
await page.click('.lgSheetFoot button[type=submit]'); await wait(800);
t = await text(); const keptNote = await page.$eval('#lgTaskForm textarea', x => x.value).catch(() => null);
const formStatus = await page.$$eval('#lgTaskForm select', els => els.map(e => e.value)); rec('Konflikt: upozornenie s tým, čo sa zmenilo, formulár má stav kolegu', t.includes('Úlohu medzitým zmenil niekto iný') && t.includes('Zmenené: stav') && formStatus.includes('Caka'), (t.match(/Zmenené:[^\n]*/) || [''])[0] + ' / ' + (t.match(/Formulár teraz[^\n]*/) || [''])[0]);
rec('Konflikt: rozpracovaná poznámka ostala, nič sa neprepísalo', (keptNote || '').includes('moja poznámka') && (await ev(() => window.__tasks().find(x => x.id === 1).note)) !== 'moja poznámka');
await clickText('.lgConflict button', 'Uložiť moje zmeny'); await wait(700);
const t1 = await ev(() => window.__tasks().find(x => x.id === 1));
rec('Vedomé uloženie: moja poznámka + stav od kolegu zostane', t1.note.includes('moja poznámka') && t1.status === 'Caka', `poznámka „${t1.note}“, stav ${t1.status}`);
await page.click('.lgBack').catch(() => {}); await wait(200);
await openEdit('súkromná');
await page.click('#lgTaskForm input', { clickCount: 3 }); await page.type('#lgTaskForm input', 'Môj nový názov');
await ev(() => window.__bump(1, { priority: 'Vysoka' }));
await page.click('.lgSheetFoot button[type=submit]'); await wait(800);
await clickText('.lgConflict button', 'Zahodiť moje a načítať aktuálnu'); await wait(300);
const vals = await page.$$eval('#lgTaskForm input, #lgTaskForm select', els => els.map(e => e.value));
rec('Načítať aktuálnu: formulár ukáže verziu kolegu, moje zahodené', vals[0] === 'SYN A · súkromná úloha' && vals.includes('Vysoka') && !(await text()).includes('medzičasom zmenil niekto'), vals.slice(0, 6).join(' | '));
// presun proti novšej verzii
await page.keyboard.press('Escape'); await wait(150); await page.keyboard.press('Escape'); await wait(200);
await ev(() => { window.__tasks(); }); 
// --- časové pásmo: zariadenie v UTC+14, dnešok má byť podľa Bratislavy
await login('a', 'Pacific/Kiritimati');
const bratislavaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava' }).format(new Date());
const todayCol = await ev(() => document.querySelector('.lgDayCol.isToday')?.dataset.day);
await page.click('.lgDesktopOnly'); await wait(250);
const pre = await page.$$eval('#lgTaskForm input, #lgTaskForm select', els => els.map(e => e.value));
rec('Zariadenie v inom pásme: dnešok a + podľa Europe/Bratislava', todayCol === bratislavaToday && pre[1] === bratislavaToday, `dnes ${todayCol}, formulár ${pre[1]} ${pre[2]}, Bratislava ${bratislavaToday}`);

} catch (e) { res.push('!! ' + e.message.split('\n')[0]); await page.screenshot({ path: '/home/claude/qa/robust-fail.png' }); }
console.log(res.join('\n')); console.log('chyby stránky:', JSON.stringify(errors));
await browser.close();
