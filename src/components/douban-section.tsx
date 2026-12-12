'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { isInDisabledSubscription, isSourceDisabled, resolveSource, useAppStore } from '@/lib/store';
import { cn, validateSourceUrl } from '@/lib/utils';
import type { DoubanItem, SearchResultItem } from '@/lib/types';
import {
  MOVIE_TAGS,
  TV_TAGS,
  normalizeDoubanCategories,
  type DoubanCategory,
} from '@/lib/douban-categories';
import { mergeRecommendationPages, nextRecommendationOffset, RECOMMEND_PAGE_SIZE } from '@/lib/recommendation-pages';
import { compactRemarks } from '@/lib/remarks';
import { SmartImage } from './smart-image';
import { DoubanCard } from './video-card';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const POSTER_GRID_CLASS = 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9 gap-2.5';

const RECOMMEND_MODES = [
  { id: 'douban', label: '豆瓣热门' },
  { id: 'sources', label: '片源最新' },
  { id: 'hot-list', label: '影视榜单' },
  { id: 'bangumi', label: '新番放送' },
] as const;

/** 首页推荐区：支持在首页直接切换数据源（豆瓣热门 / 片源最新 / 影视榜单 / 新番放送） */
export function RecommendSection({
  onPick,
  onOpenDetail,
}: {
  onPick: (title: string) => void;
  onOpenDetail?: (item: SearchResultItem) => void;
}) {
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const recommendSource = useAppStore((s) => s.recommendSource);
  const updateSettings = useAppStore((s) => s.updateSettings);

  if (!doubanEnabled) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-2.5 border-b border-line/70">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="首页推荐数据源">
          {RECOMMEND_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={recommendSource === m.id}
              className={cn(
                'px-3 py-1 rounded-lg text-xs font-medium transition-colors',
                recommendSource === m.id
                  ? 'bg-accent text-on-accent shadow-sm'
                  : 'bg-chip text-muted hover:text-content hover:bg-hover'
              )}
              onClick={() => updateSettings({ recommendSource: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {recommendSource === 'sources' ? (
        <SourcesLatestView
          onOpenDetail={onOpenDetail}
          onPick={onPick}
          onSwitchDouban={() => updateSettings({ recommendSource: 'douban' })}
        />
      ) : recommendSource === 'bangumi' ? (
        <BangumiView onPick={onPick} />
      ) : recommendSource === 'hot-list' ? (
        <HotListView onPick={onPick} />
      ) : (
        <DoubanView onPick={onPick} />
      )}
    </div>
  );
}

/**
 * 豆瓣推荐：影视切换 + 标签筛选；设置里配置了自定义栏目时改为按栏目切换。
 * 首批 50 条，滚动接近列表末尾时获取下一批真实数据；分类之间隔离缓存。
 * 空页/完全重复页停止；下一页失败时保留现有卡片，用户可以重试。
 */
function DoubanView({ onPick }: { onPick: (title: string) => void }) {
  const rawCategories = useAppStore((s) => s.doubanCategories);
  // 编辑中的空名称/空标签条目不会进入首页；填完即自动生效
  const categories = useMemo(() => normalizeDoubanCategories(rawCategories), [rawCategories]);
  const custom = categories.length > 0;
  const first = categories[0];
  const [activeId, setActiveId] = useState<string | null>(first?.id ?? null);
  const [type, setType] = useState<'movie' | 'tv'>(first?.type ?? 'movie');
  const [tag, setTag] = useState(first?.tag ?? '热门');
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // 设置里增删/重排栏目后，保证当前选中项仍然有效（失效则回到第一个）
  useEffect(() => {
    if (!custom) {
      if (activeId !== null) setActiveId(null);
      return;
    }
    if (!categories.some((c) => c.id === activeId)) {
      const next = categories[0];
      setActiveId(next.id);
      setType(next.type);
      setTag(next.tag);
    }
  }, [custom, categories, activeId]);

  const query = useInfiniteQuery({
    queryKey: ['douban-scroll', type, tag, RECOMMEND_PAGE_SIZE],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.douban(type, tag, pageParam, RECOMMEND_PAGE_SIZE, signal),
    getNextPageParam: (last, pages, offset) => nextRecommendationOffset(last, pages, offset),
    retry: false,
  });

  const tags = type === 'movie' ? MOVIE_TAGS : TV_TAGS;
  const items = useMemo(() => mergeRecommendationPages(query.data?.pages ?? []), [query.data]);
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: '600px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, type, tag]);

  const switchType = (t: 'movie' | 'tv') => {
    if (t === type) return;
    setType(t);
    setTag('热门');
  };

  const selectCategory = (c: DoubanCategory) => {
    if (c.id === activeId) return;
    setActiveId(c.id);
    setType(c.type);
    setTag(c.tag);
  };

  return (
    <section aria-label="影视推荐">
      {!custom && (
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="flex bg-chip rounded-lg p-0.5">
              <TypeButton active={type === 'movie'} onClick={() => switchType('movie')}>
                电影
              </TypeButton>
              <TypeButton active={type === 'tv'} onClick={() => switchType('tv')}>
                剧集
              </TypeButton>
            </div>
          </div>
        </div>
      )}

      {custom ? (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {categories.map((c) => (
            <button
              key={c.id}
              className={cn(
                'px-2.5 py-1 rounded-full text-xs transition-colors',
                c.id === activeId ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
              )}
              onClick={() => selectCategory(c)}
            >
              {c.name}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {tags.map((t) => (
            <button
              key={t}
              className={cn(
                'px-2.5 py-1 rounded-full text-xs transition-colors',
                t === tag ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
              )}
              onClick={() => setTag(t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {query.isError && items.length === 0 ? (
        <div className="text-center text-sm text-faint py-8">
          <p>推荐内容加载失败</p>
          <button className="btn-ghost btn-sm mt-2" onClick={() => void query.refetch()}>重试</button>
        </div>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : items.length === 0 ? (
        <p className="text-center text-sm text-faint py-8">该分类暂无推荐内容</p>
      ) : (
        <div data-recommendation-grid className={POSTER_GRID_CLASS}>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
      {items.length > 0 && (
        <div ref={loadMoreRef} data-recommendation-more className="text-center text-sm text-muted py-6">
          {query.isFetchingNextPage ? (
            <p role="status">正在加载更多推荐...</p>
          ) : query.isFetchNextPageError ? (
            <div role="status">
              <p>加载更多失败，已加载内容仍可浏览</p>
              <button className="btn-ghost btn-sm mt-2" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>重试加载更多</button>
            </div>
          ) : query.hasNextPage ? (
            <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>加载更多</button>
          ) : (
            <p role="status">已显示全部 {items.length} 部推荐</p>
          )}
        </div>
      )}
    </section>
  );
}

/** 片源最新：直接拉取已添加点播源的最新更新影片，支持按源筛选与滚动加载更多 */
function SourcesLatestView({
  onOpenDetail,
  onPick,
  onSwitchDouban,
}: {
  onOpenDetail?: (item: SearchResultItem) => void;
  onPick: (title: string) => void;
  onSwitchDouban: () => void;
}) {
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);

  const enabledSources = useMemo(() => {
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      .filter(
        (s) => !isInDisabledSubscription({ subscriptions }, s.key) && !isSourceDisabled({ sourceHealth }, s.key)
      );
  }, [customAPIs, envSources, selectedKeys, subscriptions, sourceHealth]);

  const [activeSourceKey, setActiveSourceKey] = useState<string>('all');
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeSourceKey !== 'all' && !enabledSources.some((s) => s.key === activeSourceKey)) {
      setActiveSourceKey('all');
    }
  }, [activeSourceKey, enabledSources]);

  const activeSources = useMemo(
    () => (activeSourceKey === 'all' ? enabledSources : enabledSources.filter((s) => s.key === activeSourceKey)),
    [activeSourceKey, enabledSources]
  );
  const sourceSignature = useMemo(
    () => activeSources.map((s) => `${s.key}:${s.url}`).join('|'),
    [activeSources]
  );

  const query = useInfiniteQuery({
    queryKey: ['sources-latest', sourceSignature, yellowFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => api.latest(activeSources, pageParam, yellowFilter, signal),
    getNextPageParam: (last, _pages, lastPage) => (last.hasMore ? lastPage + 1 : undefined),
    enabled: activeSources.length > 0,
    staleTime: 3 * 60 * 1000,
    retry: false,
  });

  // 同名影片合并，保留有封面的条目并记录来源数量
  const items = useMemo(() => {
    const byTitle = new Map<string, { item: SearchResultItem; count: number }>();
    for (const page of query.data?.pages ?? []) {
      for (const raw of page.list) {
        const titleKey = (raw.name || '').trim();
        if (!titleKey) continue;
        const existing = byTitle.get(titleKey);
        if (!existing) {
          byTitle.set(titleKey, { item: raw, count: 1 });
        } else {
          existing.count += 1;
          if (!existing.item.pic && raw.pic) existing.item = raw;
        }
      }
    }
    return Array.from(byTitle.values());
  }, [query.data]);

  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: '600px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, sourceSignature]);

  if (enabledSources.length === 0) {
    return (
      <section aria-label="片源最新" className="border border-dashed border-line rounded-xl p-10 text-center">
        <p className="text-sm text-muted mb-3">尚未添加或勾选可用的点播源（请在右上角「设置 → 源管理」中添加并勾选）</p>
        <button type="button" className="btn-ghost btn-sm" onClick={onSwitchDouban}>
          先看豆瓣热门
        </button>
      </section>
    );
  }

  return (
    <section aria-label="片源最新">
      <div className="flex flex-wrap gap-1.5 mb-4">
        <ChipButton active={activeSourceKey === 'all'} onClick={() => setActiveSourceKey('all')}>
          全部片源 ({enabledSources.length})
        </ChipButton>
        {enabledSources.map((s) => (
          <ChipButton key={s.key} active={activeSourceKey === s.key} onClick={() => setActiveSourceKey(s.key)}>
            {s.name}
          </ChipButton>
        ))}
      </div>

      {query.isError && items.length === 0 ? (
        <div className="text-center text-sm text-faint py-8">
          <p>片源内容加载失败</p>
          <button className="btn-ghost btn-sm mt-2" onClick={() => void query.refetch()}>重试</button>
        </div>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : items.length === 0 ? (
        <p className="text-center text-sm text-faint py-8">当前勾选片源暂未返回最新列表</p>
      ) : (
        <div className={POSTER_GRID_CLASS}>
          {items.map(({ item, count }) => (
            <SourcePosterCard
              key={`${item.sourceKey}_${item.vodId}`}
              item={item}
              sourceCount={count}
              onClick={() => (onOpenDetail ? onOpenDetail(item) : onPick(item.name))}
            />
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div ref={loadMoreRef} className="text-center text-sm text-muted py-6">
          {query.isFetchingNextPage ? (
            <p role="status">正在加载更多片源内容...</p>
          ) : query.isFetchNextPageError ? (
            <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
              重试加载更多
            </button>
          ) : query.hasNextPage ? (
            <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
              加载更多
            </button>
          ) : (
            <p role="status">已加载 {items.length} 部影片</p>
          )}
        </div>
      )}
    </section>
  );
}

function SourcePosterCard({
  item,
  sourceCount,
  onClick,
}: {
  item: SearchResultItem;
  sourceCount: number;
  onClick: () => void;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => setImgFailed(false), [item.pic]);
  const remarks = compactRemarks(item.remarks);

  return (
    <div
      className="card cursor-pointer hover:scale-[1.03] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="relative aspect-[2/3] bg-chip">
        {item.pic && !imgFailed ? (
          <SmartImage
            url={item.pic}
            mode={imageProxyMode}
            customProxy={customImageProxy}
            alt={item.name}
            className="w-full h-full object-cover"
            onExhausted={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-chip">
            <svg className="w-8 h-8 text-faint" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M7 4v16m10-16v16M3 6a1 1 0 011-1h1a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6zm4 0a1 1 0 011-1h1a1 1 0 011 1v12a1 1 0 01-1 1h-1a1 1 0 01-1-1V6zm8 0a1 1 0 011-1h1a1 1 0 011 1v12a1 1 0 01-1 1h-1a1 1 0 01-1-1V6zm4 0a1 1 0 011-1h1a1 1 0 011 1v12a1 1 0 01-1 1h-1a1 1 0 01-1-1V6z"
              />
            </svg>
          </div>
        )}
        <span className="absolute top-1.5 left-1.5 tag bg-black/70 text-white/90 max-w-[60%] truncate">
          {sourceCount > 1 ? `${sourceCount} 源` : item.sourceName}
        </span>
        {remarks && (
          <span className="absolute bottom-1.5 right-1.5 tag bg-black/75 text-white/90 max-w-[85%] truncate">
            {remarks}
          </span>
        )}
      </div>
      <div className="p-2">
        <div className="text-xs font-medium text-content truncate" title={item.name}>
          {item.name}
        </div>
      </div>
    </div>
  );
}

/** Bangumi 每日放送：星期筛选，一次拉全量无分页 */
function BangumiView({ onPick }: { onPick: (title: string) => void }) {
  const [weekday, setWeekday] = useState<number | 'all'>('all');

  const query = useQuery({
    queryKey: ['bangumi-calendar'],
    queryFn: ({ signal }) => api.bangumiCalendar(signal),
  });

  let items: DoubanItem[] = [];
  if (query.data) {
    items = weekday === 'all'
      ? query.data.days.flatMap((d) => d.items)
      : (query.data.days.find((d) => d.weekday === weekday)?.items ?? []);
  }

  return (
    <section aria-label="新番放送推荐">
      <div className="flex flex-wrap gap-1.5 mb-4">
        <ChipButton active={weekday === 'all'} onClick={() => setWeekday('all')}>
          全部
        </ChipButton>
        {WEEKDAYS.map((name, i) => (
          <ChipButton key={name} active={weekday === i + 1} onClick={() => setWeekday(i + 1)}>
            {name}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败，可稍后重试或在设置中关闭</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className={POSTER_GRID_CLASS}>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </section>
  );
}

const HOT_LISTS = [
  { id: 'douban_movie_weekly', label: '电影周榜' },
  { id: 'douban_tv_chinese', label: '国产剧周榜' },
  { id: 'douban_tv_global', label: '海外剧周榜' },
  { id: 'douban_show_chinese', label: '国内综艺' },
  { id: 'douban_show_global', label: '海外综艺' },
  { id: 'baidu_teleplay', label: '百度热播剧' },
];

/** 影视热榜（60s API）：默认「全部榜单」聚合六个榜单，也支持按单榜切换 */
function HotListView({ onPick }: { onPick: (title: string) => void }) {
  const [listId, setListId] = useState<string>('all');

  const query = useQuery({
    queryKey: ['hot-list', listId],
    queryFn: async ({ signal }) => {
      if (listId !== 'all') return api.hotList(listId, signal);
      const settled = await Promise.allSettled(HOT_LISTS.map((l) => api.hotList(l.id, signal)));
      const seen = new Set<string>();
      const merged: DoubanItem[] = [];
      for (const r of settled) {
        if (r.status !== 'fulfilled') continue;
        for (const item of r.value.items) {
          if (seen.has(item.title)) continue;
          seen.add(item.title);
          merged.push(item);
        }
      }
      if (merged.length === 0) throw new Error('榜单获取失败');
      return { items: merged };
    },
  });

  const items = query.data?.items ?? [];

  return (
    <section aria-label="影视榜单推荐">
      <div className="flex flex-wrap gap-1.5 mb-4">
        <ChipButton active={listId === 'all'} onClick={() => setListId('all')}>
          全部榜单
        </ChipButton>
        {HOT_LISTS.map((l) => (
          <ChipButton key={l.id} active={listId === l.id} onClick={() => setListId(l.id)}>
            {l.label}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败，可稍后重试或在设置中关闭</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className={POSTER_GRID_CLASS}>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </section>
  );
}

function GridSkeleton() {
  return (
    <div className={POSTER_GRID_CLASS}>
      {Array.from({ length: 18 }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] rounded-lg bg-chip animate-pulse" />
          <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}

function ChipButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className={cn(
        'px-2.5 py-1 rounded-full text-xs transition-colors',
        active ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function TypeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className={cn('px-3.5 py-1.5 rounded-md text-sm transition-colors', active ? 'bg-accent text-on-accent' : 'text-muted hover:text-content')}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
