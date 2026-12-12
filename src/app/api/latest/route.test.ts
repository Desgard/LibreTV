import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { SESSION_COOKIE, signSession } from '@/lib/auth';

function makeRequest(body: unknown): Request {
  const { token } = signSession();
  return new Request('https://local.test/api/latest', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      cookie: `${SESSION_COOKIE}=${token}`,
    },
    body: JSON.stringify(body),
  });
}

beforeAll(() => {
  process.env.PASSWORD = 'test-password-123';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/latest', () => {
  it('轮询合并多源最新影片并过滤成人内容与去重', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('src-a.example')) {
          return new Response(
            JSON.stringify({
              code: 1,
              pagecount: 3,
              list: [
                { vod_id: 1, vod_name: 'A片一', type_name: '动作片', vod_pic: 'https://img.test/a1.jpg' },
                { vod_id: 2, vod_name: '福利片', type_name: '伦理片', vod_pic: 'https://img.test/a2.jpg' },
                { vod_id: 1, vod_name: 'A片一', type_name: '动作片', vod_pic: 'https://img.test/a1.jpg' },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (url.includes('src-b.example')) {
          return new Response(
            JSON.stringify({
              code: 1,
              pagecount: 1,
              list: [{ vod_id: 10, vod_name: 'B片一', type_name: '喜剧片', vod_pic: 'https://img.test/b1.jpg' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response('err', { status: 500 });
      })
    );

    const res = await POST(
      makeRequest({
        page: 1,
        filterAdult: true,
        sources: [
          { key: 'a', name: '源A', url: 'https://src-a.example.com/api.php' },
          { key: 'b', name: '源B', url: 'https://src-b.example.com/api.php' },
        ],
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { list: Array<{ name: string }>; hasMore: boolean };
    expect(data.list.map((i) => i.name)).toEqual(['A片一', 'B片一']);
    expect(data.hasMore).toBe(true);
  });

  it('拦截内网 SSRF 地址而不影响其他源', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ code: 1, pagecount: 1, list: [{ vod_id: 9, vod_name: '公网片' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    );

    const res = await POST(
      makeRequest({
        sources: [
          { key: 'priv', name: '内网', url: 'http://127.0.0.1:8080/api.php' },
          { key: 'pub', name: '公网', url: 'https://pub.example.com/api.php' },
        ],
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { list: Array<{ name: string }> };
    expect(data.list.map((i) => i.name)).toEqual(['公网片']);
  });
});
