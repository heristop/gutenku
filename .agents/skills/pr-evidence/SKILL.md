---
name: pr-evidence
description: Use when opening or updating a pull request whose diff changes what a GutenKu visitor sees (packages/front). Its description carries a short evidence video rendered with LeClap from the root leclap.config.json. Covers when to film, how to capture before/after with Playwright against the Vite dev server, the pointer track, compare vs walkthrough, redaction, validation, the render and how to attach it.
---

# PR evidence videos with LeClap

A pull request that changes the front end is easier to review when it shows the change. GutenKu renders that proof with [LeClap](https://github.com/heristop/leclap): two runs of the same flow (the merge base and the branch), side by side in a short video, or a captioned walkthrough when there is nothing to compare. The house style is the root [`leclap.config.json`](../../../leclap.config.json); each pull request writes one content file.

CLI: **`@leclap/cli` 0.10.0**, run zero-install with `npx -y @leclap/cli@^0.10.0 <command> …`, so LeClap stays out of the app's dependencies. `leclap capture` drives Playwright and the repository has none, so capture adds it to the same install: `npx -y -p @leclap/cli@^0.10.0 -p playwright-core@^1.65 leclap capture …`. Install Chromium once with `npx -y playwright-core@^1.65 install chromium` if no browser is cached. The full reference of every key is LeClap's [`docs/evidence-video.md`](https://github.com/heristop/leclap/blob/main/docs/evidence-video.md).

## When to film

```bash
git diff --name-only origin/main...HEAD | grep -E '^packages/front/(src|public|content)/' && echo "evidence required"
```

- A change to what a visitor sees or does (a view, a component, copy, motion, a new page or article) gets a video.
- A change with no visible effect (tests, types, lint, server-only, build config) gets one line in the description instead: `No visible change: <why>`.

## 1. Decide what to prove

- **Before** is the merge base (`git merge-base origin/main HEAD`), **after** is the branch. Same route, same data, same viewport, same theme on both sides.
- Pick the moment that shows the change, not the navigation to it. Use real content (a real haiku, a real article), not lorem ipsum.
- **Compare** (the default, two `sides`) when the screen existed before. **Walkthrough** (`"mode": "walkthrough"`, one side, up to four timed `steps`) when the before is empty or meaningless: a new page, a new article, motion a side-by-side cannot show.
- Add a `synthesis` (one to three points) when the change is not obvious from the frames.

## 2. Capture

Work from two worktrees, one on the merge base and one on the branch, so both sides run the real code.

- **Dev server**: start your own Vite on a free port in each worktree (`pnpm --filter @gutenku/shared build`, then `cd packages/front && npx vite --port <free> --strictPort`). Never stop a server you did not start. Pages that only read static content (blog, about, haiku generator shell) need no API; pages that query GraphQL need `pnpm --filter @gutenku/server dev` and MongoDB (`make docker-up`), on the same data for both sides.
- **Playwright** comes from the `-p playwright-core@^1.65` of the capture command (nothing is installed in the repository). Use it rather than a Playwright MCP session: the MCP throttles frames.
- **Viewports**: the `viewports` of `leclap.config.json`, `desktop` 1280×720 and `phone` 390×844. Record with `recordVideo: { dir, size }` equal to the viewport, so the capture is the size `leclap validate` expects. Light theme unless the change is about the night theme; then record both.
- **Record the pointer.** Playwright never paints the mouse. Write a flow file whose default export is `async ({ page, cursor, viewport, baseUrl }) => { … }`: it calls `page.goto('/blog')` itself and moves or clicks only through `cursor` (`await cursor.move(x, y)`, `await cursor.click(locator)`), with few long moves (about 10 to 12 steps) onto what the frames show: hover what has a hover, click what reacts. `npx -y -p @leclap/cli@^0.10.0 -p playwright-core@^1.65 leclap capture <before|after> --flow <file> --base-url http://localhost:<port> --cursor --content <content.json> --raw-dir build/evidence/<pr-slug>` records the viewports of the project file (`--config` points at another one) into `<viewport>-<side>.webm` with its `<viewport>-<side>.cursor.json`, and names both in the content file's side (the content file must list every recorded viewport, and a walkthrough's only side is `before`). Both sides of a compare get a track from the same flow.
- **Walkthrough steps** get a `focus` (`{ x, y, w, h }`, capture pixels from `locator.boundingBox()`), read while the step's element is on screen: it spotlights the region under the caption. With the house `cursor.synthesize`, a capture without a track still gets a cursor that glides to each focus; a recorded track wins.
- **Model**: [`.github/pr-media/leclap-evidence/flow.mjs`](../../../.github/pr-media/leclap-evidence/flow.mjs) walks the blog and writes its step rects; the run is `npx -y -p @leclap/cli@^0.10.0 -p playwright-core@^1.65 leclap capture before --flow .github/pr-media/leclap-evidence/flow.mjs --config .github/pr-media/leclap-evidence/capture.config.json --base-url http://localhost:<port> --cursor --content .github/pr-media/leclap-evidence/content.json --raw-dir build/evidence/leclap-evidence`. `leclap capture` also takes `--highlight`, `--redact` and `--focus zoom|spotlight`, so a rect comes from the DOM instead of `boundingBox()` by hand.
- **Samples**: [`samples/blog-theme.mjs`](../../../.github/pr-media/leclap-evidence/samples/blog-theme.mjs) records the same blog flow by day (`before`) and by night (`after`, `SAMPLE_THEME=night`, set with `page.emulateMedia`) for a compare, and [`samples/article-phone.mjs`](../../../.github/pr-media/leclap-evidence/samples/article-phone.mjs) an article on a phone with `--redact` on a synthetic byline, for a walkthrough. The exact commands are in their header comments.

### Redact

The front shows little that is private, but a capture can still carry a Discord handle, an email in a form, a token in a URL bar or a game state tied to someone. List each region as `viewports[].sides[].redact` (up to eight `{ x, y, w, h }` in capture pixels, read from `boundingBox()` at the end of the flow) and check the rendered frames: the region is pixelated before every zoom and freeze, and a rect past the capture is refused (`evidence_redact_outside_capture`). Never commit `.env` values or API keys in a capture or a content file.

## 3. Write the content file

Keep raw captures in `build/evidence/<pr-slug>/` (git-ignored). The content file goes in `.github/pr-media/<pr-slug>/content.json`; capture and cursor paths are relative to it and must stay inside the repository:

```json
{
  "ticket": "GutenKu #123",
  "summary": "The haiku card copies its verses in one click",
  "viewports": [
    {
      "name": "desktop",
      "clipSeconds": 6,
      "freeze": { "at": 3 },
      "sides": [
        {
          "capture": "../../../build/evidence/haiku-copy/desktop-before.webm",
          "cursor": "../../../build/evidence/haiku-copy/desktop-before.cursor.json",
          "pane": { "title": "Select, then copy" }
        },
        {
          "capture": "../../../build/evidence/haiku-copy/desktop-after.webm",
          "cursor": "../../../build/evidence/haiku-copy/desktop-after.cursor.json",
          "highlight": { "x": 820, "y": 410, "w": 160, "h": 48 },
          "pane": { "title": "One button copies it" }
        }
      ]
    }
  ]
}
```

- `trim` is a start offset into each capture: set it so both sides reach the change at the same second, and `freeze.at` to that second.
- A walkthrough viewport has `"mode": "walkthrough"`, one side and `steps: [{ at, text, focus }]` (at most four, more than 0.6 s apart, ending more than 0.3 s before `clipSeconds`).
- A phone capture adds `"orientation": "portrait"`. Keep chips and pane titles short: copy that does not fit its box is refused (`html_text_overflow`); shorten it, never widen the box.

## 4. Validate and render

Run from the repository root, so the house file and its `assets` (`packages/front/public`) and `fonts` (`packages/front/src/assets/fonts`) resolve. The poster and preview need an FFmpeg with `libwebp` on `PATH` (the text is HTML, so no `drawtext`; `npx -y @leclap/cli@^0.10.0 diagnose` says what yours can do).

```bash
npx -y @leclap/cli@^0.10.0 validate evidence --content .github/pr-media/<pr-slug>/content.json
npx -y @leclap/cli@^0.10.0 render evidence --content .github/pr-media/<pr-slug>/content.json \
  --poster --manifest --qc --max-size 10 -o .github/pr-media/<pr-slug>/gutenku-pr-<n>-evidence.mp4
```

- Fix every error and warning `validate` prints (cursor tracks, rects past the capture, copy overflow) before rendering.
- **Watch it** at full speed and on a frame sheet: `ffmpeg -i <video>.mp4 -vf fps=1,scale=480:-2,tile=6x4 sheet.png`. Check the copy reads, the after side really is the branch, and the cursor shows, glides and clicks where the page reacts.
- The house look (`evidence`, light): paper, sumi ink, indigo for the after side and vermilion for the before side, JMH Typewriter throughout, the book mark on the cards, a drawn cursor that follows the page (hand over links, I-beam over text) with an indigo click ring and a soft click. No music bed.

## 5. Store and attach

- Commit the flow files, `content.json`, the `.mp4` (under 10 MB) and its `.webp` poster under `.github/pr-media/<pr-slug>/`. Raw captures and scratch renders stay in `build/`.
- **Inline player**: only a `https://github.com/user-attachments/assets/<id>` URL on its own line plays in a description, and only a logged-in browser can create one (no API). Push the `.mp4`, open the pull request in your own browser, run `npx -y @leclap/cli@^0.10.0 attach github --script`, paste its output in the console (or the agent's browser tool) and run `await attachVideo('<raw.githubusercontent.com URL of the mp4, pinned to the full commit SHA>')`. It uploads through the comment box without posting, and returns the URL.
- **Fallback** until then: the poster linked to the committed `.mp4`, both pinned to the full commit SHA.
- No GIF.

## 6. Description shape

1. The reason: the defect or what was missing, in plain words.
2. The video (its `user-attachments` URL alone on its line), then stills if useful.
3. What changed, the tests, and anything not captured and why.

## Checklist

- [ ] Visible change → video; otherwise a `No visible change: <why>` line.
- [ ] Before from the merge base, after from the branch, same route, data and viewport.
- [ ] Each capture has its pointer track at the capture's size; walkthrough steps have a `focus`.
- [ ] Private regions redacted and checked in the frames.
- [ ] `validate` is clean; the video is watched end to end and is under 10 MB.
- [ ] Media and the script that made them are in `.github/pr-media/<pr-slug>/`, the video plays inline in the description.
