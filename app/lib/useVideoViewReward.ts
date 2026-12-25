'use client';

import { useEffect, useRef } from 'react';
import { callSecureApi } from './secureFunctions';

type Watch = {
  session: Promise<string | null>;
  lastTime: number | null;
  lastAt: number;
  heartbeatAt: number;
  heartbeat: Promise<unknown>;
  intervals: [number, number][];
  submitted: boolean;
  playedSeconds: number;
};

export function useVideoViewReward(userId: string, videoId?: string, ownerId?: string) {
  const watch = useRef<Watch | null>(null);
  useEffect(() => {
    if (!videoId || !/^\d+$/.test(userId) || userId === ownerId) return;
    const session = callSecureApi<{ userId: string; videoId: string }, { sessionId: string }>(
      '/api/referrals?action=startReelRewardView', 'startReelRewardView', { userId, videoId },
    ).then(result => result.sessionId).catch(() => null);
    const state: Watch = {
      session, lastTime: null, lastAt: 0, heartbeatAt: Date.now(),
      heartbeat: Promise.resolve(), intervals: [], submitted: false, playedSeconds: 0,
    };
    watch.current = state;
    return () => {
      if (watch.current === state) watch.current = null;
      if (state.submitted || state.playedSeconds <= 0) return;
      state.submitted = true;
      // Finalize at the real exit so creator retention is not falsely truncated at 70%.
      void state.session.then(async sessionId => {
        if (!sessionId) return;
        await state.heartbeat;
        await callSecureApi('/api/referrals?action=completeReelRewardView', 'completeReelRewardView', {
          userId, sessionId, playedSeconds: state.playedSeconds,
        });
      }).catch(error => console.warn('[Video] reward session failed:', error));
    };
  }, [userId, videoId, ownerId]);

  return (video: HTMLVideoElement) => {
    const state = watch.current;
    if (!state || state.submitted) return;
    const now = Date.now();
    const current = video.currentTime;
    const last = state.lastTime;
    const elapsed = (now - state.lastAt) / 1000;
    state.lastTime = document.hidden || video.seeking ? null : current;
    state.lastAt = now;
    if (document.hidden || video.seeking || video.paused || last === null) return;
    const advance = current - last;
    // Ignore seek jumps, loops, hidden playback and repeated portions.
    if (advance <= 0 || advance > elapsed + 0.35 || elapsed > 2) return;
    state.intervals.push([last, current]);
    state.intervals.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const span of state.intervals) {
      const tail = merged.at(-1);
      if (tail && tail[1] >= span[0]) tail[1] = Math.max(tail[1], span[1]);
      else merged.push([...span]);
    }
    state.intervals = merged;
    state.playedSeconds = merged.reduce((sum, span) => sum + span[1] - span[0], 0);
    if (now - state.heartbeatAt >= 5_000) {
      state.heartbeatAt = now;
      state.heartbeat = state.session.then(sessionId => sessionId && callSecureApi(
        '/api/referrals?action=heartbeatReelRewardView', 'heartbeatReelRewardView', { userId, sessionId },
      )).catch(() => null);
    }
    return state.playedSeconds;
  };
}
