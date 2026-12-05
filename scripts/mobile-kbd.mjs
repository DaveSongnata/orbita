// iPhone: tela inicial em viewport baixo + modo digitação da gaveta (foco em campos)
import puppeteer from 'puppeteer-core';
const [, , url = 'http://localhost:4173/', dir = '.', w = '375', h = '553'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.emulate({
  viewport: { width: +w, height: +h, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tapField = async (sel) => {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const body = document.querySelector('.sheet-body');
    body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 60;
  }, sel);
  await sleep(300);
  const b = await (await page.$(sel)).boundingBox();
  await page.touchscreen.tap(b.x + 30, b.y + b.height / 2);
};
const shot = (n) => page.screenshot({ path: `${dir}/kbd-${w}x${h}-${n}.png` });
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.home', { visible: true, timeout: 40000 });
await sleep(2200);
await shot('01-home-top');
const homeInfo = await page.evaluate(() => {
  const home = document.querySelector('.home');
  const h1 = document.querySelector('.home-h').getBoundingClientRect();
  const eb = document.querySelector('.home .boot-eyebrow').getBoundingClientRect();
  return { scrollH: home.scrollHeight, clientH: home.clientHeight, h1Top: Math.round(h1.top), eyebrowTop: Math.round(eb.top), h1Right: Math.round(h1.right), vw: innerWidth };
});
console.log('home:', JSON.stringify(homeInfo));
await page.evaluate(() => (document.querySelector('.home').scrollTop = 99999));
await sleep(400);
await shot('02-home-bottom');
await page.evaluate(() => [...document.querySelectorAll('.home button')].find((b) => b.textContent.includes('Criar'))?.click());
await sleep(2500);
await page.evaluate(() => [...document.querySelectorAll('.quick-cities button')].find((b) => b.textContent.includes('Manaus'))?.click());
await sleep(3000);
// foca a busca do hub
await tapField('.planner .addr input');
await sleep(600);
const k1 = await page.evaluate(() => {
  const s = document.querySelector('.sheet');
  const r = s.getBoundingClientRect();
  const inp = document.querySelector('.planner .addr input').getBoundingClientRect();
  return { kbd: s.classList.contains('kbd'), top: Math.round(r.top), height: Math.round(r.height), inputTop: Math.round(inp.top), font: getComputedStyle(document.querySelector('.planner .addr input')).fontSize };
});
console.log('foco hub:', JSON.stringify(k1));
await page.keyboard.type('Avenida Djalma Batista 1661', { delay: 25 });
await sleep(3500);
await shot('03-kbd-hub-suggest');
{ const b = await (await page.$('.addr-list button')).boundingBox(); await page.touchscreen.tap(b.x + 40, b.y + b.height / 2); }
await sleep(2500);
const k2 = await page.evaluate(() => document.querySelector('.sheet').classList.contains('kbd'));
console.log('após escolher hub, modo digitação:', k2);
await shot('04-after-pick');
// pedido: foca e digita
await tapField('.order-add .addr input');
await sleep(600);
await page.keyboard.type('Teatro Amazonas', { delay: 25 });
await sleep(3500);
await shot('05-kbd-order-suggest');
const k3 = await page.evaluate(() => {
  const inp = document.querySelector('.order-add .addr input').getBoundingClientRect();
  const list = document.querySelector('.addr-list')?.getBoundingClientRect();
  return { inputTop: Math.round(inp.top), listBottom: list ? Math.round(list.bottom) : null, vh: innerHeight };
});
console.log('foco pedido:', JSON.stringify(k3));
{ const b = await (await page.$('.addr-list button')).boundingBox(); await page.touchscreen.tap(b.x + 40, b.y + b.height / 2); }
await sleep(1200);
const k4 = await page.evaluate(() => ({ kbd: document.querySelector('.sheet').classList.contains('kbd'), focused: document.activeElement?.closest('.order-add') != null, stops: document.querySelectorAll('.stops li').length }));
console.log('após escolher pedido:', JSON.stringify(k4));
await page.evaluate(() => [...document.querySelectorAll('.sheet-kbdbar button')][0]?.click());
await sleep(800);
const k5 = await page.evaluate(() => ({ kbd: document.querySelector('.sheet').classList.contains('kbd'), h: Math.round(document.querySelector('.sheet').getBoundingClientRect().height) }));
console.log('após Concluído:', JSON.stringify(k5));
await shot('06-done');
await browser.close();
