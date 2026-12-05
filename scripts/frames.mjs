// Captura N quadros seguidos e mede quanto cada um difere do anterior (detecta piscadas)
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';
const [, , url, outDir, n = '10', gap = '50'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 750 });
await page.goto(url, { waitUntil: 'domcontentloaded' });
if (process.env.DEMO) {
  // tela inicial → "Ver demonstração"
  await page.waitForSelector('.home', { visible: true, timeout: 40000 });
  await new Promise((r) => setTimeout(r, 1200));
  await page.evaluate(() => [...document.querySelectorAll('.home button')].find((b) => b.textContent.includes('demonstração'))?.click());
}
await new Promise((r) => setTimeout(r, +(process.env.WAIT ?? 20000)));
if (process.env.PAUSE) await page.evaluate(() => document.querySelector('.play')?.click());
await new Promise((r) => setTimeout(r, 500));
let prev = null;
for (let i = 0; i < +n; i++) {
  const buf = await page.screenshot({ clip: { x: 340, y: 80, width: 520, height: 560 } });
  writeFileSync(`${outDir}/fr-${i}.png`, buf);
  const img = PNG.sync.read(buf);
  if (prev) {
    let diff = 0;
    const heat = new PNG({ width: img.width, height: img.height });
    for (let p = 0; p < img.data.length; p += 4) {
      const d = Math.abs(img.data[p] - prev.data[p]) + Math.abs(img.data[p + 1] - prev.data[p + 1]) + Math.abs(img.data[p + 2] - prev.data[p + 2]);
      if (d > 60) diff++;
      heat.data[p] = Math.min(255, d * 2); heat.data[p + 1] = 0; heat.data[p + 2] = 0; heat.data[p + 3] = 255;
    }
    writeFileSync(`${outDir}/diff-${i}.png`, PNG.sync.write(heat));
    console.log(`frame ${i}: ${((diff / (img.width * img.height)) * 100).toFixed(2)}% pixels mudaram`);
  }
  prev = img;
  await new Promise((r) => setTimeout(r, +gap));
}
await browser.close();
