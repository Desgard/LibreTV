import { api } from './client-api';
import { useAppStore, type FollowedSeries } from './store';
import type { SourceConfig } from './types';

/** 两次自动检查之间的最小间隔 */
export const FOLLOW_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const CONCURRENCY = 4;

/**
 * 找出条目当前对应的片源。先按接口地址匹配：订阅同步后同一个 key 可能已指向别的站，
 * 拿旧 vodId 去查会张冠李戴。源已删除时用条目里的快照。
 */
export function followSource(
  state: { customAPIs: SourceConfig[]; envSources: SourceConfig[] },
  entry: FollowedSeries
): SourceConfig {
  const all = [...state.customAPIs, ...state.envSources];
  const found = all.find((s) => s.url === entry.sourceUrl);
  if (found) return found;
  return {
    key: all.some((s) => s.key === entry.sourceKey) ? `follow_${entry.vodId}` : entry.sourceKey,
    name: entry.sourceName,
    url: entry.sourceUrl,
    detail: entry.sourceDetail,
  };
}

let running: Promise<number> | null = null;

/** 向各条目的片源查询最新集数，返回失败条数。并发调用共用同一轮检查。 */
export function checkFollowUpdates({ force = false } = {}): Promise<number> {
  running ??= run(force).finally(() => {
    running = null;
  });
  return running;
}

async function run(force: boolean): Promise<number> {
  const due = Object.values(useAppStore.getState().followedSeries).filter(
    (e) => force || Date.now() - e.checkedAt >= FOLLOW_CHECK_INTERVAL_MS
  );
  let failed = 0;
  const worker = async () => {
    for (let entry = due.pop(); entry; entry = due.pop()) {
      try {
        const source = followSource(useAppStore.getState(), entry);
        const { episodes, videoInfo } = await api.detail(entry.vodId, source);
        useAppStore.getState().updateFollowed(entry, {
          total: episodes.length,
          remarks: videoInfo.remarks,
          pic: videoInfo.cover,
        });
      } catch {
        // 保留旧数据，下次再查
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return failed;
}
