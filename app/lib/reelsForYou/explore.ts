import type { UserFeedItem } from '../socialTypes';
import { FOR_YOU_SCORE_WEIGHTS, FOR_YOU_SHOWN_WINDOW_MS } from './config';
import { officialForYouScore } from './forYou';
import type { UserInterests } from './types';

type Media = UserFeedItem['mediaList'][number];
type Signal = 'opened' | 'watched' | 'skipped' | 'liked' | 'unliked' | 'shared';
type Visit = { id: string; author: string; at: number; tags: string[]; liked?: boolean; shared?: boolean; attention?: number };
export type History = Visit[];

function tags(title: string) {
  return [...new Set((title.toLowerCase().match(/#[\p{L}\p{N}_]+/gu) || [])
    .map(t => t.slice(1, 33)))].slice(0, 8);
}

export function remember(history: History, author: string, media: Media, signal: Signal, now: number): History {
  const old = history.find(v => v.id === media.id);
  const visit: Visit = { ...old, id: media.id, author, at: now, tags: tags(media.title) };
  if (signal === 'liked' || signal === 'unliked') visit.liked = signal === 'liked';
  if (signal === 'shared') visit.shared = true;
  if (signal === 'watched') visit.attention = 2;
  if (signal === 'skipped' && !visit.attention) visit.attention = -2;
  return [visit, ...history.filter(v => v.id !== media.id)].slice(0, 150);
}

// This history is only a ranking hint. It cannot create views or XP.
export function loadHistory(userId: string): History {
  try {
    const rows = JSON.parse(localStorage.getItem('explore-v1:' + userId) || '[]');
    return rows.filter((v: Visit) => v && typeof v.id === 'string' && typeof v.author === 'string'
      && Array.isArray(v.tags) && v.at > Date.now() - 7 * 86400000).slice(0, 150);
  } catch { return []; }
}

export function rankExplore(items: UserFeedItem[], history: History, interests: UserInterests,
  now: number, viewer: string): UserFeedItem[] {
  const weights = new Map<string, number>();
  const seen = new Set<string>();
  for (const v of history) {
    if (now - v.at < FOR_YOU_SHOWN_WINDOW_MS) seen.add(v.id);
    const value = ((v.liked ? 5 : 0) + (v.shared ? 6 : 0) + Number(v.attention || 0))
      / (1 + Math.max(0, now - v.at) / 86400000);
    for (const k of ['@' + v.author, ...v.tags]) weights.set(k, (weights.get(k) || 0) + value);
  }
  const score = (item: UserFeedItem, m: Media) => {
    const hashtags = tags(m.title);
    const views = Math.max(0, m.views || 0);
    // Smooth small samples so one like on one view doesn't dominate the feed.
    const reactions = Math.min(views, m.likes + Math.min(views, m.commentsCount) * 0.5);
    const base = officialForYouScore({ ...m, authorId: item.userId, videoId: m.id,
      categoryId: m.categoryId || '', hashtags, views: views + 10, likes: reactions }, interests, now);
    const matches = hashtags.map(k => (weights.get(k) || 0) +
      (Object.hasOwn(interests.hashtagWeights, k) ? Number(interests.hashtagWeights[k]) || 0 : 0));
    const topic = matches.length ? Math.max(...matches) : 0;
    const personal = Math.tanh((topic + (weights.get('@' + item.userId) || 0)) / 8);
    return base.freshness + base.engagement + Math.min(FOR_YOU_SCORE_WEIGHTS.userMatch,
      base.affinity + personal * FOR_YOU_SCORE_WEIGHTS.userMatch) + Math.log2(1 + Math.min(views, 1024)) * 0.45;
  };
  const boosted = items.filter(i => (i.boostedUntil || 0) > now);
  const ranked = items.filter(i => !(Number(i.boostedUntil) > now) && i.mediaList.length).map(item => ({
    item, seen: item.mediaList.every(m => seen.has(m.id)) || item.userId === viewer,
    score: Math.max(...item.mediaList.map(m => score(item, m))),
  })).sort((a,b) => Number(a.seen) - Number(b.seen) || b.score - a.score ||
    b.item.mediaList[0].createdAt - a.item.mediaList[0].createdAt ||
    a.item.mediaList[0].id.localeCompare(b.item.mediaList[0].id));
  const result = [...boosted];
  while (ranked.length) {
    const last = result.at(-1)?.userId;
    const alternative = ranked.findIndex(r => r.seen === ranked[0].seen && r.item.userId !== last);
    result.push(ranked.splice(Math.max(0, alternative), 1)[0].item);
  }
  return result;
}

// Keep the current post and the swipe-back path while refreshing the unseen tail.
export function preservePosition(previous: UserFeedItem[], next: UserFeedItem[], currentId?: string) {
  const index = previous.findIndex(i => i.mediaList.some(m => m.id === currentId));
  if (index < 0) return next;
  const rest = [...next];
  const prefix: UserFeedItem[] = [];
  for (const item of previous.slice(0, index + 1)) {
    const i = rest.findIndex(r => r.mediaList.some(m => item.mediaList.some(old => old.id === m.id)));
    if (i >= 0) prefix.push(rest.splice(i, 1)[0]);
  }
  return [...prefix, ...rest];
}
