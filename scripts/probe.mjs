import puppeteer from 'puppeteer-core';
const [, , url, wait = '15000', expr = '1'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warn' && !m.text().includes('performance warning'))) console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
await page.goto(url, { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, +wait));
console.log(JSON.stringify(await page.evaluate(expr), null, 1));
await browser.close();
