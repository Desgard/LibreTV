import { expect, it } from 'vitest';
import { mergeRecommendationPages, nextRecommendationOffset, unwatchedRecommendations } from './recommendation-pages';
import type { DoubanResponse } from './types';

const page = (...ids: string[]): DoubanResponse => ({ items: ids.map((id) => ({ id, title: id, cover: '' })) });

it('advances the upstream cursor even when a page is shorter than the requested size', () => {
  const first = page('1', '2');
  expect(nextRecommendationOffset(first, [first], 0)).toBe(50);
  const second = page('3');
  expect(nextRecommendationOffset(second, [first, second], 50)).toBe(100);
});

it('stops at a genuinely empty page', () => {
  expect(nextRecommendationOffset(page(), [page('1'), page()], 50)).toBeUndefined();
});

it('stops when an upstream repeats an earlier page instead of advancing', () => {
  const first = page('1', '2'), repeated = page('2', '1');
  expect(nextRecommendationOffset(repeated, [first, repeated], 50)).toBeUndefined();
});

it('keeps loading a partially overlapping page and renders each movie once in source order', () => {
  const first = page('1', '2', '2'), second = page('2', '3');
  expect(nextRecommendationOffset(second, [first, second], 50)).toBe(100);
  expect(mergeRecommendationPages([first, second]).map((item) => item.id)).toEqual(['1', '2', '3']);
});

it('keeps the first metadata for duplicate IDs and does not mutate cached pages', () => {
  const first = page('1'), second = page('1');
  second.items[0].title = 'changed';
  expect(mergeRecommendationPages([first, second])[0].title).toBe('1');
  expect(second.items[0].title).toBe('changed');
});

it('按归一化片名跨源过滤，保留不同季和相似片名，取消后可使用原始缓存', () => {
  const items = page('Test！剧 第２季', 'test剧2', 'Test剧 第十二季', 'Test剧', 'Test剧2外传').items;
  const watched = { 't:test剧2': 'Test剧 第二季' };
  expect(unwatchedRecommendations(items, watched).map((i) => i.title)).toEqual([
    'Test剧 第十二季', 'Test剧', 'Test剧2外传',
  ]);
  expect(unwatchedRecommendations(items, {})).toHaveLength(5);
});

it('整页已看完仍可继续按上游数据翻页', () => {
  const first = page('甲');
  const watched = { 't:甲': '甲' };
  expect(unwatchedRecommendations(first.items, watched)).toEqual([]);
  expect(nextRecommendationOffset(first, [first], 0)).toBe(50);
  const items = mergeRecommendationPages([first, page('甲', '乙')]);
  expect(unwatchedRecommendations(items, watched)).toEqual(page('乙').items);
});

it('片源最新按片名隐藏已看完的聚合条目，保留其他条目的来源和数量', () => {
  const rows = [
    { title: '测试剧 第二季', item: { sourceKey: 'a', vodId: '42' }, count: 3 },
    { title: '测试剧 第三季', item: { sourceKey: 'b', vodId: '21' }, count: 2 },
  ];
  expect(unwatchedRecommendations(rows, { 't:测试剧2': '测试剧 第2季' })).toEqual([rows[1]]);
});
