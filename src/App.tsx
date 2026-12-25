import { useCallback, useEffect, useRef, useState } from 'react';
import { dispatchRoundAlert } from './core/alerts';
import {
  type CompletedRoundEvent,
  type SleepGapEvent,
  type TimerState,
  changePeriod,
  createInitialTimerState,
  finishSession,
  getTimerSnapshot,
  pauseTimer,
  resetCurrentCycle,
  startTimer,
  syncTimer,
} from './core/engine';
import { startHeartbeat } from './core/heartbeat';
import { usePwaInstall } from './core/pwa';
import { getEffectiveSoundParams } from './core/soundSynth';
import {
  type AppDataState,
  type CompletionRecord,
  type DailyBucket,
  STORAGE_KEYS,
  buildBackupPayload,
  clearAllStorage,
  createEmptyBucket,
  createRecordId,
  getBucketCount,
  loadFromIndexedDB,
  loadFromLocalStorage,
  mirrorToIndexedDB,
  parseAndApplyBackup,
  saveTimerSnapshotSync,
  saveToLocalStorage,
} from './core/storage';
import { applyDynamicTheme, getResolvedIsDark } from './core/theme';
import { formatCountdown, getLocalDateKey } from './core/time';
import { RecoveryBanner, type ToastItem, ToastRegion } from './components/FeedbackLayer';
import { NavShell, type NavTab } from './components/NavShell';
import { SettingsView } from './components/SettingsView';
import { StatsView } from './components/StatsView';
import { TimerView } from './components/TimerView';

function cloneDaily(daily: Record<string, DailyBucket>): Record<string, DailyBucket> {
  const out: Record<string, DailyBucket> = {};
  for (const [k, v] of Object.entries(daily)) {
    out[k] = { ...v };
  }
  return out;
}

function applyActiveSlicesToDaily(
  daily: Record<string, DailyBucket>,
  slices: Array<{ dateKey: string; durationMs: number }>
): boolean {
  if (slices.length === 0) return false;
  for (const slice of slices) {
    if (!daily[slice.dateKey]) daily[slice.dateKey] = createEmptyBucket(slice.dateKey);
    daily[slice.dateKey].activeMs += slice.durationMs;
  }
  return true;
}

function applyCompletedRounds(
  daily: Record<string, DailyBucket>,
  records: CompletionRecord[],
  rounds: CompletedRoundEvent[]
): CompletionRecord[] {
  if (rounds.length === 0) return records;
  const added: CompletionRecord[] = [];
  for (const ev of rounds) {
    if (!daily[ev.dateKey]) daily[ev.dateKey] = createEmptyBucket(ev.dateKey);
    daily[ev.dateKey].autoCount += 1;
    added.push({
      id: createRecordId('auto', Math.round(ev.completedAt)),
      timestamp: ev.completedAt,
      dateKey: ev.dateKey,
      type: 'auto',
      delta: 1,
      periodMs: ev.periodMs,
    });
  }
  added.reverse();
  return [...added, ...records].slice(0, 5000);
}

const initialBoot = loadFromLocalStorage();

export default function App() {
  const [data, setData] = useState<AppDataState>(initialBoot.data);
  const [storageAvailable, setStorageAvailable] = useState(initialBoot.storageAvailable);
  const [activeTab, setActiveTab] = useState<NavTab>('timer');
  const [pulseSeq, setPulseSeq] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [sleepGap, setSleepGap] = useState<SleepGapEvent | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const pwa = usePwaInstall();
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(
    initialBoot.data.updatedAt > 0 ? initialBoot.data.updatedAt : null
  );
  const [themeMeta, setThemeMeta] = useState(() => ({
    isDark: getResolvedIsDark(initialBoot.data.settings.themeMode),
    seed: initialBoot.data.settings.customSeed,
    systemAvailable: false,
  }));

  const dataRef = useRef<AppDataState>(data);
  const timerRef = useRef<TimerState>(data.timer);
  const lastPerfRef = useRef<number | null>(
    typeof performance !== 'undefined' ? performance.now() : null
  );
  const toastSeqRef = useRef(0);
  const idbTimerRef = useRef<number | null>(null);

  dataRef.current = data;
  timerRef.current = data.timer;

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (title: string, detail?: string, actionLabel?: string, onAction?: () => void) => {
      toastSeqRef.current += 1;
      const id = toastSeqRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, title, detail, actionLabel, onAction }]);
      window.setTimeout(() => dismissToast(id), actionLabel ? 6000 : 3200);
    },
    [dismissToast]
  );

  const persistData = useCallback((next: AppDataState, force: boolean = false) => {
    if (!force && !next.settings.autoSave) {
      setHasUnsavedChanges(true);
      return;
    }
    const ok = saveToLocalStorage(next);
    setStorageAvailable(ok);
    if (ok) {
      setLastSavedAt(next.updatedAt);
      setHasUnsavedChanges(false);
    }
    if (idbTimerRef.current !== null) {
      window.clearTimeout(idbTimerRef.current);
    }
    idbTimerRef.current = window.setTimeout(() => {
      void mirrorToIndexedDB(dataRef.current);
    }, 350);
  }, []);

  const commitData = useCallback(
    (next: AppDataState, forceSave: boolean = false) => {
      dataRef.current = next;
      timerRef.current = next.timer;
      setData(next);
      persistData(next, forceSave);
    },
    [persistData]
  );

  const undoCatchUp = useCallback(
    (addedIds: string[], countsByDate: Record<string, number>) => {
      const cur = dataRef.current;
      const idSet = new Set(addedIds);
      const nextDaily = cloneDaily(cur.daily);
      for (const [dateKey, count] of Object.entries(countsByDate)) {
        if (nextDaily[dateKey]) {
          nextDaily[dateKey].autoCount = Math.max(0, nextDaily[dateKey].autoCount - count);
        }
      }
      const nextRecords = cur.records.filter((r) => !idSet.has(r.id));
      const now = Date.now();
      commitData({ ...cur, daily: nextDaily, records: nextRecords, updatedAt: now });
      pushToast('已撤销后台补记');
    },
    [commitData, pushToast]
  );

  const runSync = useCallback(
    (nowMs: number = Date.now()) => {
      const cur = dataRef.current;
      if (cur.timer.status !== 'running') return;

      const perfNow = typeof performance !== 'undefined' ? performance.now() : undefined;
      const result = syncTimer(cur.timer, nowMs, perfNow, lastPerfRef.current);
      lastPerfRef.current = perfNow ?? null;

      if (result.sleepGap) {
        setSleepGap(result.sleepGap);
      }

      const hasNewRounds = result.completedRounds.length > 0;
      const hasSlices = result.activeSlices.length > 0;

      if (!hasNewRounds && !hasSlices && !result.sleepGap && !result.clockSkewCorrected) {
        return;
      }

      const nextDaily = cloneDaily(cur.daily);
      applyActiveSlicesToDaily(nextDaily, result.activeSlices);
      const nextRecords = hasNewRounds
        ? applyCompletedRounds(nextDaily, cur.records, result.completedRounds)
        : cur.records;

      const next: AppDataState = {
        ...cur,
        timer: result.state,
        daily: nextDaily,
        records: nextRecords,
        updatedAt: nowMs,
      };
      commitData(next);

      if (hasNewRounds) {
        const addedRecords = nextRecords.slice(0, result.completedRounds.length);
        const todayKey = getLocalDateKey(nowMs);
        const todayCount = getBucketCount(nextDaily[todayKey]);
        const lastRound = result.completedRounds[result.completedRounds.length - 1];

        setPulseSeq((s) => s + 1);

        void dispatchRoundAlert({
          mode: cur.settings.alertMode,
          soundVolume: cur.settings.soundVolume,
          notifySilent: cur.settings.notifySilent,
          soundPreset: cur.settings.soundPreset,
          soundConfig: getEffectiveSoundParams(cur.settings.soundPreset, cur.settings.soundConfigs),
          roundNumber: lastRound.roundNumber,
          todayCount,
          catchUpCount: result.completedRounds.length,
        }).then((outcome) => {
          if (cur.settings.alertMode === 'notify' && !outcome.sentSystemNotification) {
            pushToast('系统通知未送达', '请在提醒测试区检查权限和浏览器通知设置');
          }
        });

        if (result.completedRounds.length > 1) {
          const countsByDate: Record<string, number> = {};
          for (const ev of result.completedRounds) {
            countsByDate[ev.dateKey] = (countsByDate[ev.dateKey] ?? 0) + 1;
          }
          pushToast(
            result.completedRounds.length > 1 ? `已从后台补记 ${result.completedRounds.length} 轮` : `已完成第 ${lastRound.roundNumber} 轮`,
            result.completedRounds.length > 1
              ? `当前第 ${lastRound.roundNumber + 1} 轮 · 今日累计 ${todayCount} 份`
              : `今日累计 ${todayCount} 份 · 已自动进入下一轮`,
            '撤销补记', () =>
            undoCatchUp(
              addedRecords.map((r) => r.id),
              countsByDate
            )
          );
        } else {
          pushToast(`已完成第 ${lastRound.roundNumber} 轮`, `今日累计 ${todayCount} 份 · 已自动进入下一轮`);
        }
      }
    },
    [commitData, pushToast, undoCatchUp]
  );

  // 初始化时尝试从 IndexedDB 核对更新数据，并执行一次立即同步（恢复刷新期间经过的时间）
  useEffect(() => {
    let active = true;
    runSync(Date.now());
    void loadFromIndexedDB().then((idbData) => {
      if (!active || !idbData) return;
      if (idbData.updatedAt > dataRef.current.updatedAt) {
        dataRef.current = idbData;
        timerRef.current = idbData.timer;
        setData(idbData);
        saveToLocalStorage(idbData);
        runSync(Date.now());
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 动态应用 Material 3 Expressive 主题与系统深浅色监听
  useEffect(() => {
    const update = () => {
      const meta = applyDynamicTheme(
        data.settings.themeMode,
        data.settings.colorPreset,
        data.settings.customSeed,
        data.settings.visualStyle,
        data.settings.dotAccent
      );
      setThemeMeta(meta);
    };
    update();
    if (data.settings.themeMode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [
    data.settings.themeMode,
    data.settings.colorPreset,
    data.settings.customSeed,
    data.settings.visualStyle,
    data.settings.dotAccent,
  ]);

  // 后台心跳、可见性切换、关闭前同步持久化与多标签页同步
  useEffect(() => {
    const heartbeat = startHeartbeat(() => runSync(Date.now()), 1000);

    const onWake = () => {
      runSync(Date.now());
    };
    const onUnload = () => {
      const cur = dataRef.current;
      if (cur.settings.autoSave) {
        saveTimerSnapshotSync(cur.timer, cur.updatedAt);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEYS.meta && e.key !== STORAGE_KEYS.timer) return;
      const loaded = loadFromLocalStorage();
      if (loaded.data.updatedAt > dataRef.current.updatedAt) {
        dataRef.current = loaded.data;
        timerRef.current = loaded.data.timer;
        setData(loaded.data);
      }
    };

    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('storage', onStorage);

    return () => {
      heartbeat.stop();
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('storage', onStorage);
    };
  }, [runSync]);

  // 更新标签页标题（运行中显示实时倒计时和轮次）
  useEffect(() => {
    if (data.timer.status === 'idle') {
      document.title = '工作节拍器';
      return;
    }
    const updateTitle = () => {
      const snap = getTimerSnapshot(timerRef.current, Date.now());
      const prefix = data.timer.status === 'paused' ? '已暂停 · ' : '';
      document.title = `${prefix}${formatCountdown(snap.remainingMs, snap.periodMs)} · 第${snap.currentRound}轮 · 工作节拍器`;
    };
    updateTitle();
    if (data.timer.status !== 'running') return;
    const t = window.setInterval(updateTitle, 1000);
    return () => window.clearInterval(t);
  }, [data.timer.status, data.timer.periodMs, data.timer.sessionCompletedRounds]);

  // 主操作回调
  const handleStartOrToggle = useCallback(() => {
    const now = Date.now();
    const cur = dataRef.current;
    if (cur.timer.status === 'running') {
      const res = pauseTimer(cur.timer, now);
      const nextDaily = cloneDaily(cur.daily);
      applyActiveSlicesToDaily(nextDaily, res.activeSlices);
      const nextRecords = applyCompletedRounds(nextDaily, cur.records, res.completedRounds);
      commitData({ ...cur, timer: res.state, daily: nextDaily, records: nextRecords, updatedAt: now });
      pushToast('已暂停节拍');
    } else {
      lastPerfRef.current = typeof performance !== 'undefined' ? performance.now() : null;
      const nextTimer = startTimer(cur.timer, now);
      commitData({ ...cur, timer: nextTimer, updatedAt: now });
    }
  }, [commitData, pushToast]);

  const handleResetCycle = useCallback(() => {
    const now = Date.now();
    const cur = dataRef.current;
    const res = resetCurrentCycle(cur.timer, now);
    const nextDaily = cloneDaily(cur.daily);
    applyActiveSlicesToDaily(nextDaily, res.activeSlices);
    const nextRecords = applyCompletedRounds(nextDaily, cur.records, res.completedRounds);
    commitData({ ...cur, timer: res.state, daily: nextDaily, records: nextRecords, updatedAt: now });
    pushToast('已重置本轮倒计时');
  }, [commitData, pushToast]);

  const handleFinishSession = useCallback(() => {
    const now = Date.now();
    const cur = dataRef.current;
    const res = finishSession(cur.timer, now);
    const nextDaily = cloneDaily(cur.daily);
    applyActiveSlicesToDaily(nextDaily, res.activeSlices);
    const nextRecords = applyCompletedRounds(nextDaily, cur.records, res.completedRounds);
    commitData({ ...cur, timer: res.state, daily: nextDaily, records: nextRecords, updatedAt: now });
    setSleepGap(null);
    pushToast('已结束本次节拍', `本次自动完成 ${cur.timer.sessionCompletedRounds + res.completedRounds.length} 轮`);
  }, [commitData, pushToast]);

  const handleManualAdd = useCallback(() => {
    const now = Date.now();
    const cur = dataRef.current;
    const dateKey = getLocalDateKey(now);
    const nextDaily = cloneDaily(cur.daily);
    if (!nextDaily[dateKey]) nextDaily[dateKey] = createEmptyBucket(dateKey);
    nextDaily[dateKey].manualDelta += 1;
    const rec: CompletionRecord = {
      id: createRecordId('add', now),
      timestamp: now,
      dateKey,
      type: 'manual_add',
      delta: 1,
      periodMs: cur.settings.periodMs,
    };
    commitData({
      ...cur,
      daily: nextDaily,
      records: [rec, ...cur.records].slice(0, 5000),
      updatedAt: now,
    });
    pushToast('已手动记录 +1 份', `今日累计 ${getBucketCount(nextDaily[dateKey])} 份`);
  }, [commitData, pushToast]);

  const handleManualSub = useCallback(() => {
    const now = Date.now();
    const cur = dataRef.current;
    const dateKey = getLocalDateKey(now);
    const currentCount = getBucketCount(cur.daily[dateKey]);
    if (currentCount <= 0) return;
    const nextDaily = cloneDaily(cur.daily);
    if (!nextDaily[dateKey]) nextDaily[dateKey] = createEmptyBucket(dateKey);
    nextDaily[dateKey].manualDelta -= 1;
    const rec: CompletionRecord = {
      id: createRecordId('sub', now),
      timestamp: now,
      dateKey,
      type: 'manual_sub',
      delta: -1,
      periodMs: cur.settings.periodMs,
    };
    commitData({
      ...cur,
      daily: nextDaily,
      records: [rec, ...cur.records].slice(0, 5000),
      updatedAt: now,
    });
    pushToast('已修正完成数量 -1', `今日累计 ${getBucketCount(nextDaily[dateKey])} 份`);
  }, [commitData, pushToast]);

  const handleDeleteRecord = useCallback(
    (id: string) => {
      const cur = dataRef.current;
      const target = cur.records.find((r) => r.id === id);
      if (!target) return;
      const nextDaily = cloneDaily(cur.daily);
      const bucket = nextDaily[target.dateKey];
      if (bucket) {
        if (target.type === 'auto') {
          bucket.autoCount = Math.max(0, bucket.autoCount - 1);
        } else if (target.type === 'manual_add') {
          bucket.manualDelta -= 1;
        } else if (target.type === 'manual_sub') {
          bucket.manualDelta += 1;
        }
      }
      commitData({
        ...cur,
        daily: nextDaily,
        records: cur.records.filter((r) => r.id !== id),
        updatedAt: Date.now(),
      });
      pushToast('已删除该条记录');
    },
    [commitData, pushToast]
  );

  const handleChangePeriodMs = useCallback(
    (newMs: number) => {
      const now = Date.now();
      const cur = dataRef.current;
      const res = changePeriod(cur.timer, newMs, now);
      const nextDaily = cloneDaily(cur.daily);
      applyActiveSlicesToDaily(nextDaily, res.activeSlices);
      const nextRecords = applyCompletedRounds(nextDaily, cur.records, res.completedRounds);
      commitData({
        ...cur,
        timer: res.state,
        settings: { ...cur.settings, periodMs: res.state.periodMs },
        daily: nextDaily,
        records: nextRecords,
        updatedAt: now,
      });
    },
    [commitData]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<AppDataState['settings']>) => {
      const now = Date.now();
      const cur = dataRef.current;
      const nextSettings = { ...cur.settings, ...patch };
      const force = patch.autoSave === true;
      commitData({ ...cur, settings: nextSettings, updatedAt: now }, force);
    },
    [commitData]
  );

  const handleToggleTheme = useCallback(() => {
    handleUpdateSettings({ themeMode: themeMeta.isDark ? 'light' : 'dark' });
  }, [handleUpdateSettings, themeMeta.isDark]);

  const handleSaveNow = useCallback(() => {
    const next = { ...dataRef.current, updatedAt: Date.now() };
    commitData(next, true);
    pushToast('已保存当前数据');
  }, [commitData, pushToast]);

  const handleExportBackup = useCallback(() => {
    const payload = buildBackupPayload(dataRef.current);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `productivity-metronome-${getLocalDateKey(Date.now())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    pushToast('已导出 JSON 备份');
  }, [pushToast]);

  const handleImportBackup = useCallback(
    (rawText: string, mode: 'merge' | 'replace') => {
      const result = parseAndApplyBackup(rawText, dataRef.current, mode);
      if (!result.ok) {
        pushToast('导入失败', result.error);
        return;
      }
      const nextTimer =
        mode === 'replace'
          ? { ...result.data.timer, periodMs: result.data.settings.periodMs }
          : result.data.timer;
      commitData({ ...result.data, timer: nextTimer }, true);
      pushToast(
        mode === 'merge' ? '已合并导入备份' : '已覆盖导入备份',
        `${result.importedDays} 天数据 · ${result.importedRecords} 条记录`
      );
    },
    [commitData, pushToast]
  );

  const handleClearAllData = useCallback(() => {
    const cur = dataRef.current;
    const now = Date.now();
    const next: AppDataState = {
      timer: createInitialTimerState(cur.settings.periodMs),
      settings: cur.settings,
      daily: {},
      records: [],
      updatedAt: now,
    };
    setSleepGap(null);
    dataRef.current = next;
    timerRef.current = next.timer;
    setData(next);
    void clearAllStorage().then(() => {
      saveToLocalStorage(next);
      setLastSavedAt(now);
      setHasUnsavedChanges(false);
    });
    pushToast('已清空全部统计与历史记录');
  }, [pushToast]);

  const handleApplySleepCatchUp = useCallback(() => {
    if (!sleepGap) return;
    const cur = dataRef.current;
    const nextDaily = cloneDaily(cur.daily);
    const added: CompletionRecord[] = [];
    const step = sleepGap.periodMs;
    for (let i = 1; i <= sleepGap.skippedRounds; i += 1) {
      const ts = Math.min(sleepGap.gapEndMs, sleepGap.gapStartMs + i * step);
      const dk = getLocalDateKey(ts);
      if (!nextDaily[dk]) nextDaily[dk] = createEmptyBucket(dk);
      nextDaily[dk].autoCount += 1;
      added.push({
        id: createRecordId('catchup', Math.round(ts)),
        timestamp: ts,
        dateKey: dk,
        type: 'auto',
        delta: 1,
        periodMs: step,
      });
    }
    added.reverse();
    commitData({
      ...cur,
      daily: nextDaily,
      records: [...added, ...cur.records].slice(0, 5000),
      updatedAt: Date.now(),
    });
    pushToast(`已补记 ${sleepGap.skippedRounds} 轮`);
    setSleepGap(null);
  }, [sleepGap, commitData, pushToast]);

  // 键盘快捷键：Space 开始/暂停，+ 记录手动 +1
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space' && activeTab === 'timer') {
        e.preventDefault();
        handleStartOrToggle();
      } else if ((e.key === '+' || e.key === '=') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleManualAdd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, handleStartOrToggle, handleManualAdd]);

  const todayKey = getLocalDateKey(Date.now());
  const todayBucket = data.daily[todayKey];
  const todayCount = getBucketCount(todayBucket);
  const todayBaseActiveMs = todayBucket?.activeMs ?? 0;

  return (
    <>
      <ToastRegion toasts={toasts} onDismissToast={dismissToast} />
      <NavShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isDark={themeMeta.isDark}
        onToggleTheme={handleToggleTheme}
        isRunning={data.timer.status === 'running'}
        visualStyle={data.settings.visualStyle}
      >
        <RecoveryBanner
          sleepGap={sleepGap}
          onApplyCatchUp={handleApplySleepCatchUp}
          onDismiss={() => setSleepGap(null)}
        />

        {activeTab === 'timer' ? (
          <TimerView
            timerRef={timerRef}
            timerState={data.timer}
            alertMode={data.settings.alertMode}
            notifySilent={data.settings.notifySilent}
            soundPreset={data.settings.soundPreset}
            visualStyle={data.settings.visualStyle}
            todayCount={todayCount}
            todayBaseActiveMs={todayBaseActiveMs}
            pulseSeq={pulseSeq}
            isDark={themeMeta.isDark}
            onToggleTheme={handleToggleTheme}
            onStartOrToggle={handleStartOrToggle}
            onResetCycle={handleResetCycle}
            onFinishSession={handleFinishSession}
            onManualAdd={handleManualAdd}
            onManualSub={handleManualSub}
            onOpenSettings={() => setActiveTab('settings')}
          />
        ) : activeTab === 'stats' ? (
          <StatsView
            daily={data.daily}
            records={data.records}
            periodMs={data.settings.periodMs}
            visualStyle={data.settings.visualStyle}
            todayCount={todayCount}
            todayActiveMs={todayBaseActiveMs}
            onManualAdd={handleManualAdd}
            onManualSub={handleManualSub}
            onDeleteRecord={handleDeleteRecord}
          />
        ) : (
          <SettingsView
            settings={data.settings}
            systemAccentAvailable={themeMeta.systemAvailable}
            resolvedSeed={themeMeta.seed}
            storageAvailable={storageAvailable}
            hasUnsavedChanges={hasUnsavedChanges}
            lastSavedAt={lastSavedAt}
            pwa={pwa}
            onChangePeriodMs={handleChangePeriodMs}
            onUpdateSettings={handleUpdateSettings}
            onSaveNow={handleSaveNow}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onClearAllData={handleClearAllData}
            onNotifyToast={pushToast}
          />
        )}
      </NavShell>
    </>
  );
}
