import puppeteer from 'puppeteer-core';
const [, , url, outDir] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => {
  const t = m.text();
  if ((m.type() === 'error' || m.type() === 'warn') && !t.includes('performance warning') && !t.includes('Max vertices')) console.log('[' + m.type() + ']', t.slice(0, 300));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `${outDir}/${n}.png` });
await page.goto(url, { waitUntil: 'domcontentloaded' });
await sleep(18000);

// seguir V1
await page.click('.veh-follow');
await sleep(3500);
await shot('i1-follow');
const kpi = await page.$$eval('.kpi b', (els) => els.map((e) => e.textContent));
console.log('kpis', kpi);

// trânsito pico
await page.click('.veh-follow'); // desliga
const segs = await page.$$('.seg button');
await segs[2].click();
await sleep(2500);
console.log('kpis pico', await page.$$eval('.kpi b', (els) => els.map((e) => e.textContent)));

// adicionar cliente via clique direito
await page.mouse.click(800, 480, { button: 'right' });
await sleep(3000);
console.log('clientes', await page.$eval('.ops .hint', (e) => e.textContent));
await shot('i2-added');

// trocar para New York
const cities = await page.$$('.city');
await cities[2].click();
await sleep(8000);
await shot('i3-ny');
console.log('net', await page.$eval('.tb-right .chip', (e) => e.textContent), await page.$eval('.tb-city', (e) => e.textContent));
console.log('kpis ny', await page.$$eval('.kpi b', (els) => els.map((e) => e.textContent)));

// novo cenário aleatório (consulta OSRM ao vivo)
const acts = await page.$$('.act');
await acts[2].click();
await sleep(7000);
await shot('i4-random');
console.log('src', await page.$$eval('.tb-right .chip', (els) => els.map((e) => e.textContent)));
console.log('kpis rnd', await page.$$eval('.kpi b', (els) => els.map((e) => e.textContent)));
await browser.close();
