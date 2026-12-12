'use client';

import { watchedTitleKey } from '@/lib/cms-parser';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Icon } from './icon';
import { useToast } from './toast';

export function WatchedButton({ title, compact = false }: { title: string; compact?: boolean }) {
  const key = watchedTitleKey(title);
  const watched = useAppStore((s) => Object.hasOwn(s.watchedTitles, key));
  const setWatched = useAppStore((s) => s.setWatched);
  const { toast } = useToast();
  if (!key) return null;

  const toggle = () => {
    setWatched(title, !watched);
    if (watched) {
      toast('已取消看完标记，可再次推荐', 'info');
    } else {
      toast(`《${title}》已看完，首页将不再推荐`, 'success', {
        action: { label: '撤销', onClick: () => setWatched(title, false) },
      });
    }
  };

  return (
    <button
      type="button"
      aria-label={`${watched ? '取消' : '标记'}《${title}》已经看完`}
      aria-pressed={watched}
      title={watched ? '取消看完标记，恢复推荐' : '标记为已经看完，首页不再推荐'}
      className={compact
        ? 'flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent'
        : cn('btn-sm shrink-0', watched ? 'btn-primary' : 'btn-ghost')}
      onClick={toggle}
    >
      <Icon name="check" className={compact ? 'size-4' : 'size-3.5'} />
      {!compact && (watched ? '已经看完' : '标为已看完')}
    </button>
  );
}
