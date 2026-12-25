import { describe, expect, it, vi } from 'vitest';
import { dispatchRoundAlert, sendTestSystemNotification } from './alerts';
import {
  DEFAULT_PERIOD_MS,
  changePeriod,
  createInitialTimerState,
  getTimerSnapshot,
  pauseTimer,
  resetCurrentCycle,
  resumeTimer,
  startTimer,
  syncTimer,
} from './engine';
import {
  buildBackupPayload,
  createDefaultSettings,
  getBucketCount,
  parseAndApplyBackup,
} from './storage';
import { generateDotMatrixTokens } from './dotMatrixTheme';
import { formatCountdown, getLocalDateKey, splitRangeByLocalDay } from './time';

describe('MetronomeEngine zero-drift invariants', () => {
  it('completes round 1 automatically after default 120s and stays running into round 2', () => {
    const t0 = new Date(2026, 11, 25, 9, 0, 0, 0).getTime();
    let state = startTimer(createInitialTimerState(DEFAULT_PERIOD_MS), t0);

    // 119.5s 尚未完成
    const mid = syncTimer(state, t0 + 119_500);
    expect(mid.completedRounds).toHaveLength(0);
    expect(mid.state.status).toBe('running');
    expect(formatCountdown(getTimerSnapshot(mid.state, t0 + 119_500).remainingMs, DEFAULT_PERIOD_MS)).toBe('00:01');

    // 恰好 120s：自动完成第 1 轮并无缝进入第 2 轮（剩余 120s）
    const end = syncTimer(mid.state, t0 + 120_000);
    expect(end.completedRounds).toHaveLength(1);
    expect(end.completedRounds[0].roundNumber).toBe(1);
    expect(end.completedRounds[0].completedAt).toBe(t0 + 120_000);
    expect(end.state.status).toBe('running');
    expect(end.state.sessionCompletedRounds).toBe(1);

    const snap = getTimerSnapshot(end.state, t0 + 120_000);
    expect(snap.currentRound).toBe(2);
    expect(snap.remainingMs).toBe(120_000);
    expect(formatCountdown(snap.remainingMs, DEFAULT_PERIOD_MS)).toBe('02:00');
  });

  it('accumulates exactly 0ms drift over 100 consecutive jittered rounds', () => {
    const t0 = new Date(2026, 11, 25, 10, 0, 0, 0).getTime();
    let state = startTimer(createInitialTimerState(DEFAULT_PERIOD_MS), t0);
    let now = t0;
    const totalDuration = 100 * DEFAULT_PERIOD_MS; // 12,000,000 ms
    const allCompleted = [];

    // 模拟 250ms ~ 4800ms 不规则抖动间隔的后台/前台 tick
    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    while (now < t0 + totalDuration) {
      const jitter = Math.floor(250 + nextRand() * 4550);
      now = Math.min(t0 + totalDuration, now + jitter);
      const res = syncTimer(state, now);
      state = res.state;
      allCompleted.push(...res.completedRounds);
    }

    expect(allCompleted).toHaveLength(100);
    expect(state.sessionCompletedRounds).toBe(100);
    expect(state.status).toBe('running');
    // 第 100 轮时间戳必须严格等于 startEpoch + 100 * 120000，零漂移
    expect(allCompleted[99].completedAt).toBe(t0 + totalDuration);
    expect(allCompleted[0].completedAt).toBe(t0 + DEFAULT_PERIOD_MS);
    expect(getTimerSnapshot(state, now).remainingMs).toBe(DEFAULT_PERIOD_MS);
    expect(getTimerSnapshot(state, now).currentRound).toBe(101);
  });

  it('preserves exact phase across pause/resume and never emits phantom rounds on period change', () => {
    const t0 = new Date(2026, 11, 25, 12, 0, 0, 0).getTime();
    let state = startTimer(createInitialTimerState(120_000), t0);
    const p = pauseTimer(state, t0 + 45_000);
    expect(p.state.status).toBe('paused');
    expect(getTimerSnapshot(p.state, t0 + 999_000).remainingMs).toBe(75_000);

    state = resumeTimer(p.state, t0 + 100_000);
    const changed = changePeriod(state, 30_000, t0 + 110_000);
    expect(changed.completedRounds).toHaveLength(0);
    expect(changed.state.periodMs).toBe(30_000);
    expect(changed.state.segmentElapsedBeforeRunMs).toBe(0);
    expect(getTimerSnapshot(changed.state, t0 + 110_000).remainingMs).toBe(30_000);

    const reset = resetCurrentCycle(changed.state, t0 + 125_000);
    expect(reset.completedRounds).toHaveLength(0);
    expect(getTimerSnapshot(reset.state, t0 + 125_000).remainingMs).toBe(30_000);
  });

  it('splits active time accurately across local midnight boundaries', () => {
    const start = new Date(2026, 11, 24, 23, 55, 0, 0).getTime();
    const end = new Date(2026, 11, 25, 0, 10, 0, 0).getTime();
    const slices = splitRangeByLocalDay(start, end);
    expect(slices).toHaveLength(2);
    expect(slices[0]).toEqual({ dateKey: getLocalDateKey(start), durationMs: 5 * 60_000 });
    expect(slices[1]).toEqual({ dateKey: getLocalDateKey(end), durationMs: 10 * 60_000 });
  });

  it('does not inject phantom rounds after prolonged OS sleep and keeps timer running', () => {
    const t0 = new Date(2026, 11, 25, 8, 0, 0, 0).getTime();
    const state = startTimer(createInitialTimerState(120_000), t0);
    // 休眠 2 小时后唤醒
    const res = syncTimer(state, t0 + 2 * 3_600_000);
    expect(res.state.status).toBe('running');
    expect(res.completedRounds).toHaveLength(0);
    expect(res.sleepGap).not.toBeNull();
    expect(res.sleepGap?.skippedRounds).toBe(60);
    // 休眠前后当前周期相位保持不变
    expect(getTimerSnapshot(res.state, t0 + 2 * 3_600_000).remainingMs).toBe(120_000);
  });

  it('corrects backward NTP clock skew using performance.now delta', () => {
    const t0 = new Date(2026, 11, 25, 14, 0, 0, 0).getTime();
    const s0 = startTimer(createInitialTimerState(120_000), t0);
    const s1 = syncTimer(s0, t0 + 30_000, 1000, 0).state;
    // 系统时钟被向后校准 10 秒，但 monotonic performance.now 前进了 1 秒
    const s2 = syncTimer(s1, t0 + 20_000, 2000, 1000);
    expect(s2.clockSkewCorrected).toBe(true);
    expect(Math.round(getTimerSnapshot(s2.state, t0 + 20_000).remainingMs)).toBe(89_000);
  });
});

describe('AlertEngine silent guarantee & Storage backup', () => {
  it('never instantiates AudioContext in silent or notify mode', async () => {
    const audioSpy = vi.fn();
    vi.stubGlobal('AudioContext', audioSpy);
    const silentRes = await dispatchRoundAlert({
      mode: 'silent',
      soundVolume: 0.5,
      roundNumber: 1,
      todayCount: 1,
    });
    const notifyRes = await dispatchRoundAlert({
      mode: 'notify',
      soundVolume: 0.5,
      roundNumber: 2,
      todayCount: 2,
    });
    expect(silentRes.playedSound).toBe(false);
    expect(silentRes.sentSystemNotification).toBe(false);
    expect(notifyRes.playedSound).toBe(false);
    expect(audioSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('falls back to page Notification when service worker is inactive or throws', async () => {
    const audioSpy = vi.fn();
    const pageNotifSpy = vi.fn().mockImplementation(() => ({ close: vi.fn() }));
    Object.assign(pageNotifSpy, { permission: 'granted' });
    const getRegSpy = vi.fn().mockResolvedValueOnce({ active: null, showNotification: vi.fn() }).mockRejectedValueOnce(new Error('sw unavailable'));

    vi.stubGlobal('AudioContext', audioSpy);
    vi.stubGlobal('Notification', pageNotifSpy);
    vi.stubGlobal('window', { Notification: pageNotifSpy, setTimeout });
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: getRegSpy } });

    const res1 = await sendTestSystemNotification('测试1', '内容1');
    expect(res1.ok).toBe(true);
    expect(res1.via).toBe('page');
    expect(pageNotifSpy).toHaveBeenCalledTimes(1);

    const res2 = await sendTestSystemNotification('测试2', '内容2');
    expect(res2.ok).toBe(true);
    expect(res2.via).toBe('page');
    expect(pageNotifSpy).toHaveBeenCalledTimes(2);
    expect(audioSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('validates and merges/replaces JSON backups safely', () => {
    const base = {
      timer: createInitialTimerState(120_000),
      settings: createDefaultSettings(),
      daily: { '2026-12-25': { dateKey: '2026-12-25', autoCount: 3, manualDelta: 1, activeMs: 360_000 } },
      records: [
        { id: 'r1', timestamp: 1000, dateKey: '2026-12-25', type: 'auto' as const, delta: 1 as const, periodMs: 120_000 },
      ],
      updatedAt: 1000,
    };
    const payload = buildBackupPayload({
      ...base,
      daily: { '2026-12-24': { dateKey: '2026-12-24', autoCount: 5, manualDelta: 0, activeMs: 600_000 } },
      records: [
        { id: 'r2', timestamp: 2000, dateKey: '2026-12-24', type: 'auto', delta: 1, periodMs: 120_000 },
      ],
    });
    const merged = parseAndApplyBackup(JSON.stringify(payload), base, 'merge');
    expect(merged.ok).toBe(true);
    if (merged.ok) {
      expect(merged.data.records).toHaveLength(2);
      expect(getBucketCount(merged.data.daily['2026-12-25'])).toBe(4);
      expect(getBucketCount(merged.data.daily['2026-12-24'])).toBe(5);
    }
    expect(parseAndApplyBackup('{bad-json', base, 'merge').ok).toBe(false);
  });

  it('generates Nothing dot-matrix palettes and preserves visualStyle across backups', () => {
    const darkRed = generateDotMatrixTokens(true, 'red');
    expect(darkRed['--m3-surface']).toBe('#000000');
    expect(darkRed['--m3-primary']).toBe('#d71921');

    const lightRed = generateDotMatrixTokens(false, 'red');
    expect(lightRed['--m3-surface']).toBe('#f2f2ef');
    expect(lightRed['--m3-primary']).toBe('#d71921');

    const darkMono = generateDotMatrixTokens(true, 'mono');
    expect(darkMono['--m3-primary']).toBe('#f4f4f2');

    const base = {
      timer: createInitialTimerState(120_000),
      settings: {
        ...createDefaultSettings(),
        visualStyle: 'dotmatrix' as const,
        dotAccent: 'mono' as const,
      },
      daily: {},
      records: [],
      updatedAt: 1000,
    };
    const payload = buildBackupPayload(base);
    const restored = parseAndApplyBackup(JSON.stringify(payload), { ...base, settings: createDefaultSettings() }, 'replace');
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.data.settings.visualStyle).toBe('dotmatrix');
      expect(restored.data.settings.dotAccent).toBe('mono');
    }

    // Legacy backup without visualStyle/dotAccent falls back to defaults cleanly
    const legacyRaw = JSON.stringify({
      app: 'productivity-metronome',
      version: 1,
      settings: { periodMs: 120_000, alertMode: 'silent', themeMode: 'dark' },
      daily: {},
      records: [],
    });
    const legacyRestored = parseAndApplyBackup(legacyRaw, base, 'replace');
    expect(legacyRestored.ok).toBe(true);
    if (legacyRestored.ok) {
      expect(legacyRestored.data.settings.visualStyle).toBe('expressive');
      expect(legacyRestored.data.settings.dotAccent).toBe('red');
    }
  });
});
