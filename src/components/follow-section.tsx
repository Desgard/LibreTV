'use client';

import { useEffect, useMemo, useState } from 'react';
import { checkFollowUpdates, followSource } from '@/lib/follow';
import { formatRemarks } from '@/lib/remarks';
import { unseenEpisodes, useAppStore, type FollowedSeries } from '@/lib/store';
import type { SearchResultItem } from '@/lib/types';
import { useAuth } from './auth';
import { Icon } from './icon';
import { useToast } from './toast';
import { RecommendationCard } from './video-card';

/** 首页「追剧」：有未看更新的排在前面；列表为空时不占位 */
export function FollowSection({ onOpenDetail }: { onOpenDetail: (item: SearchResultItem) => void }) {
  const followed = useAppStore((s) => s.followedSeries);
  const { verified } = useAuth();
  const { toast } = useToast();
  const [checking, setChecking] = useState(false);

  const entries = useMemo(
    () =>
      Object.values(followed).sort(
        (a, b) => Number(unseenEpisodes(b) > 0) - Number(unseenEpisodes(a) > 0) || b.addedAt - a.addedAt
      ),
    [followed]
  );
  const updatedCount = entries.filter((e) => unseenEpisodes(e) > 0).length;

  // 进入首页、切回标签页时检查；checkFollowUpdates 自带间隔限制
  useEffect(() => {
    if (!verified || entries.length === 0) return;
    const check = () => {
      if (document.visibilityState === 'visible') void checkFollowUpdates();
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [verified, entries.length]);

  if (entries.length === 0) return null;

  const refresh = async () => {
    setChecking(true);
    const failed = await checkFollowUpdates({ force: true });
    setChecking(false);
    if (failed > 0) toast(`${failed} 部剧检查更新失败，片源可能暂时不可用`, 'warning');
  };

  const open = (entry: FollowedSeries) => {
    const source = followSource(useAppStore.getState(), entry);
    onOpenDetail({
      sourceKey: source.key,
      sourceName: source.name,
      sourceUrl: source.url,
      vodId: entry.vodId,
      name: entry.title,
      pic: entry.pic,
      remarks: entry.remarks,
    });
  };

  const remove = (entry: FollowedSeries) => {
    useAppStore.getState().unfollowSeries(entry.title);
    toast(`《${entry.title}》已取消追剧`, 'info', {
      action: { label: '撤销', onClick: () => useAppStore.getState().followSeries(entry) },
    });
  };

  return (
    <section aria-label="追剧" className="mb-8">
      <div className="flex items-center justify-between gap-2 mb-4 pb-2.5 border-b border-line/70">
        <h2 className="text-sm font-semibold text-content">
          追剧
          {updatedCount > 0 && <span className="ml-2 text-xs font-normal text-muted">{updatedCount} 部有更新</span>}
        </h2>
        <button type="button" className="btn-ghost btn-sm" disabled={checking || !verified} onClick={refresh}>
          {checking ? '检查中...' : '检查更新'}
        </button>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9 gap-2.5">
        {entries.map((entry) => {
          const unseen = unseenEpisodes(entry);
          return (
            <RecommendationCard
              key={entry.title}
              item={{ title: entry.title, cover: entry.pic ?? '' }}
              badge={unseen > 0 ? `更新 ${unseen} 集` : undefined}
              remarks={formatRemarks(entry.remarks) ?? `共 ${entry.total} 集`}
              onClick={() => open(entry)}
              action={
                <button
                  type="button"
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-content focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  aria-label={`取消追《${entry.title}》`}
                  title="取消追剧"
                  onClick={() => remove(entry)}
                >
                  <Icon name="close" className="size-3.5" />
                </button>
              }
            />
          );
        })}
      </div>
    </section>
  );
}
