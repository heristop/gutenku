// The compare sample: the same blog flow (journal index, click an article, glide over it) by day and by night, each
// with a recorded pointer track. The theme follows the system colour scheme (the site's colour mode is "auto"), so the
// flow sets it with page.emulateMedia: SAMPLE_THEME=night for the night side, day otherwise.
//
// Run from the repository root, with the front on a free port (see .agents/skills/pr-evidence). The day side is the
// `before` side, the night side the `after` side of compare.content.json; the first run needs
// `npx -y playwright-core@^1.65 install chromium` if no browser is cached:
//
//   CAPTURE='npx -y -p @leclap/cli@^0.10.0 -p playwright-core@^1.65 leclap capture'
//   $CAPTURE before --flow .github/pr-media/leclap-evidence/samples/blog-theme.mjs \
//     --config .github/pr-media/leclap-evidence/capture.config.json --base-url http://localhost:<port> --cursor \
//     --content .github/pr-media/leclap-evidence/samples/compare.content.json --raw-dir build/evidence/leclap-evidence/samples
//   SAMPLE_THEME=night $CAPTURE after --flow .github/pr-media/leclap-evidence/samples/blog-theme.mjs \
//     --config .github/pr-media/leclap-evidence/capture.config.json --base-url http://localhost:<port> --cursor \
//     --content .github/pr-media/leclap-evidence/samples/compare.content.json --raw-dir build/evidence/leclap-evidence/samples
//
// It also writes <theme>.marks.json beside the raw captures: seconds since the flow started (the video starts a little
// earlier, so `trim` in compare.content.json is set by watching) and the article title rect, for `highlight`.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const out = join(root, 'build/evidence/leclap-evidence/samples');
const article = '/blog/gutenku-technical-deep-dive';
const night = process.env.SAMPLE_THEME === 'night';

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

export default async function flow({ page, cursor, viewport }) {
  const started = performance.now();
  const clock = () => Math.round((performance.now() - started) / 10) / 100;

  await page.emulateMedia({ colorScheme: night ? 'dark' : 'light' });
  await page.goto('/blog', { waitUntil: 'networkidle' });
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
    viewport,
    10,
  );
  const settled = clock();
  await cursor.move(700, 300, { steps: 10 });
  await page.waitForTimeout(2400);

  await mkdir(out, { recursive: true });
  await writeFile(
    join(out, `${night ? 'night' : 'day'}.marks.json`),
    `${JSON.stringify({ clicked, settled, title }, null, 2)}\n`,
  );
}
