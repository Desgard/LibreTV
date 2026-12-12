import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({ db: {} }));
const detail = vi.fn();
vi.mock('./client-api', () => ({ api: { detail: (...args: unknown[]) => detail(...args) } }));

import { checkFollowUpdates, followSource } from './follow';
import { useAppStore, type FollowedSeries } from './store';

const entry: FollowedSeries = {
  title: '测试剧',
  sourceKey: 'sub_x_0',
  sourceName: 'A',
  sourceUrl: 'https://a.example.com/api',
  vodId: '1',
  total: 10,
  seen: 10,
  addedAt: 0,
  checkedAt: 0,
};
const other = { key: 'sub_x_0', name: 'B', url: 'https://b.example.com/api' };

beforeEach(() => {
  detail.mockReset();
  useAppStore.setState({ customAPIs: [], envSources: [], followedSeries: { 't:测试剧': entry } });
});

describe('followSource', () => {
  it('订阅重排 key 后按接口地址匹配', () => {
    const moved = { key: 'sub_x_3', name: 'A', url: entry.sourceUrl };
    expect(followSource({ customAPIs: [other, moved], envSources: [] }, entry)).toBe(moved);
  });

  it('源已删除时用快照，且不占用别的源的 key', () => {
    const source = followSource({ customAPIs: [other], envSources: [] }, entry);
    expect(source.url).toBe(entry.sourceUrl);
    expect(source.key).not.toBe(other.key);
  });
});

describe('checkFollowUpdates', () => {
  it('写入最新集数，间隔内不重复查询，强制检查除外', async () => {
    detail.mockResolvedValue({ episodes: Array(12).fill('u'), videoInfo: {} });
    expect(await checkFollowUpdates()).toBe(0);
    expect(useAppStore.getState().followedSeries['t:测试剧'].total).toBe(12);
    await checkFollowUpdates();
    expect(detail).toHaveBeenCalledTimes(1);
    await checkFollowUpdates({ force: true });
    expect(detail).toHaveBeenCalledTimes(2);
  });

  it('查询失败保留旧数据并计数', async () => {
    detail.mockRejectedValue(new Error('timeout'));
    expect(await checkFollowUpdates()).toBe(1);
    expect(useAppStore.getState().followedSeries['t:测试剧']).toEqual(entry);
  });
});
