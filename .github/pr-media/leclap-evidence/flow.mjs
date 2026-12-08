// The blog walkthrough of this pull request's evidence video: the journal index, an article, its contents rail.
// `leclap capture` runs it once per viewport of capture.config.json (desktop only: this content has no phone viewport,
// and the capture needs every configured viewport in the content file); it opens the
// page itself and moves or clicks only through `cursor`, so the pointer track matches the capture.
//
// It also writes the focus rects of each step to build/evidence/leclap-evidence/marks.json, to copy into content.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = join(root, 'build/evidence/leclap-evidence');

async function rectOf(locator, size) {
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

export default async function flow({ page, cursor, viewport }) {
  const started = performance.now();
  const marks = [];
  const seconds = () => Math.round((performance.now() - started) / 100) / 10;

  await page.goto('/blog', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await cursor.move(900, 250);
  await page.waitForTimeout(500);

  const title = page
    .locator('a[href="/blog/gutenku-technical-deep-dive"]')
    .first();
  marks.push({ at: seconds(), focus: await rectOf(title, viewport) });
  await cursor.click(title, { steps: 12 });
  await page.waitForURL('**/blog/gutenku-technical-deep-dive');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1600);

  const heading = page.locator('h1.blog-article__title');
  marks.push({ at: seconds(), focus: await rectOf(heading, viewport) });
  await cursor.move(640, 200, { steps: 10 });
  await page.waitForTimeout(1200);

  const entry = page.locator('.blog-article__toc-rail .article-toc__link', {
    hasText: 'The Genetic Algorithm',
  });
  marks.push({ at: seconds(), focus: await rectOf(entry, viewport) });
  await cursor.click(entry, { steps: 12 });
  await page.waitForTimeout(1200);
  marks.push({ at: seconds(), focus: await rectOf(entry, viewport) });
  await page.waitForTimeout(1600);

  await mkdir(out, { recursive: true });
  await writeFile(
    join(out, 'marks.json'),
    `${JSON.stringify(marks, null, 2)}\n`,
  );
}
