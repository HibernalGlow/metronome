export interface DayRangeSlice {
  dateKey: string;
  durationMs: number;
}

export interface DayLabelInfo {
  dateKey: string;
  shortDate: string;
  weekdayLabel: string;
  fullLabel: string;
  isToday: boolean;
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * 构建本地时区的 YYYY-MM-DD 日期键，绝不使用 UTC 的 toISOString().slice(0, 10)。
 */
export function getLocalDateKey(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * 解析 YYYY-MM-DD 为本地零点 Date 对象。
 */
export function parseLocalDateKey(dateKey: string): Date {
  const parts = dateKey.split('-').map((p) => Number.parseInt(p, 10));
  const y = parts[0] || 1970;
  const m = (parts[1] || 1) - 1;
  const d = parts[2] || 1;
  return new Date(y, m, d, 0, 0, 0, 0);
}

/**
 * 将 [startMs, endMs] 区间按本地午夜边界拆分，确保跨天时各日工时统计准确。
 */
export function splitRangeByLocalDay(startMs: number, endMs: number): DayRangeSlice[] {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }
  const slices: DayRangeSlice[] = [];
  let cursor = startMs;

  // 防御极端异常区间导致过多迭代
  const maxDays = 400;
  let guard = 0;

  while (cursor < endMs && guard < maxDays) {
    guard += 1;
    const d = new Date(cursor);
    const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
    const sliceEnd = Math.min(endMs, nextMidnight);
    const durationMs = sliceEnd - cursor;
    if (durationMs > 0) {
      slices.push({
        dateKey: getLocalDateKey(cursor),
        durationMs,
      });
    }
    if (sliceEnd <= cursor) break;
    cursor = sliceEnd;
  }

  return slices;
}

/**
 * 格式化主倒计时显示：ceil 向上取整至整秒，120s 初始显示 02:00，末秒显示 00:01。
 */
export function formatCountdown(remainingMs: number, periodMs: number): string {
  const maxSec = Math.max(1, Math.ceil(periodMs / 1000));
  const sec = Math.max(0, Math.min(maxSec, Math.ceil(remainingMs / 1000)));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return `${hours}:${pad2(mins)}:${pad2(remSec)}`;
  }
  return `${pad2(mins)}:${pad2(remSec)}`;
}

/**
 * 格式化周期长度或耗时为简体中文可读文案。
 */
export function formatPeriodLabel(periodMs: number): string {
  const totalSec = Math.max(1, Math.round(periodMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    if (mins === 0 && secs === 0) return `${hours}小时`;
    if (secs === 0) return `${hours}小时${mins}分`;
    return `${hours}小时${mins}分${pad2(secs)}秒`;
  }
  if (mins > 0) {
    if (secs === 0) return `${mins}分钟`;
    return `${mins}分${pad2(secs)}秒`;
  }
  return `${secs}秒`;
}

export function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0分钟';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}小时${mins}分` : `${hours}小时`;
  }
  if (mins > 0) {
    return `${mins}分${pad2(secs)}秒`;
  }
  return `${secs}秒`;
}

export function formatAvgDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '—';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}小时${m}分`;
  }
  if (mins > 0) {
    return `${mins}分${pad2(secs)}秒`;
  }
  return `${secs}秒`;
}

export function formatClockTime(epochMs: number): string {
  const d = new Date(epochMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function getLastNDaysInfo(count: number, nowMs: number = Date.now()): DayLabelInfo[] {
  const now = new Date(nowMs);
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayKey = getLocalDateKey(todayMidnight.getTime());
  const result: DayLabelInfo[] = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const d = new Date(
      todayMidnight.getFullYear(),
      todayMidnight.getMonth(),
      todayMidnight.getDate() - offset,
      0,
      0,
      0,
      0
    );
    const dateKey = getLocalDateKey(d.getTime());
    const isToday = dateKey === todayKey;
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const weekday = WEEKDAYS_ZH[d.getDay()];
    result.push({
      dateKey,
      shortDate: `${month}/${day}`,
      weekdayLabel: isToday ? '今日' : weekday,
      fullLabel: isToday ? `${month}月${day}日（今日）` : `${month}月${day}日 ${weekday}`,
      isToday,
    });
  }

  return result;
}
