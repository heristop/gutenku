import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import express, { type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import {
  createDailyHaikuRouter,
  type FetchDailyHaiku,
} from '~/presentation/rest/daily-haiku-router';
import type { RenderDailyHaikuImage } from '~/presentation/rest/daily-haiku-image';
import { STATIC_THEMES } from '~/shared/themes/names';
import {
  currentOpenAIKey,
  reportOpenAIFailure,
} from '~/infrastructure/external/openai-scope';
import type { DailyHaikuRecordWithNeighbours } from '~/application/queries/daily-haiku/GetDailyHaikuQuery';

const NOW = new Date('2026-10-23T12:00:00.000Z');
const JPEG = Buffer.from('ffd8ffe0', 'hex');

function makeRecord(
  publishedAt = '2026-10-23T10:02:00.000Z',
): DailyHaikuRecordWithNeighbours {
  return {
    date: '2026-10-23',
    publishedAt: new Date(publishedAt),
    verses: ['old pond', 'a frog jumps in', 'sound of water'],
    title: 'Gilded Joy',
    description: 'A reading.',
    book: { title: 'Walden', author: 'Henry David Thoreau', reference: '205' },
    chapter: { title: 'Solitude' },
    source: 'cli',
    hasCard: true,
    previousDate: null,
    nextDate: null,
  };
}

describe('daily haiku REST API image', () => {
  let server: Server;
  let baseUrl: string;
  const fetchDailyHaiku = vi.fn<FetchDailyHaiku>();
  const renderDailyHaikuImage = vi.fn<RenderDailyHaikuImage>();
  const aiLimiter = vi.fn<RequestHandler>();

  beforeAll(async () => {
    const app = express();
    app.use(
      '/api/daily-haiku',
      createDailyHaikuRouter({
        fetchDailyHaiku,
        renderDailyHaikuImage,
        aiLimiter,
        now: () => NOW,
      }),
    );
    server = app.listen(0);
    await new Promise((resolve) => {
      server.once('listening', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  // Each test draws a day of its own, so the router's cache never crosses tests
  let publishedAt = Date.parse('2026-10-23T10:00:00.000Z');

  beforeEach(() => {
    publishedAt += 1000;
    fetchDailyHaiku.mockReset();
    fetchDailyHaiku.mockResolvedValue(
      makeRecord(new Date(publishedAt).toISOString()),
    );
    renderDailyHaikuImage.mockReset();
    renderDailyHaikuImage.mockResolvedValue(JPEG);
    aiLimiter.mockReset();
    aiLimiter.mockImplementation((_req, _res, next) => next());
    // Local development with the server's key: AI is allowed
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('OPENAI_API_KEY', 'sk-server');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const draw = (query = '', headers: Record<string, string> = {}) =>
    fetch(`${baseUrl}/api/daily-haiku/image${query}`, { headers });

  it('returns the day with the haiku drawn in the asked theme', async () => {
    const res = await draw('?date=2026-10-23&theme=GreenTea');
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(body).toEqual(
      expect.objectContaining({
        date: '2026-10-23',
        title: 'Gilded Joy',
        verses: ['old pond', 'a frog jumps in', 'sound of water'],
        reading: 'A reading.',
        theme: 'greentea',
        image: JPEG.toString('base64'),
      }),
    );
    expect(renderDailyHaikuImage).toHaveBeenCalledWith(
      expect.objectContaining({
        verses: ['old pond', 'a frog jumps in', 'sound of water'],
        title: 'Gilded Joy',
        chapter: { title: 'Solitude', content: '' },
        book: expect.objectContaining({ title: 'Walden', reference: '205' }),
      }),
      'greentea',
      false,
    );
  });

  it('paints AI themes with the image model', async () => {
    const res = await draw('?theme=sumie');

    expect(res.status).toBe(200);
    expect(renderDailyHaikuImage).toHaveBeenCalledWith(
      expect.anything(),
      'sumie',
      true,
    );
  });

  it('picks a drawn theme, never an AI one, by default', async () => {
    const body = await (await draw()).json();

    expect(STATIC_THEMES).toContain(body.theme);
    expect(renderDailyHaikuImage).toHaveBeenCalledWith(
      expect.anything(),
      body.theme,
      false,
    );
  });

  it('refuses an unknown theme before loading the day', async () => {
    const res = await draw('?theme=neon');

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_theme');
    expect(fetchDailyHaiku).not.toHaveBeenCalled();
    expect(renderDailyHaikuImage).not.toHaveBeenCalled();
  });

  it('draws a day and theme once, even for simultaneous requests', async () => {
    const responses = await Promise.all([
      draw('?theme=ukiyoe'),
      draw('?theme=ukiyoe'),
    ]);
    await draw('?theme=ukiyoe');

    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    expect(renderDailyHaikuImage).toHaveBeenCalledTimes(1);
  });

  it('answers 502 when drawing fails, and tries again next time', async () => {
    renderDailyHaikuImage.mockRejectedValueOnce(new Error('model down'));

    const failed = await draw('?theme=bookzen');
    const retried = await draw('?theme=bookzen');

    expect(failed.status).toBe(502);
    expect((await failed.json()).error).toBe('render_failed');
    expect(retried.status).toBe(200);
    expect(renderDailyHaikuImage).toHaveBeenCalledTimes(2);
  });

  it('needs the token in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DAILY_HAIKU_API_TOKENS', 'secret-token');

    expect((await draw('?theme=greentea')).status).toBe(401);
    expect(renderDailyHaikuImage).not.toHaveBeenCalled();
  });

  describe('AI themes', () => {
    const TOKEN = { authorization: 'Bearer secret-token' };

    const inProduction = () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('DAILY_HAIKU_API_TOKENS', 'secret-token');
      vi.stubEnv('INTERNAL_API_KEY', 'internal-secret');
    };

    it('draws a static theme instead when AI is denied', async () => {
      inProduction();

      const res = await draw('?theme=sumie', TOKEN);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(STATIC_THEMES).toContain(body.theme);
      expect(renderDailyHaikuImage).toHaveBeenCalledTimes(1);
      expect(renderDailyHaikuImage).toHaveBeenCalledWith(
        expect.anything(),
        body.theme,
        false,
      );
      expect(aiLimiter).not.toHaveBeenCalled();
    });

    it('draws a static theme instead when the server has no OpenAI key', async () => {
      vi.stubEnv('OPENAI_API_KEY', '');

      const body = await (await draw('?theme=ukiyoe')).json();

      expect(STATIC_THEMES).toContain(body.theme);
      expect(renderDailyHaikuImage).toHaveBeenCalledWith(
        expect.anything(),
        body.theme,
        false,
      );
    });

    it('paints the AI theme with the internal key, on the server key', async () => {
      inProduction();
      let usedKey: string | undefined;
      renderDailyHaikuImage.mockImplementation(async () => {
        usedKey = currentOpenAIKey();

        return JPEG;
      });

      const res = await draw('?theme=sumie', {
        ...TOKEN,
        'x-internal-key': 'internal-secret',
      });

      expect(res.status).toBe(200);
      expect((await res.json()).theme).toBe('sumie');
      expect(renderDailyHaikuImage).toHaveBeenCalledWith(
        expect.anything(),
        'sumie',
        true,
      );
      expect(usedKey).toBe('sk-server');
    });

    it("paints the AI theme on the visitor's own OpenAI key", async () => {
      inProduction();
      const visitorKey = `sk-${'v'.repeat(32)}`;
      let usedKey: string | undefined;
      renderDailyHaikuImage.mockImplementation(async () => {
        usedKey = currentOpenAIKey();

        return JPEG;
      });

      const res = await draw('?theme=sumie', {
        ...TOKEN,
        'x-openai-key': visitorKey,
      });

      expect((await res.json()).theme).toBe('sumie');
      expect(usedKey).toBe(visitorKey);
    });

    it('does not keep a painting whose AI call failed', async () => {
      const FALLBACK = Buffer.from('ffd8ffe1', 'hex');
      renderDailyHaikuImage.mockImplementationOnce(async () => {
        reportOpenAIFailure({ status: 401 });

        return FALLBACK;
      });

      const failed = await (await draw('?theme=sumie')).json();
      const retried = await (await draw('?theme=sumie')).json();

      expect(failed.image).toBe(FALLBACK.toString('base64'));
      expect(retried.image).toBe(JPEG.toString('base64'));
      expect(renderDailyHaikuImage).toHaveBeenCalledTimes(2);
    });

    it("never shares a painting made on a visitor's own key", async () => {
      const visitor = { 'x-openai-key': `sk-${'v'.repeat(32)}` };
      renderDailyHaikuImage.mockImplementationOnce(async () => {
        reportOpenAIFailure({ status: 401 });

        return Buffer.from('ffd8ffe1', 'hex');
      });

      await draw('?theme=sumie', visitor);
      const server = await (await draw('?theme=sumie')).json();
      await draw('?theme=sumie', visitor);

      expect(server.image).toBe(JPEG.toString('base64'));
      expect(renderDailyHaikuImage).toHaveBeenCalledTimes(3);
    });

    it("keeps a visitor's painting out of the in-flight server one", async () => {
      const visitor = { 'x-openai-key': `sk-${'v'.repeat(32)}` };

      await Promise.all([
        draw('?theme=ukiyoe', visitor),
        draw('?theme=ukiyoe'),
        draw('?theme=ukiyoe', visitor),
      ]);

      expect(renderDailyHaikuImage).toHaveBeenCalledTimes(3);
    });

    it('runs AI paintings through the AI rate limiter', async () => {
      aiLimiter.mockImplementation((_req, res) => {
        res.status(429).json({ error: 'rate_limited' });
      });

      const res = await draw('?theme=sumie');

      expect(res.status).toBe(429);
      expect(aiLimiter).toHaveBeenCalledTimes(1);
      expect(renderDailyHaikuImage).not.toHaveBeenCalled();
    });

    it('keeps static themes out of the AI rate limiter', async () => {
      const res = await draw('?theme=watermark');

      expect(res.status).toBe(200);
      expect(aiLimiter).not.toHaveBeenCalled();
    });

    it('lets a real AI limiter count AI paintings only', async () => {
      const app = express();
      app.use(
        '/api/daily-haiku',
        createDailyHaikuRouter({
          fetchDailyHaiku,
          renderDailyHaikuImage,
          aiLimiter: rateLimit({ windowMs: 60_000, limit: 1 }),
          now: () => NOW,
        }),
      );
      const limited = app.listen(0);
      await new Promise((resolve) => {
        limited.once('listening', resolve);
      });
      const url = `http://127.0.0.1:${(limited.address() as AddressInfo).port}/api/daily-haiku/image`;

      try {
        const statuses = [];

        for (const theme of ['sumie', 'greentea', 'ukiyoe', 'catalogue']) {
          statuses.push((await fetch(`${url}?theme=${theme}`)).status);
        }

        expect(statuses).toEqual([200, 200, 429, 200]);
      } finally {
        await new Promise((resolve) => {
          limited.close(resolve);
        });
      }
    });
  });
});
