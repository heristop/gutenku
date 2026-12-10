// The walkthrough sample: an article on a phone, with a synthetic byline to redact, then the contents list opened.
// There is no pointer track (the content file's house `cursor.synthesize` draws one that glides to each step's focus).
// The byline is rewritten to a made-up name and email and tagged data-evidence="byline", so `--redact` finds it.
//
// Run from the repository root, with the front on a free port (see .agents/skills/pr-evidence). phone.config.json holds
// the phone viewport alone, which is all phone.content.json lists:
//
//   npx -y -p @leclap/cli@^0.10.0 -p playwright-core@^1.65 leclap capture before \
//     --flow .github/pr-media/leclap-evidence/samples/article-phone.mjs \
//     --config .github/pr-media/leclap-evidence/samples/phone.config.json --base-url http://localhost:<port> \
//     --redact '[data-evidence="byline"]' \
//     --content .github/pr-media/leclap-evidence/samples/phone.content.json --raw-dir build/evidence/leclap-evidence/samples
//
// It also writes phone.marks.json beside the raw captures: the byline and contents rects, for the content file's
// `redact` and the step `focus` if `--redact` is not used, and the seconds since the flow started of the tap.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const out = join(root, 'build/evidence/leclap-evidence/samples');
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

export default async function flow({ page, viewport }) {
  const started = performance.now();
  const clock = () => Math.round((performance.now() - started) / 10) / 100;

  await page.goto(article, { waitUntil: 'networkidle' });
  const byline = page
    .locator('.blog-article__title ~ * :text("Alexandre")')
    .first();
  await byline.evaluate((node) => {
    const holder = node.closest('p, div, span');

    holder.textContent = 'Jane Doe · jane.doe@example.com';
    holder.dataset.evidence = 'byline';
  });
  const redact = rectOf(
    await page.locator('[data-evidence="byline"]').boundingBox(),
    viewport,
    6,
  );
  const toggle = page
    .locator(
      '.blog-article__toc-disclosure summary, .blog-article__toc-disclosure button',
    )
    .first();
  await toggle.scrollIntoViewIfNeeded();
  const disclosure = rectOf(await toggle.boundingBox(), viewport, 6);
  await page.waitForTimeout(2600);
  const tapped = clock();
  await toggle.click();
  await page.waitForTimeout(800);
  const list = rectOf(
    await page.locator('.blog-article__toc-disclosure').boundingBox(),
    viewport,
    4,
  );
  await page.waitForTimeout(3600);

  await mkdir(out, { recursive: true });
  await writeFile(
    join(out, 'phone.marks.json'),
    `${JSON.stringify({ redact, disclosure, tapped, list }, null, 2)}\n`,
  );
}
