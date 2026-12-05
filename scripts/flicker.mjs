// Mede estabilidade do canvas (tamanho) por vários quadros — detecta "briga" de DPR entre deck e maplibre
import puppeteer from 'puppeteer-core';
const [, , url, dpr = '2.5', mobile = '0'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.emulate({
  viewport: mobile === '1' ? { width: 390, height: 844, deviceScaleFactor: +dpr, isMobile: true, hasTouch: true } : { width: 1400, height: 850, deviceScaleFactor: +dpr },
  userAgent: mobile === '1' ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140',
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, +(process.env.WAIT ?? 20000)));
const res = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const c = document.querySelector('.maplibregl-canvas');
      const sizes = new Set();
      let n = 0;
      const tick = () => {
        sizes.add(`${c.width}x${c.height}`);
        if (++n < 120) requestAnimationFrame(tick);
        else resolve({ distinctSizes: [...sizes], css: `${c.clientWidth}x${c.clientHeight}`, dpr: devicePixelRatio });
      };
      requestAnimationFrame(tick);
    }),
);
console.log(JSON.stringify(res));
await browser.close();
