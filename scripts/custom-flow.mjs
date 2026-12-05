// Teste ponta a ponta do modo "Criar minha rota": cidade → hub → veículos → pedidos → otimizar → roteiro
import puppeteer from 'puppeteer-core';
const [, , url = 'http://localhost:4173/', dir = '.', mode = 'desktop'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage();
const mobile = mode === 'mobile';
if (mobile) await page.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
else await page.setViewport({ width: 1600, height: 900 });
page.on('console', (m) => ['error', 'warn'].includes(m.type()) && !/READ-usage|Max vertices/.test(m.text()) && console.log('[console.' + m.type() + ']', m.text().slice(0, 240)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `${dir}/${mode}-${n}.png` });
const clickText = async (sel, text) => {
  const ok = await page.evaluate(
    (sel, text) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text) && e.offsetParent !== null);
      if (el) el.click();
      return !!el;
    },
    sel,
    text,
  );
  if (!ok) console.log('NÃO ACHEI', sel, text);
  return ok;
};
const fill = async (el, text) => {
  await el.focus();
  await el.evaluate((e) => e.select());
  await page.keyboard.press('Backspace');
  await el.type(text, { delay: 25 });
};
const typeAndPick = async (inputSel, text, wait = 3500) => {
  const inp = await page.$(inputSel);
  await inp.focus();
  await inp.type(text, { delay: 25 });
  await sleep(wait);
  const first = await page.$('.addr-list button');
  if (first) {
    const label = await first.evaluate((b) => b.textContent);
    console.log('  sugestão:', label.slice(0, 90));
    await first.click();
  } else console.log('  sem sugestão para', text);
  await sleep(700);
};

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.home', { visible: true, timeout: 40000 });
await sleep(1500);
await shot('01-home');
await clickText('.home button', 'Criar minha rota');
await sleep(2500);
if (mobile) await sleep(500);
await shot('02-custom');
console.log('cidade');
await clickText('.quick-cities button', 'Manaus');
await sleep(4500);
console.log('hub');
await typeAndPick('.planner .addr input', 'Avenida Djalma Batista 1661');
await sleep(4000);
console.log('veículos');
await clickText('.planner .link-btn', 'Adicionar veículo');
await sleep(300);
const caps = await page.$$('.fi-cap input');
await fill(caps[1], '20');
const names = await page.$$('.fi-name');
await fill(names[0], 'Fiorino ABC-1234');
console.log('pedidos');
await page.evaluate(() => {
  const q = document.querySelector('.qty input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(q, '4');
  q.dispatchEvent(new Event('input', { bubbles: true }));
});
await typeAndPick('.order-add .addr input', 'Teatro Amazonas');
await clickText('.planner .link-btn', 'Colar lista');
await sleep(300);
await page.type(
  '.paste textarea',
  ['Avenida Eduardo Ribeiro 520; 3', 'Rua 10 de Julho 495; 2', 'Avenida Constantino Nery 3000 | 5', 'Avenida Mário Ypiranga 1300; 6', 'Estrada da Ponta Negra; 2', '-3.0931, -60.0187; 4'].join('\n'),
);
await shot('03-paste');
await clickText('.paste button', 'Importar');
await page.waitForFunction(() => !document.querySelector('.import-prog') || /6\/6/.test(document.querySelector('.import-prog')?.textContent ?? ''), { timeout: 60000 });
await sleep(2500);
await shot('04-orders');
const st = await page.evaluate(() => ({
  stops: document.querySelectorAll('.stops li').length,
  qtys: [...document.querySelectorAll('.st-q b')].map((b) => b.textContent).join(','),
  fleet: [...document.querySelectorAll('.fi-name')].map((i) => i.value).join(' | '),
  sum: document.querySelector('.cap-sum')?.textContent,
}));
console.log(JSON.stringify(st));
console.log('otimizar');
await clickText('.opt-wrap button', 'Otimizar');
await page.waitForFunction(() => document.querySelector('.itin'), { timeout: 60000 }).catch(() => console.log('sem itinerário'));
await sleep(3500);
await shot('05-result');
const res = await page.evaluate(() => ({
  vehicles: [...document.querySelectorAll('.veh-wrap')].map((v) => v.querySelector('.veh-name')?.textContent + ' · ' + v.querySelector('.veh-load')?.textContent),
  itin: [...document.querySelectorAll('.itin li')].map((l) => l.textContent.replace(/\s+/g, ' ').slice(0, 80)),
  gmaps: [...document.querySelectorAll('.itin a.ia-btn.primary')].map((a) => a.href.slice(0, 160)),
  waze: document.querySelector('.it-waze')?.href,
}));
console.log(JSON.stringify(res, null, 1));
if (mobile) {
  await sleep(1500);
  await shot('06-mobile-sheet');
}
await browser.close();
