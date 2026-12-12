import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { cmsRequestHeaders, filterAdultResults, parseSearchList } from '@/lib/cms-parser';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import type { SearchResultItem, SourceConfig } from '@/lib/types';

export const runtime = 'nodejs';

interface LatestBody {
  sources: SourceConfig[];
  page?: number;
  filterAdult?: boolean;
}

export interface LatestResponse {
  list: SearchResultItem[];
  hasMore: boolean;
}

const LATEST_CACHE_TTL = 5 * 60 * 1000;
const LATEST_SOURCE_LIMIT = 25;
const LATEST_TIMEOUT_MS = 6000;

function latestCacheKey(page: number, sources: SourceConfig[], filterAdult: boolean): string {
  const urls = sources.map((s) => s.url.replace(/\/+$/, '')).sort().join('|');
  return `latest:${page}\n${filterAdult ? 1 : 0}\n${urls}`;
}

async function fetchSourceLatest(
  source: SourceConfig,
  page: number
): Promise<{ items: SearchResultItem[]; hasMore: boolean }> {
  if (!/^https?:\/\//.test(source.url || '')) return { items: [], hasMore: false };
  const verdict = await checkUpstreamAllowed(source.url);
  if (!verdict.ok) return { items: [], hasMore: false };

  const base = source.url.replace(/\/+$/, '');
  try {
    const res = await fetchUpstream(`${base}?ac=videolist&pg=${page}`, {
      timeoutMs: LATEST_TIMEOUT_MS,
      headers: cmsRequestHeaders(),
    });
    if (!res.ok) return { items: [], hasMore: false };
    const data = (await res.json()) as { pagecount?: unknown };
    const items = parseSearchList(data, source);
    const rawPageCount = parseInt(String(data?.pagecount ?? '1'), 10);
    const pageCount = Number.isFinite(rawPageCount) ? Math.max(1, rawPageCount) : 1;
    return { items, hasMore: page < pageCount };
  } catch {
    return { items: [], hasMore: false };
  }
}

/** 轮询交错合并各源列表，避免首页前排被单个源垄断，同时按 sourceKey_vodId 去重 */
function interleaveResults(perSource: SearchResultItem[][]): SearchResultItem[] {
  const out: SearchResultItem[] = [];
  const seen = new Set<string>();
  const maxLen = perSource.reduce((m, arr) => Math.max(m, arr.length), 0);

  for (let idx = 0; idx < maxLen; idx++) {
    for (const arr of perSource) {
      const item = arr[idx];
      if (!item || !item.name?.trim()) continue;
      const key = `${item.sourceKey}_${item.vodId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/** 从已选点播源拉取最新更新列表（Apple CMS `?ac=videolist&pg=`），供首页「片源最新」展示 */
export async function POST(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  let body: LatestBody;
  try {
    body = (await req.json()) as LatestBody;
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
  }

  if (!Array.isArray(body.sources) || body.sources.length === 0) {
    return NextResponse.json({ error: '请至少选择一个点播源' }, { status: 400 });
  }

  const page = Math.min(50, Math.max(1, parseInt(String(body.page ?? 1), 10) || 1));
  const sources = body.sources.slice(0, LATEST_SOURCE_LIMIT);
  const filterAdult = body.filterAdult !== false;

  const cacheKey = latestCacheKey(page, sources, filterAdult);
  const cached = getCache<LatestResponse>(cacheKey);
  if (cached) return NextResponse.json(cached);

  const outcomes = await Promise.all(sources.map((source) => fetchSourceLatest(source, page)));
  const filteredPerSource = outcomes.map((o) => filterAdultResults(o.items, filterAdult));
  const list = interleaveResults(filteredPerSource);
  const hasMore = outcomes.some((o) => o.hasMore) && list.length > 0;

  const payload: LatestResponse = { list, hasMore };
  if (list.length > 0) setCache(cacheKey, payload, LATEST_CACHE_TTL);
  return NextResponse.json(payload);
}
