// Verifica se o canvas do mapa fica vazio/preto em algum momento (piscada) — amostra o centro do canvas WebGL
import puppeteer from 'puppeteer-core';
const [, , url = 'http://localhost:4173/', w = '1200', h = '750', secs = '30'] = process.argv;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h });
page.on('console', (m) => /context|lost|error/i.test(m.text()) && !/READ-usage/.test(m.text()) && console.log('[console]', m.text().slice(0, 200)));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.home', { visible: true, timeout: 40000 });
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => {
  [...document.querySelectorAll('.home button')].find((b) => b.textContent.includes('demonstração'))?.click();
  const c = document.querySelector('.maplibregl-canvas');
  c.addEventListener('webglcontextlost', () => console.log('CONTEXT LOST'));
  window.__samples = [];
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  const px = new Uint8Array(4 * 25);
  // amostra no fim de cada quadro do MapLibre (após render, antes do swap)
  const map = window.__map;
  const sample = () => {
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    let lum = 0;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      gl.readPixels(Math.floor((W * (i + 1)) / 6), Math.floor((H * (j + 1)) / 6), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      lum += px[0] + px[1] + px[2];
    }
    window.__samples.push(Math.round(lum / 25));
  };
  if (map) map.on('render', sample);
  else window.__noMap = true;
});
await new Promise((r) => setTimeout(r, +secs * 1000));
const r = await page.evaluate(() => ({ noMap: !!window.__noMap, s: window.__samples }));
if (r.noMap) console.log('sem window.__map — exponha o mapa para medir');
else {
  const s = r.s;
  const tail = s.slice(Math.floor(s.length * 0.5));
  const med = [...tail].sort((a, b) => a - b)[Math.floor(tail.length / 2)];
  const dips = tail.filter((v) => v < med * 0.5).length;
  console.log(`quadros: ${s.length} · mediana lum ${med} · quadros escuros (<50% mediana) na 2ª metade: ${dips}`);
  console.log('amostra:', s.filter((_, i) => i % Math.max(1, Math.floor(s.length / 40)) === 0).join(' '));
}
await page.screenshot({ path: `${process.env.TEMP}/blank-end.png` });
await browser.close();
