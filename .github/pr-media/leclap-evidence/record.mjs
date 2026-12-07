// Records the blog walkthrough of this pull request's evidence video: the journal index, an article, its contents rail.
//
//   BASE_URL=http://localhost:5461 node .github/pr-media/leclap-evidence/record.mjs
//
// Writes build/evidence/leclap-evidence/{desktop.webm, desktop.cursor.json, marks.json}. Playwright is not a
// dependency of the repository: install it once in the git-ignored build folder (see .agents/skills/pr-evidence).
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordCursor } from '../../../scripts/evidence/capture-cursor.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = join(root, 'build/evidence/leclap-evidence');
const { chromium } = createRequire(join(root, 'build/evidence-tools/'))(
  'playwright',
);
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const size = { width: 1280, height: 720 };

async function rectOf(locator) {
  const box = await locator.boundingBox();

  if (!box) {
    throw new Error('the element to mark is not on screen');
  }

  const x = Math.max(0, Math.floor(box.x) - 12);
  const y = Math.max(0, Math.floor(box.y) - 10);

  return {
    x,
    y,
    w: Math.min(size.width - x, Math.ceil(box.width) + 24),
    h: Math.min(size.height - y, Math.ceil(box.height) + 20),
  };
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: size,
  recordVideo: { dir: out, size },
  colorScheme: 'light',
});
const page = await context.newPage();
const started = performance.now();
const cursor = recordCursor(page, { size });
const marks = [];
const seconds = () => Math.round((performance.now() - started) / 100) / 10;

await page.goto(`${base}/blog`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await cursor.move(900, 250);
await page.waitForTimeout(500);

const title = page
  .locator('a[href="/blog/gutenku-technical-deep-dive"]')
  .first();
marks.push({ at: seconds(), focus: await rectOf(title) });
await cursor.click(title, { steps: 12 });
await page.waitForURL('**/blog/gutenku-technical-deep-dive');
await page.waitForLoadState('networkidle');
await page.waitForTimeout(1600);

const heading = page.locator('h1.blog-article__title');
marks.push({ at: seconds(), focus: await rectOf(heading) });
await cursor.move(640, 200, { steps: 10 });
await page.waitForTimeout(1200);

const entry = page.locator('.blog-article__toc-rail .article-toc__link', {
  hasText: 'The Genetic Algorithm',
});
marks.push({ at: seconds(), focus: await rectOf(entry) });
await cursor.click(entry, { steps: 12 });
await page.waitForTimeout(1200);
marks.push({ at: seconds(), focus: await rectOf(entry) });
await page.waitForTimeout(1600);

await writeFile(
  join(out, 'desktop.cursor.json'),
  `${JSON.stringify(cursor.track())}\n`,
);
await writeFile(join(out, 'marks.json'), `${JSON.stringify(marks, null, 2)}\n`);
await context.close();
await browser.close();

const video = (await readdir(out)).find(
  (name) => name.endsWith('.webm') && name !== 'desktop.webm',
);
await rename(join(out, video), join(out, 'desktop.webm'));
console.log(`wrote ${out}`);
