'use client';

import { watchedTitleKey } from '@/lib/cms-parser';
import { useAppStore } from '@/lib/store';
import type { SourceConfig, VideoDetail } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from './toast';

/** 追剧开关：需要已加载的剧集详情，以便记录当前集数作为「更新」的起点 */
export function FollowButton({
  title,
  source,
  vodId,
  pic,
  detail,
}: {
  title: string;
  source: SourceConfig;
  vodId: string;
  pic?: string;
  detail: VideoDetail;
}) {
  const key = watchedTitleKey(title);
  const followed = useAppStore((s) => (Object.hasOwn(s.followedSeries, key) ? s.followedSeries[key] : undefined));
  const { toast } = useToast();
  if (!key || detail.episodes.length === 0) return null;

  const toggle = () => {
    const { followSeries, unfollowSeries } = useAppStore.getState();
    if (followed) {
      unfollowSeries(title);
      toast('已取消追剧', 'info', { action: { label: '撤销', onClick: () => followSeries(followed) } });
      return;
    }
    followSeries({
      title: title.trim(),
      sourceKey: source.key,
      sourceName: source.name,
      sourceUrl: source.url,
      sourceDetail: source.detail,
      vodId,
      pic: detail.videoInfo.cover || pic,
      remarks: detail.videoInfo.remarks,
      total: detail.episodes.length,
      seen: detail.episodes.length,
      addedAt: Date.now(),
      checkedAt: Date.now(),
    });
    toast(`《${title}》已加入首页「追剧」，有新集会提醒`, 'success');
  };

  return (
    <button
      type="button"
      aria-pressed={Boolean(followed)}
      title={followed ? '取消追剧' : '收藏到首页「追剧」，更新时提醒'}
      className={cn('btn-sm shrink-0', followed ? 'btn-primary' : 'btn-ghost')}
      onClick={toggle}
    >
      {followed ? '已追剧' : '追剧'}
    </button>
  );
}
