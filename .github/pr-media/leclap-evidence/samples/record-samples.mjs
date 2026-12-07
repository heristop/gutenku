// Records the captures of the sample videos: the same blog flow by day and by night (a compare with a pointer track on
// each pane), and an article on a phone with a synthetic byline to redact (a walkthrough with a synthesized cursor).
//
//   BASE_URL=http://localhost:5461 node .github/pr-media/leclap-evidence/samples/record-samples.mjs
//
// Writes build/evidence/leclap-evidence/samples/ and prints the times and rects the content files use.
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordCursor } from '../../../../scripts/evidence/capture-cursor.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const out = join(root, 'build/evidence/leclap-evidence/samples');
const { chromium } = createRequire(join(root, 'build/evidence-tools/'))(
  'playwright',
);
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const article = '/blog/gutenku-technical-deep-dive';

function rectOf(box, size, pad) {
  const x = Math.max(0, Math.floor(box.x) - pad);
  const y = Math.max(0, Math.floor(box.y) - pad);

  return {
    x,
    y,
    w: Math.min(size.width - x, Math.ceil(box.width) + pad * 2),
    h: Math.min(size.height - y, Math.ceil(box.height) + pad * 2),
  };
}

async function record(browser, name, size, options, flow) {
  const dir = join(out, `${name}-video`);
  const context = await browser.newContext({
    viewport: size,
    recordVideo: { dir, size },
    ...options,
  });
  const page = await context.newPage();
  const started = performance.now();
  const clock = () => Math.round((performance.now() - started) / 10) / 100;
  const result = await flow(page, clock);

  await context.close();
  const video = (await readdir(dir)).find((file) => file.endsWith('.webm'));
  await rename(join(dir, video), join(out, `${name}.webm`));
  await rm(dir, { recursive: true, force: true });

  return result;
}

async function compareFlow(page, clock, size, name) {
  const cursor = recordCursor(page, { size });

  await page.goto(`${base}/blog`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await cursor.move(900, 250);
  await page.waitForTimeout(400);
  await cursor.click(page.locator(`a[href="${article}"]`).first(), {
    steps: 12,
  });
  const clicked = clock();
  await page.waitForURL(`**${article}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1200);
  const title = rectOf(
    await page.locator('h1.blog-article__title').boundingBox(),
    size,
    10,
  );
  const settled = clock();
  await cursor.move(700, 300, { steps: 10 });
  await page.waitForTimeout(2400);
  await writeFile(
    join(out, `${name}.cursor.json`),
    `${JSON.stringify(cursor.track())}\n`,
  );

  return { clicked, settled, title };
}

async function phoneFlow(page, clock, size) {
  await page.goto(`${base}${article}`, { waitUntil: 'networkidle' });
  const byline = page
    .locator('.blog-article__title ~ * :text("Alexandre")')
    .first();
  await byline.evaluate((node) => {
    node.closest('p, div, span').textContent =
      'Jane Doe · jane.doe@example.com';
  });
  const redact = rectOf(
    await page.getByText('jane.doe@example.com').boundingBox(),
    size,
    6,
  );
  const toggle = page
    .locator(
      '.blog-article__toc-disclosure summary, .blog-article__toc-disclosure button',
    )
    .first();
  await toggle.scrollIntoViewIfNeeded();
  const disclosure = rectOf(await toggle.boundingBox(), size, 6);
  await page.waitForTimeout(2600);
  const tapped = clock();
  await toggle.click();
  await page.waitForTimeout(800);
  const list = rectOf(
    await page.locator('.blog-article__toc-disclosure').boundingBox(),
    size,
    4,
  );
  await page.waitForTimeout(3600);

  return { redact, disclosure, tapped, list };
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const desktop = { width: 1280, height: 720 };
const phone = { width: 390, height: 844 };
const day = await record(
  browser,
  'desktop-day',
  desktop,
  { colorScheme: 'light' },
  (page, clock) => compareFlow(page, clock, desktop, 'desktop-day'),
);
const night = await record(
  browser,
  'desktop-night',
  desktop,
  { colorScheme: 'dark' },
  (page, clock) => compareFlow(page, clock, desktop, 'desktop-night'),
);
const mobile = await record(
  browser,
  'phone',
  phone,
  { colorScheme: 'light', isMobile: true, hasTouch: true },
  (page, clock) => phoneFlow(page, clock, phone),
);
await browser.close();

console.log(JSON.stringify({ day, night, mobile }, null, 2));
