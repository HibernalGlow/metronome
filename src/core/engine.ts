import { type DayRangeSlice, getLocalDateKey, splitRangeByLocalDay } from './time';

export type TimerStatus = 'idle' | 'running' | 'paused';

export const DEFAULT_PERIOD_MS = 120_000;
export const MIN_PERIOD_MS = 1_000;
export const MAX_PERIOD_MS = 10_800_000; // 180 分钟

export interface TimerState {
  status: TimerStatus;
  periodMs: number;
  segmentStartEpochMs: number | null;
  segmentElapsedBeforeRunMs: number;
  segmentCommittedRounds: number;
  sessionPriorActiveMs: number;
  sessionCompletedRounds: number;
  lastHeartbeatEpochMs: number | null;
  lastAccountedEpochMs: number | null;
  updatedAt: number;
}

export interface CompletedRoundEvent {
  roundNumber: number;
  completedAt: number;
  dateKey: string;
  periodMs: number;
}

export interface SleepGapEvent {
  gapMs: number;
  skippedRounds: number;
  gapStartMs: number;
  gapEndMs: number;
  periodMs: number;
}

export interface SyncResult {
  state: TimerState;
  completedRounds: CompletedRoundEvent[];
  activeSlices: DayRangeSlice[];
  sleepGap: SleepGapEvent | null;
  clockSkewCorrected: boolean;
}

export interface TimerSnapshot {
  status: TimerStatus;
  periodMs: number;
  segmentElapsedMs: number;
  elapsedInCycleMs: number;
  remainingMs: number;
  progressRemaining: number; // 1 -> 0
  currentRound: number;
  sessionCompletedRounds: number;
  sessionActiveMs: number;
}

export function clampPeriodMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_PERIOD_MS;
  return Math.max(MIN_PERIOD_MS, Math.min(MAX_PERIOD_MS, Math.round(ms)));
}

export function getSleepThresholdMs(periodMs: number): number {
  return Math.max(periodMs * 5, 15 * 60 * 1000);
}

export function createInitialTimerState(periodMs: number = DEFAULT_PERIOD_MS): TimerState {
  return {
    status: 'idle',
    periodMs: clampPeriodMs(periodMs),
    segmentStartEpochMs: null,
    segmentElapsedBeforeRunMs: 0,
    segmentCommittedRounds: 0,
    sessionPriorActiveMs: 0,
    sessionCompletedRounds: 0,
    lastHeartbeatEpochMs: null,
    lastAccountedEpochMs: null,
    updatedAt: 0,
  };
}

export function startTimer(state: TimerState, nowMs: number = Date.now()): TimerState {
  if (state.status === 'running') return state;
  if (state.status === 'paused') {
    return resumeTimer(state, nowMs);
  }
  return {
    ...state,
    status: 'running',
    segmentStartEpochMs: nowMs,
    segmentElapsedBeforeRunMs: 0,
    segmentCommittedRounds: 0,
    sessionPriorActiveMs: 0,
    sessionCompletedRounds: 0,
    lastHeartbeatEpochMs: nowMs,
    lastAccountedEpochMs: nowMs,
    updatedAt: nowMs,
  };
}

export function resumeTimer(state: TimerState, nowMs: number = Date.now()): TimerState {
  if (state.status === 'running') return state;
  if (state.status === 'idle') return startTimer(state, nowMs);
  return {
    ...state,
    status: 'running',
    segmentStartEpochMs: nowMs,
    lastHeartbeatEpochMs: nowMs,
    lastAccountedEpochMs: nowMs,
    updatedAt: nowMs,
  };
}

export function pauseTimer(state: TimerState, nowMs: number = Date.now()): SyncResult {
  if (state.status !== 'running') {
    return {
      state,
      completedRounds: [],
      activeSlices: [],
      sleepGap: null,
      clockSkewCorrected: false,
    };
  }
  const synced = syncTimer(state, nowMs);
  const segElapsed =
    synced.state.segmentElapsedBeforeRunMs +
    Math.max(0, nowMs - (synced.state.segmentStartEpochMs ?? nowMs));
  return {
    ...synced,
    state: {
      ...synced.state,
      status: 'paused',
      segmentStartEpochMs: null,
      segmentElapsedBeforeRunMs: segElapsed,
      lastHeartbeatEpochMs: nowMs,
      lastAccountedEpochMs: nowMs,
      updatedAt: nowMs,
    },
  };
}

export function resetCurrentCycle(state: TimerState, nowMs: number = Date.now()): SyncResult {
  if (state.status === 'idle') {
    return {
      state,
      completedRounds: [],
      activeSlices: [],
      sleepGap: null,
      clockSkewCorrected: false,
    };
  }

  let working = state;
  let completedRounds: CompletedRoundEvent[] = [];
  let activeSlices: DayRangeSlice[] = [];
  let sleepGap: SleepGapEvent | null = null;
  let clockSkewCorrected = false;

  if (state.status === 'running') {
    const synced = syncTimer(state, nowMs);
    working = synced.state;
    completedRounds = synced.completedRounds;
    activeSlices = synced.activeSlices;
    sleepGap = synced.sleepGap;
    clockSkewCorrected = synced.clockSkewCorrected;
  }

  const segElapsed =
    working.status === 'running'
      ? working.segmentElapsedBeforeRunMs +
        Math.max(0, nowMs - (working.segmentStartEpochMs ?? nowMs))
      : working.segmentElapsedBeforeRunMs;

  return {
    completedRounds,
    activeSlices,
    sleepGap,
    clockSkewCorrected,
    state: {
      ...working,
      segmentStartEpochMs: working.status === 'running' ? nowMs : null,
      segmentElapsedBeforeRunMs: 0,
      segmentCommittedRounds: 0,
      sessionPriorActiveMs: working.sessionPriorActiveMs + Math.max(0, segElapsed),
      lastHeartbeatEpochMs: nowMs,
      lastAccountedEpochMs: nowMs,
      updatedAt: nowMs,
    },
  };
}

export function finishSession(state: TimerState, nowMs: number = Date.now()): SyncResult {
  let completedRounds: CompletedRoundEvent[] = [];
  let activeSlices: DayRangeSlice[] = [];
  let sleepGap: SleepGapEvent | null = null;
  let clockSkewCorrected = false;

  if (state.status === 'running') {
    const synced = syncTimer(state, nowMs);
    completedRounds = synced.completedRounds;
    activeSlices = synced.activeSlices;
    sleepGap = synced.sleepGap;
    clockSkewCorrected = synced.clockSkewCorrected;
  }

  return {
    completedRounds,
    activeSlices,
    sleepGap,
    clockSkewCorrected,
    state: {
      ...createInitialTimerState(state.periodMs),
      updatedAt: nowMs,
    },
  };
}

/**
 * 在运行/暂停/空闲任意状态下更改周期时长。
 * 先结清旧周期已运行工时并归零 segmentElapsedBeforeRunMs / segmentCommittedRounds，
 * 避免新旧周期切换产生虚假完成轮次。
 */
export function changePeriod(
  state: TimerState,
  rawPeriodMs: number,
  nowMs: number = Date.now()
): SyncResult {
  const newPeriodMs = clampPeriodMs(rawPeriodMs);
  if (newPeriodMs === state.periodMs) {
    return {
      state,
      completedRounds: [],
      activeSlices: [],
      sleepGap: null,
      clockSkewCorrected: false,
    };
  }

  if (state.status === 'idle') {
    return {
      state: { ...state, periodMs: newPeriodMs, updatedAt: nowMs },
      completedRounds: [],
      activeSlices: [],
      sleepGap: null,
      clockSkewCorrected: false,
    };
  }

  let working = state;
  let completedRounds: CompletedRoundEvent[] = [];
  let activeSlices: DayRangeSlice[] = [];
  let sleepGap: SleepGapEvent | null = null;
  let clockSkewCorrected = false;

  if (state.status === 'running') {
    const synced = syncTimer(state, nowMs);
    working = synced.state;
    completedRounds = synced.completedRounds;
    activeSlices = synced.activeSlices;
    sleepGap = synced.sleepGap;
    clockSkewCorrected = synced.clockSkewCorrected;
  }

  const segElapsed =
    working.status === 'running'
      ? working.segmentElapsedBeforeRunMs +
        Math.max(0, nowMs - (working.segmentStartEpochMs ?? nowMs))
      : working.segmentElapsedBeforeRunMs;

  return {
    completedRounds,
    activeSlices,
    sleepGap,
    clockSkewCorrected,
    state: {
      ...working,
      periodMs: newPeriodMs,
      segmentStartEpochMs: working.status === 'running' ? nowMs : null,
      segmentElapsedBeforeRunMs: 0,
      segmentCommittedRounds: 0,
      sessionPriorActiveMs: working.sessionPriorActiveMs + Math.max(0, segElapsed),
      lastHeartbeatEpochMs: nowMs,
      lastAccountedEpochMs: nowMs,
      updatedAt: nowMs,
    },
  };
}

/**
 * 核心零漂移同步函数：
 * - 永远基于 segmentStartEpochMs 绝对时间戳计算累计轮次，绝不按 tick 递减或重置锚点。
 * - 连续运行 100、1,000 轮时累计误差严格为 0 ms。
 */
export function syncTimer(
  state: TimerState,
  nowMs: number = Date.now(),
  perfNowMs?: number,
  lastPerfMs?: number | null
): SyncResult {
  if (state.status !== 'running' || state.segmentStartEpochMs === null) {
    return {
      state,
      completedRounds: [],
      activeSlices: [],
      sleepGap: null,
      clockSkewCorrected: false,
    };
  }

  let segStart = state.segmentStartEpochMs;
  let lastHeartbeat = state.lastHeartbeatEpochMs ?? segStart;
  let lastAccounted = state.lastAccountedEpochMs ?? segStart;
  let clockSkewCorrected = false;

  // 防御系统时钟回拨（例如 NTP 校验向后调整 > 2 秒）
  if (nowMs < lastHeartbeat - 2000) {
    const perfDelta =
      perfNowMs !== undefined && lastPerfMs !== undefined && lastPerfMs !== null && perfNowMs >= lastPerfMs
        ? perfNowMs - lastPerfMs
        : 0;
    const expectedNow = lastHeartbeat + perfDelta;
    const shift = nowMs - expectedNow;
    segStart += shift;
    lastHeartbeat += shift;
    lastAccounted += shift;
    clockSkewCorrected = true;
  }

  const gapMs = Math.max(0, nowMs - lastHeartbeat);
  const sleepThresholdMs = getSleepThresholdMs(state.periodMs);

  // 长时间休眠或页面关闭后重新打开：保持计时继续运行且不自动注入虚假轮次，交给 UI 非阻断提示
  if (!clockSkewCorrected && gapMs > sleepThresholdMs) {
    const skippedRounds = Math.floor(gapMs / state.periodMs);
    return {
      state: {
        ...state,
        segmentStartEpochMs: segStart + gapMs,
        lastHeartbeatEpochMs: nowMs,
        lastAccountedEpochMs: nowMs,
        updatedAt: nowMs,
      },
      completedRounds: [],
      activeSlices: [],
      sleepGap:
        skippedRounds > 0
          ? {
              gapMs,
              skippedRounds,
              gapStartMs: lastHeartbeat,
              gapEndMs: nowMs,
              periodMs: state.periodMs,
            }
          : null,
      clockSkewCorrected: false,
    };
  }

  const effectiveNow = Math.max(nowMs, lastAccounted);
  const segmentElapsedMs = state.segmentElapsedBeforeRunMs + Math.max(0, effectiveNow - segStart);
  const targetRounds = Math.floor(segmentElapsedMs / state.periodMs);
  const deltaRounds = Math.max(0, targetRounds - state.segmentCommittedRounds);

  const completedRounds: CompletedRoundEvent[] = [];
  for (let i = 1; i <= deltaRounds; i += 1) {
    const k = state.segmentCommittedRounds + i;
    const completedAt = segStart + (k * state.periodMs - state.segmentElapsedBeforeRunMs);
    completedRounds.push({
      roundNumber: state.sessionCompletedRounds + i,
      completedAt,
      dateKey: getLocalDateKey(completedAt),
      periodMs: state.periodMs,
    });
  }

  const activeSlices = splitRangeByLocalDay(lastAccounted, effectiveNow);

  return {
    state: {
      ...state,
      segmentStartEpochMs: segStart,
      segmentCommittedRounds: targetRounds,
      sessionCompletedRounds: state.sessionCompletedRounds + deltaRounds,
      lastHeartbeatEpochMs: effectiveNow,
      lastAccountedEpochMs: effectiveNow,
      updatedAt: effectiveNow,
    },
    completedRounds,
    activeSlices,
    sleepGap: null,
    clockSkewCorrected,
  };
}

export function getTimerSnapshot(state: TimerState, nowMs: number = Date.now()): TimerSnapshot {
  const periodMs = state.periodMs;
  if (state.status === 'idle') {
    return {
      status: 'idle',
      periodMs,
      segmentElapsedMs: 0,
      elapsedInCycleMs: 0,
      remainingMs: periodMs,
      progressRemaining: 1,
      currentRound: 1,
      sessionCompletedRounds: 0,
      sessionActiveMs: 0,
    };
  }

  const rawSegElapsed =
    state.status === 'running' && state.segmentStartEpochMs !== null
      ? state.segmentElapsedBeforeRunMs + Math.max(0, nowMs - state.segmentStartEpochMs)
      : state.segmentElapsedBeforeRunMs;

  const elapsedInCycleMs = rawSegElapsed % periodMs;
  const remainingMs = periodMs - elapsedInCycleMs;
  const progressRemaining = Math.max(0, Math.min(1, remainingMs / periodMs));

  // 当 running 且恰好越过周期边界尚未 sync 时，快照也提前反映轮次以免界面闪烁
  const liveRounds =
    state.status === 'running'
      ? Math.max(state.segmentCommittedRounds, Math.floor(rawSegElapsed / periodMs))
      : state.segmentCommittedRounds;
  const extraRounds = liveRounds - state.segmentCommittedRounds;
  const totalCompleted = state.sessionCompletedRounds + extraRounds;

  return {
    status: state.status,
    periodMs,
    segmentElapsedMs: rawSegElapsed,
    elapsedInCycleMs,
    remainingMs,
    progressRemaining,
    currentRound: totalCompleted + 1,
    sessionCompletedRounds: totalCompleted,
    sessionActiveMs: state.sessionPriorActiveMs + Math.max(0, rawSegElapsed),
  };
}
