import type { AlertMode } from './alerts';
import {
  DEFAULT_PERIOD_MS,
  type TimerState,
  clampPeriodMs,
  createInitialTimerState,
} from './engine';
import {
  type SoundConfigMap,
  type SoundPresetId,
  sanitizeSoundConfigs,
  sanitizeSoundPresetId,
} from './soundSynth';
import type { ColorPresetId, DotAccentId, ThemeMode, VisualStyle } from './theme';
import { getLocalDateKey } from './time';

export type RecordType = 'auto' | 'manual_add' | 'manual_sub';

export interface Settings {
  periodMs: number;
  alertMode: AlertMode;
  soundVolume: number;
  notifySilent: boolean;
  soundPreset: SoundPresetId;
  soundConfigs: SoundConfigMap;
  themeMode: ThemeMode;
  visualStyle: VisualStyle;
  dotAccent: DotAccentId;
  colorPreset: ColorPresetId;
  customSeed: string;
  autoSave: boolean;
}

export interface CompletionRecord {
  id: string;
  timestamp: number;
  dateKey: string;
  type: RecordType;
  delta: 1 | -1;
  periodMs: number;
}

export interface DailyBucket {
  dateKey: string;
  autoCount: number;
  manualDelta: number;
  activeMs: number;
}

export interface AppDataState {
  timer: TimerState;
  settings: Settings;
  daily: Record<string, DailyBucket>;
  records: CompletionRecord[];
  updatedAt: number;
}

export interface BackupPayload {
  app: 'productivity-metronome';
  version: 1;
  exportedAt: number;
  settings: Settings;
  daily: Record<string, DailyBucket>;
  records: CompletionRecord[];
}

export const STORAGE_KEYS = {
  timer: 'pm_v1_timer',
  settings: 'pm_v1_settings',
  daily: 'pm_v1_daily',
  records: 'pm_v1_records',
  meta: 'pm_v1_meta',
} as const;

const IDB_NAME = 'ProductivityMetronomeDB';
const IDB_VERSION = 1;
const IDB_STORE_KV = 'kv';
const IDB_STORE_DAILY = 'daily';
const IDB_STORE_RECORDS = 'records';

const MAX_RECORDS = 5000;

export function createDefaultSettings(): Settings {
  return {
    periodMs: DEFAULT_PERIOD_MS,
    alertMode: 'silent',
    soundVolume: 0.45,
    notifySilent: true,
    soundPreset: 'chime',
    soundConfigs: {},
    themeMode: 'system',
    visualStyle: 'expressive',
    dotAccent: 'red',
    colorPreset: 'celadon',
    customSeed: '#78b99a',
    autoSave: true,
  };
}

export function createEmptyBucket(dateKey: string): DailyBucket {
  return { dateKey, autoCount: 0, manualDelta: 0, activeMs: 0 };
}

export function getBucketCount(bucket?: DailyBucket): number {
  if (!bucket) return 0;
  return Math.max(0, bucket.autoCount + bucket.manualDelta);
}

export function createRecordId(prefix: string, ts: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`;
}

function sanitizeSettings(raw: unknown): Settings {
  const def = createDefaultSettings();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<Settings>;
  const validModes: AlertMode[] = ['silent', 'notify', 'sound'];
  const validThemes: ThemeMode[] = ['system', 'light', 'dark'];
  const validStyles: VisualStyle[] = ['expressive', 'dotmatrix'];
  const validDotAccents: DotAccentId[] = ['red', 'mono'];
  const validPresets: ColorPresetId[] = [
    'celadon',
    'jade',
    'cobalt',
    'amber',
    'berry',
    'system',
    'custom',
  ];
  return {
    periodMs: typeof obj.periodMs === 'number' ? clampPeriodMs(obj.periodMs) : def.periodMs,
    alertMode: obj.alertMode && validModes.includes(obj.alertMode) ? obj.alertMode : def.alertMode,
    soundVolume:
      typeof obj.soundVolume === 'number' && Number.isFinite(obj.soundVolume)
        ? Math.max(0.05, Math.min(1, obj.soundVolume))
        : def.soundVolume,
    notifySilent: typeof obj.notifySilent === 'boolean' ? obj.notifySilent : def.notifySilent,
    soundPreset: sanitizeSoundPresetId(obj.soundPreset),
    soundConfigs: sanitizeSoundConfigs(obj.soundConfigs),
    themeMode: obj.themeMode && validThemes.includes(obj.themeMode) ? obj.themeMode : def.themeMode,
    visualStyle:
      obj.visualStyle && validStyles.includes(obj.visualStyle) ? obj.visualStyle : def.visualStyle,
    dotAccent:
      obj.dotAccent && validDotAccents.includes(obj.dotAccent) ? obj.dotAccent : def.dotAccent,
    colorPreset:
      obj.colorPreset && validPresets.includes(obj.colorPreset) ? obj.colorPreset : def.colorPreset,
    customSeed:
      typeof obj.customSeed === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.customSeed)
        ? obj.customSeed.toLowerCase()
        : def.customSeed,
    autoSave: typeof obj.autoSave === 'boolean' ? obj.autoSave : def.autoSave,
  };
}

function sanitizeTimer(raw: unknown, fallbackPeriodMs: number): TimerState {
  const def = createInitialTimerState(fallbackPeriodMs);
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<TimerState>;
  const status =
    obj.status === 'running' || obj.status === 'paused' || obj.status === 'idle'
      ? obj.status
      : 'idle';
  const periodMs = typeof obj.periodMs === 'number' ? clampPeriodMs(obj.periodMs) : fallbackPeriodMs;
  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const numOrZero = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;

  return {
    status: status === 'running' && numOrNull(obj.segmentStartEpochMs) === null ? 'idle' : status,
    periodMs,
    segmentStartEpochMs: numOrNull(obj.segmentStartEpochMs),
    segmentElapsedBeforeRunMs: numOrZero(obj.segmentElapsedBeforeRunMs),
    segmentCommittedRounds: Math.floor(numOrZero(obj.segmentCommittedRounds)),
    sessionPriorActiveMs: numOrZero(obj.sessionPriorActiveMs),
    sessionCompletedRounds: Math.floor(numOrZero(obj.sessionCompletedRounds)),
    lastHeartbeatEpochMs: numOrNull(obj.lastHeartbeatEpochMs),
    lastAccountedEpochMs: numOrNull(obj.lastAccountedEpochMs),
    updatedAt: numOrZero(obj.updatedAt),
  };
}

function sanitizeDaily(raw: unknown): Record<string, DailyBucket> {
  const out: Record<string, DailyBucket> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== 'object') continue;
    const b = value as Partial<DailyBucket>;
    out[key] = {
      dateKey: key,
      autoCount:
        typeof b.autoCount === 'number' && Number.isFinite(b.autoCount) && b.autoCount >= 0
          ? Math.floor(b.autoCount)
          : 0,
      manualDelta:
        typeof b.manualDelta === 'number' && Number.isFinite(b.manualDelta)
          ? Math.round(b.manualDelta)
          : 0,
      activeMs:
        typeof b.activeMs === 'number' && Number.isFinite(b.activeMs) && b.activeMs >= 0
          ? b.activeMs
          : 0,
    };
  }
  return out;
}

function sanitizeRecords(raw: unknown): CompletionRecord[] {
  if (!Array.isArray(raw)) return [];
  const validTypes: RecordType[] = ['auto', 'manual_add', 'manual_sub'];
  const out: CompletionRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<CompletionRecord>;
    if (typeof r.id !== 'string' || !r.id) continue;
    if (typeof r.timestamp !== 'number' || !Number.isFinite(r.timestamp)) continue;
    if (!r.type || !validTypes.includes(r.type)) continue;
    const delta: 1 | -1 = r.type === 'manual_sub' ? -1 : 1;
    const dateKey =
      typeof r.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dateKey)
        ? r.dateKey
        : getLocalDateKey(r.timestamp);
    out.push({
      id: r.id,
      timestamp: r.timestamp,
      dateKey,
      type: r.type,
      delta,
      periodMs: typeof r.periodMs === 'number' ? clampPeriodMs(r.periodMs) : DEFAULT_PERIOD_MS,
    });
  }
  out.sort((a, b) => b.timestamp - a.timestamp);
  return out.slice(0, MAX_RECORDS);
}

export function loadFromLocalStorage(): { data: AppDataState; storageAvailable: boolean } {
  try {
    const rawSettings = localStorage.getItem(STORAGE_KEYS.settings);
    const settings = sanitizeSettings(rawSettings ? JSON.parse(rawSettings) : null);

    const rawTimer = localStorage.getItem(STORAGE_KEYS.timer);
    const timer = sanitizeTimer(rawTimer ? JSON.parse(rawTimer) : null, settings.periodMs);

    const rawDaily = localStorage.getItem(STORAGE_KEYS.daily);
    const daily = sanitizeDaily(rawDaily ? JSON.parse(rawDaily) : null);

    const rawRecords = localStorage.getItem(STORAGE_KEYS.records);
    const records = sanitizeRecords(rawRecords ? JSON.parse(rawRecords) : null);

    const rawMeta = localStorage.getItem(STORAGE_KEYS.meta);
    const meta = rawMeta ? (JSON.parse(rawMeta) as { updatedAt?: number }) : {};
    const updatedAt =
      typeof meta.updatedAt === 'number' && Number.isFinite(meta.updatedAt) ? meta.updatedAt : 0;

    return {
      data: { timer, settings, daily, records, updatedAt },
      storageAvailable: true,
    };
  } catch {
    const settings = createDefaultSettings();
    return {
      data: {
        timer: createInitialTimerState(settings.periodMs),
        settings,
        daily: {},
        records: [],
        updatedAt: 0,
      },
      storageAvailable: false,
    };
  }
}

export function saveToLocalStorage(data: AppDataState): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(data.settings));
    localStorage.setItem(STORAGE_KEYS.timer, JSON.stringify(data.timer));
    localStorage.setItem(STORAGE_KEYS.daily, JSON.stringify(data.daily));
    localStorage.setItem(STORAGE_KEYS.records, JSON.stringify(data.records.slice(0, MAX_RECORDS)));
    localStorage.setItem(STORAGE_KEYS.meta, JSON.stringify({ updatedAt: data.updatedAt }));
    return true;
  } catch {
    return false;
  }
}

export function saveTimerSnapshotSync(timer: TimerState, updatedAt: number): boolean {
  try {
    const rawMeta = localStorage.getItem(STORAGE_KEYS.meta);
    if (rawMeta) {
      const existing = JSON.parse(rawMeta) as { updatedAt?: number };
      if (typeof existing.updatedAt === 'number' && existing.updatedAt > updatedAt) {
        return true;
      }
    }
    localStorage.setItem(STORAGE_KEYS.timer, JSON.stringify(timer));
    localStorage.setItem(STORAGE_KEYS.meta, JSON.stringify({ updatedAt }));
    return true;
  } catch {
    return false;
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_KV)) {
          db.createObjectStore(IDB_STORE_KV);
        }
        if (!db.objectStoreNames.contains(IDB_STORE_DAILY)) {
          db.createObjectStore(IDB_STORE_DAILY, { keyPath: 'dateKey' });
        }
        if (!db.objectStoreNames.contains(IDB_STORE_RECORDS)) {
          const store = db.createObjectStore(IDB_STORE_RECORDS, { keyPath: 'id' });
          store.createIndex('timestamp', 'timestamp', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
function getDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) dbPromise = openDatabase();
  return dbPromise;
}

export async function mirrorToIndexedDB(data: AppDataState): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([IDB_STORE_KV, IDB_STORE_DAILY, IDB_STORE_RECORDS], 'readwrite');
      const kv = tx.objectStore(IDB_STORE_KV);
      kv.put(data.settings, 'settings');
      kv.put(data.timer, 'timer');
      kv.put(data.updatedAt, 'updatedAt');

      const dailyStore = tx.objectStore(IDB_STORE_DAILY);
      dailyStore.clear();
      for (const bucket of Object.values(data.daily)) {
        dailyStore.put(bucket);
      }

      const recStore = tx.objectStore(IDB_STORE_RECORDS);
      recStore.clear();
      for (const rec of data.records.slice(0, MAX_RECORDS)) {
        recStore.put(rec);
      }

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadFromIndexedDB(): Promise<AppDataState | null> {
  const db = await getDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([IDB_STORE_KV, IDB_STORE_DAILY, IDB_STORE_RECORDS], 'readonly');
      const kv = tx.objectStore(IDB_STORE_KV);
      const settingsReq = kv.get('settings');
      const timerReq = kv.get('timer');
      const updatedReq = kv.get('updatedAt');
      const dailyReq = tx.objectStore(IDB_STORE_DAILY).getAll();
      const recordsReq = tx.objectStore(IDB_STORE_RECORDS).getAll();

      tx.oncomplete = () => {
        const updatedAt =
          typeof updatedReq.result === 'number' && Number.isFinite(updatedReq.result)
            ? updatedReq.result
            : 0;
        if (updatedAt === 0 && !settingsReq.result && !timerReq.result) {
          resolve(null);
          return;
        }
        const settings = sanitizeSettings(settingsReq.result);
        const timer = sanitizeTimer(timerReq.result, settings.periodMs);
        const dailyObj: Record<string, DailyBucket> = {};
        if (Array.isArray(dailyReq.result)) {
          for (const bucket of dailyReq.result as DailyBucket[]) {
            if (bucket?.dateKey) dailyObj[bucket.dateKey] = bucket;
          }
        }
        const records = sanitizeRecords(recordsReq.result);
        resolve({ timer, settings, daily: sanitizeDaily(dailyObj), records, updatedAt });
      };
      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function clearAllStorage(): Promise<void> {
  try {
    localStorage.removeItem(STORAGE_KEYS.daily);
    localStorage.removeItem(STORAGE_KEYS.records);
    localStorage.removeItem(STORAGE_KEYS.timer);
    localStorage.removeItem(STORAGE_KEYS.meta);
  } catch {
    // 忽略受限环境
  }
  const db = await getDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([IDB_STORE_KV, IDB_STORE_DAILY, IDB_STORE_RECORDS], 'readwrite');
      tx.objectStore(IDB_STORE_DAILY).clear();
      tx.objectStore(IDB_STORE_RECORDS).clear();
      tx.objectStore(IDB_STORE_KV).delete('timer');
      tx.objectStore(IDB_STORE_KV).delete('updatedAt');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function buildBackupPayload(data: AppDataState): BackupPayload {
  return {
    app: 'productivity-metronome',
    version: 1,
    exportedAt: Date.now(),
    settings: data.settings,
    daily: data.daily,
    records: data.records,
  };
}

export function parseAndApplyBackup(
  rawText: string,
  current: AppDataState,
  mode: 'merge' | 'replace'
): { ok: true; data: AppDataState; importedRecords: number; importedDays: number } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: '文件不是有效的 JSON 格式，请检查后重试。' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '备份文件内容格式不正确。' };
  }
  const obj = parsed as Partial<BackupPayload>;
  if (obj.app !== undefined && obj.app !== 'productivity-metronome') {
    return { ok: false, error: '此文件不是工作节拍器导出的备份文件。' };
  }
  if (obj.version !== undefined && obj.version !== 1) {
    return { ok: false, error: `不支持的备份版本（v${String(obj.version)}）。` };
  }

  const incomingSettings = obj.settings ? sanitizeSettings(obj.settings) : current.settings;
  const incomingDaily = sanitizeDaily(obj.daily);
  const incomingRecords = sanitizeRecords(obj.records);
  const now = Date.now();

  if (mode === 'replace') {
    return {
      ok: true,
      data: {
        ...current,
        settings: incomingSettings,
        daily: incomingDaily,
        records: incomingRecords,
        updatedAt: now,
      },
      importedRecords: incomingRecords.length,
      importedDays: Object.keys(incomingDaily).length,
    };
  }

  // merge 模式：按 id 去重记录，并合并各日桶（按更高计数/更长工时或增补新记录）
  const existingIds = new Set(current.records.map((r) => r.id));
  const mergedRecords = [...current.records];
  let newRecordCount = 0;
  for (const rec of incomingRecords) {
    if (!existingIds.has(rec.id)) {
      existingIds.add(rec.id);
      mergedRecords.push(rec);
      newRecordCount += 1;
    }
  }
  mergedRecords.sort((a, b) => b.timestamp - a.timestamp);

  const mergedDaily: Record<string, DailyBucket> = { ...current.daily };
  for (const [dateKey, inc] of Object.entries(incomingDaily)) {
    const cur = mergedDaily[dateKey];
    if (!cur) {
      mergedDaily[dateKey] = { ...inc };
    } else {
      mergedDaily[dateKey] = {
        dateKey,
        autoCount: Math.max(cur.autoCount, inc.autoCount),
        manualDelta:
          Math.abs(inc.manualDelta) > Math.abs(cur.manualDelta) ? inc.manualDelta : cur.manualDelta,
        activeMs: Math.max(cur.activeMs, inc.activeMs),
      };
    }
  }

  return {
    ok: true,
    data: {
      ...current,
      settings: incomingSettings,
      daily: mergedDaily,
      records: mergedRecords.slice(0, MAX_RECORDS),
      updatedAt: now,
    },
    importedRecords: newRecordCount,
    importedDays: Object.keys(incomingDaily).length,
  };
}
