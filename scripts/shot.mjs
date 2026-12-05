import puppeteer from 'puppeteer-core';
const [, , url, out, mode = 'desktop', ...waits] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage();
if (mode === 'mobile') await page.emulate({ viewport: { width: +(process.env.VW ?? 390), height: +(process.env.VH ?? 844), deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
else await page.setViewport({ width: 1600, height: 900 });
page.on('console', (m) => { if (['error', 'warn'].includes(m.type())) console.log('[console.' + m.type() + ']', m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'domcontentloaded' });
if (process.env.DEMO) {
  await page.waitForSelector('.home', { visible: true, timeout: 40000 });
  await new Promise((r) => setTimeout(r, 1200));
  await page.evaluate(() => [...document.querySelectorAll('.home button')].find((b) => b.textContent.includes('demonstração'))?.click());
}
const ws = waits.length ? waits.map(Number) : [16000];
let i = 0;
for (const w of ws) {
  await new Promise((r) => setTimeout(r, w));
  await page.screenshot({ path: out.replace('.png', `-${i++}.png`) });
}
const info = await page.evaluate(() => ({ fps: document.querySelector('.tb-right .chip.mono')?.textContent, phase: document.querySelector('.app')?.className }));
console.log(JSON.stringify(info));
await browser.close();


