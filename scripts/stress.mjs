// Carga: 2 hubs, 11 veículos, N pedidos (coordenadas aleatórias na zona urbana de Manaus)
import puppeteer from 'puppeteer-core';
const [, , url = 'http://localhost:4173/', out = '.', N = '150'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('[console.error]', m.text().slice(0, 200)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (sel, text) =>
  page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text) && e.offsetParent !== null);
    el?.click();
    return !!el;
  }, sel, text);
const pick = async (sel, text) => {
  const inp = await page.$(sel);
  await inp.focus();
  await inp.type(text, { delay: 20 });
  await sleep(3500);
  const b = await page.$('.addr-list button');
  if (b) await b.click();
  else console.log('sem sugestão', text);
  await sleep(800);
};
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.home', { visible: true, timeout: 40000 });
await sleep(1200);
await click('.home button', 'Criar minha rota');
await sleep(2500);
await click('.quick-cities button', 'Manaus');
await sleep(3500);
await pick('.planner .addr input', 'Avenida Djalma Batista 1661');
await sleep(3000);
await click('.planner .link-btn', 'Adicionar outro hub');
await sleep(300);
await pick('.planner .addr input', 'Avenida Torquato Tapajós 7500');
await click('.planner .link-btn', '+5');
await click('.planner .link-btn', '+5');
await sleep(300);
// metade dos veículos sai do 2º hub
await page.evaluate(() => {
  const sels = [...document.querySelectorAll('.fi-hub')];
  sels.forEach((s, i) => {
    if (i % 2) {
      s.value = s.options[1].value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
});
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const lines = Array.from({ length: +N }, () => `${(-3.13 + rnd() * 0.1).toFixed(5)}, ${(-60.07 + rnd() * 0.12).toFixed(5)}; ${1 + Math.floor(rnd() * 6)}`);
await click('.planner .link-btn', 'Colar lista');
await sleep(300);
await page.evaluate((t) => {
  const ta = document.querySelector('.paste textarea');
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  set.call(ta, t);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}, lines.join('\n'));
await sleep(300);
await click('.paste button', 'Importar');
await page.waitForFunction((n) => document.querySelectorAll('.stops li').length >= n, { timeout: 60000 }, +N);
await sleep(1500);
const before = await page.evaluate(() => document.querySelector('.cap-sum')?.textContent);
console.log('cadastro:', before, '| hubs:', await page.$$eval('.planner .dep-card', (e) => e.length), '| veículos:', await page.$$eval('.fi-name', (e) => e.length));
const t0 = Date.now();
await click('.opt-wrap button', 'Otimizar');
let lastChip = '';
const iv = setInterval(async () => {
  const c = await page.evaluate(() => document.querySelector('.computing.on .mono')?.textContent).catch(() => '');
  if (c && c !== lastChip) console.log(`  [${((Date.now() - t0) / 1000).toFixed(1)}s] ${c}`), (lastChip = c);
}, 250);
await page.waitForFunction(() => document.querySelector('.itin') && !document.querySelector('.computing.on'), { timeout: 180000 });
clearInterval(iv);
console.log(`otimizado em ${((Date.now() - t0) / 1000).toFixed(1)}s`);
await sleep(2500);
const r = await page.evaluate(() => ({
  src: [...document.querySelectorAll('.tb-right .chip')].map((c) => c.textContent).join(' | '),
  kpis: [...document.querySelectorAll('.kpi')].map((k) => k.textContent.replace(/\s+/g, ' ')).join(' || '),
  veh: [...document.querySelectorAll('.veh-wrap')].map((v) => `${v.querySelector('.veh-id span')?.textContent} ${v.querySelector('.veh-load')?.textContent}`),
  warn: document.querySelector('.warn-line')?.textContent ?? '',
  gm: document.querySelectorAll('.itin a.ia-btn.primary').length,
}));
console.log(JSON.stringify(r, null, 1));
await page.screenshot({ path: `${out}/stress-${N}.png` });
// incremental: adiciona 1 pedido e mede o replanejamento
const t1 = Date.now();
await click('.planner .link-btn', 'Colar lista');
await sleep(200);
await page.evaluate(() => {
  const ta = document.querySelector('.paste textarea');
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  set.call(ta, '-3.0700, -60.0100; 2');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(200);
await click('.paste button', 'Importar');
await sleep(800);
await page.waitForFunction(() => !document.querySelector('.computing.on'), { timeout: 120000 });
console.log(`+1 pedido replanejado em ${((Date.now() - t1) / 1000).toFixed(1)}s`);
await browser.close();
