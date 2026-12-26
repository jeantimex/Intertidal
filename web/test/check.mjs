// Regression check: builds the app, runs it in headless Chrome and measures the things that have broken before.
//   npm run check              compare with the stored rock picture
//   npm run check -- --update  store the current rock picture after an intended change
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';

const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME to its path.');
const root = new URL('..', import.meta.url), stored = new URL('rock.json', import.meta.url);
const outDir = mkdtempSync(join(tmpdir(), 'intertidal-check-'));
let server, browser, failed = 0;
const report = (ok, name, detail) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`); };

try {
  const base = { root: decodeURIComponent(root.pathname).replace(/^\/(\w:)/, '$1'), mode: 'check', logLevel: 'error' };
  await build({ ...base, build: { outDir, emptyOutDir: true } });
  server = await preview({ ...base, build: { outDir }, preview: { port: 0, host: '127.0.0.1' } });
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage(); await page.setViewport({ width: 960, height: 540 }); const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); }); page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?quality=low`);
  await page.waitForFunction(() => window.app?.ready, { timeout: 60000 }).catch(() => { throw new Error(`The app did not start. ${errors.join('\n')}`); });
  await page.evaluate(() => {
    app.setPaused(true);
    const half = (h) => { const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1; return s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -24 * m); };
    window.lut = Float32Array.from({ length: 65536 }, (_, i) => half(i));
    window.readTex = async (tex, bytes) => {
      const { device } = app.gpu, row = Math.ceil(tex.width * bytes / 256) * 256; const buf = device.createBuffer({ size: row * tex.height * tex.depthOrArrayLayers, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const e = device.createCommandEncoder(); e.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: row, rowsPerImage: tex.height }, [tex.width, tex.height, tex.depthOrArrayLayers]); device.queue.submit([e.finish()]);
      await buf.mapAsync(GPUMapMode.READ); return { data: new Uint16Array(buf.getMappedRange()), row: row / 2 };
    };
  });

  const rock = await page.evaluate(async () => {
    const { tex } = app.renderer.rock, vox = app.renderer.rock.vox; const { data, row } = await readTex(tex, 2); const W = tex.width, H = tex.height, D = tex.depthOrArrayLayers, area = row * H, d = (i) => lut[data[i]];
    // Rock reached from the sea bed; anything else floats.
    const seen = new Uint8Array(area * D), stack = new Int32Array(area * D); let top = 0, solid = 0;
    const visit = (i) => { if (!seen[i] && d(i) < 0) { seen[i] = 1; stack[top++] = i; } };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) visit(y * row + x);
    while (top) { const i = stack[--top], x = i % row, y = Math.floor(i / row) % H, z = Math.floor(i / area); if (x) visit(i - 1); if (x < W - 1) visit(i + 1); if (y) visit(i - row); if (y < H - 1) visit(i + row); if (z) visit(i - area); if (z < D - 1) visit(i + area); }
    let loose = 0; for (let z = 0; z < D; z++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = z * area + y * row + x; if (d(i) < 0) { solid++; if (!seen[i]) loose++; } }
    // A distance larger than the gap to rock lets rays step through walls.
    let over = 0, worst = 0; const steps = [[4, 0, 0], [0, 4, 0], [0, 0, 4], [12, 0, 0], [0, 12, 0], [0, 0, 12]];
    for (let z = 12; z < D - 12; z += 2) for (let y = 12; y < H - 12; y += 2) for (let x = 12; x < W - 12; x += 2) {
      const i = z * area + y * row + x, v = d(i); if (v <= 0) continue;
      for (const [a, b, c] of steps) for (const s of [1, -1]) if (d(i + s * (a + b * row + c * area)) < 0) { const e = v / vox - (a + b + c); worst = Math.max(worst, e); if (e > 4) over++; }
    }
    return { solid, loose, over, worst };
  });
  report(rock.solid > 1e6 && rock.loose === 0, 'Floating rock', `${rock.loose} loose of ${rock.solid} solid voxels`);
  report(rock.over === 0, 'Rock distances', `${rock.over} too large, worst ${rock.worst.toFixed(1)} voxels over (4 allowed)`);

  // Clay shading of the bare rock does not depend on the water, so it can be compared with a stored picture.
  const picture = await page.evaluate(async () => {
    Object.assign(app.cam.goal, { target: [0.8, 0.86, 0.5], yaw: 0, pitch: 0.9, dist: 1.4 }); app.cam.cur.target = [0.8, 0.86, 0.5]; await new Promise((r) => setTimeout(r, 2500));
    const t = app.renderer.t[`misc${app.renderer.flip}`].tex, { data, row } = await readTex(t, 8), out = [], nx = 32, ny = 18;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let s = 0, n = 0; for (let y = Math.floor(j * t.height / ny); y < Math.floor((j + 1) * t.height / ny); y++) for (let x = Math.floor(i * t.width / nx); x < Math.floor((i + 1) * t.width / nx); x++) { s += lut[data[y * row + x * 4]]; n++; } out.push(+(s / n).toFixed(4)); }
    return out;
  });
  if (process.argv.includes('--update') || !existsSync(stored)) { writeFileSync(stored, `${JSON.stringify(picture)}\n`); console.log('     Rock picture stored'); } else {
    const was = JSON.parse(readFileSync(stored, 'utf8')); const mean = was.reduce((a, v) => a + v, 0) / was.length; const diff = Math.max(...was.map((v, i) => Math.abs(v - picture[i]))) / mean;
    report(diff < 0.12, 'Rock picture', `largest change ${(diff * 100).toFixed(1)}% of mean brightness (12% allowed)`);
  }

  // Rock depth is carried from frame to frame while the view turns. It must end up the same as depth traced from nothing, or water shows through.
  const stale = await page.evaluate(async () => {
    const r = app.renderer, { device } = app.gpu, frames = async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
    const depth = async () => {
      const { tex } = r.t[`rock${r.flip}`], row = Math.ceil(tex.width * 4 / 256) * 256, buf = device.createBuffer({ size: row * tex.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); const e = device.createCommandEncoder();
      e.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: row }, [tex.width, tex.height]); device.queue.submit([e.finish()]); await buf.mapAsync(GPUMapMode.READ); return { data: new Float32Array(buf.getMappedRange()), row: row / 4, w: tex.width, h: tex.height };
    };
    app.setPaused(true); app.cam.home(); app.cam.cur.target = [...app.cam.goal.target]; await frames(60); const from = { ...app.cam.goal }, to = { yaw: -0.7, pitch: 0.7, dist: 0.8 };
    for (let i = 1; i <= 90; i++) { for (const k in to) app.cam.goal[k] = from[k] + (to[k] - from[k]) * i / 90; await frames(1); }
    await frames(120); const used = await depth(); r.prev = null; r.samples = 0; await frames(40); const fresh = await depth(); let bad = 0;
    for (let y = 0; y < used.h; y++) for (let x = 0; x < used.w; x++) { const a = used.data[y * used.row + x], b = fresh.data[y * fresh.row + x]; if (Math.abs(a - b) > 0.02 * Math.min(a, b)) bad++; }
    return 100 * bad / (used.w * used.h);
  });
  report(stale < 0.2, 'Rock after a turn', `${stale.toFixed(3)}% of pixels at the wrong depth (0.2% allowed)`);

  const level = await page.evaluate(async () => {
    const { gpu, sim } = app, all = [];
    for (let i = 0; i < 32; i++) {
      app.advance(0.25); const e = gpu.device.createCommandEncoder(), q = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      e.copyBufferToBuffer(sim.res.S, 0, q, 0, 16); gpu.device.queue.submit([e.finish()]); await q.mapAsync(GPUMapMode.READ); all.push(new Float32Array(q.getMappedRange())[1]);
    }
    return { mean: all.reduce((a, v) => a + v, 0) / all.length, low: Math.min(...all), high: Math.max(...all) };
  });
  report(level.mean > 0.305 && level.mean < 0.340 && level.low > 0.25 && level.high < 0.42, 'Water level', `mean ${level.mean.toFixed(3)} m, range ${level.low.toFixed(3)} to ${level.high.toFixed(3)}`);

  // Every view must draw, and none may be a copy of another.
  await page.evaluate(() => { app.cam.home(); app.renderer.split = 0; }); const looks = [];
  for (const mode of [0, 1, 2, 3, 4]) looks.push(await page.evaluate(async (m) => {
    app.setMode(m); await new Promise((r) => setTimeout(r, m ? 250 : 1500)); const t = app.renderer.t.hdr.tex, { data, row } = await readTex(t, 8); const s = [0, 0, 0]; let bad = 0;
    for (let y = 0; y < t.height; y += 2) for (let x = 0; x < t.width; x += 2) for (let c = 0; c < 3; c++) { const v = lut[data[y * row + x * 4 + c]]; if (!(v >= 0 && v < 1e3)) bad++; else s[c] += v; }
    return { bad, mean: s.map((v) => v / (t.width * t.height / 4)) };
  }, mode));
  const same = looks.some((a, i) => looks.some((b, j) => j > i && a.mean.every((v, c) => Math.abs(v - b.mean[c]) < 1e-3)));
  report(!same && looks.every((l) => l.bad === 0 && Math.max(...l.mean) > 0.005), 'Views', looks.map((l) => l.mean.map((v) => v.toFixed(3)).join('/')).join('  '));
  report(errors.length === 0, 'Errors', errors[0] ?? 'none');
} finally {
  await browser?.close(); await server?.close(); rmSync(outDir, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : 'All good'); process.exit(failed ? 1 : 0);
