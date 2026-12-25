import { useMemo, useState } from 'react';
import { type CompletionRecord, type DailyBucket, getBucketCount } from '../core/storage';
import type { VisualStyle } from '../core/theme';
import {
  formatAvgDuration,
  formatClockTime,
  formatDurationCompact,
  formatPeriodLabel,
  getLastNDaysInfo,
  getLocalDateKey,
} from '../core/time';
import { DotMatrixDigits } from './DotMatrix';
import { IconTrash } from './Icons';

interface StatsViewProps {
  daily: Record<string, DailyBucket>;
  records: CompletionRecord[];
  periodMs: number;
  visualStyle: VisualStyle;
  todayCount: number;
  todayActiveMs: number;
  onManualAdd: () => void;
  onManualSub: () => void;
  onDeleteRecord: (id: string) => void;
}

type FilterRange = 'today' | '7d' | 'all';

const CHART_W = 640;
const CHART_H = 240;
const PAD_LEFT = 36;
const PAD_RIGHT = 20;
const PAD_TOP = 28;
const PAD_BOTTOM = 48;

function buildSmoothLinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function StatsView({
  daily,
  records,
  periodMs,
  visualStyle,
  todayCount,
  todayActiveMs,
  onManualAdd,
  onManualSub,
  onDeleteRecord,
}: StatsViewProps) {
  const [filter, setFilter] = useState<FilterRange>('today');
  const [selectedDayIdx, setSelectedDayIdx] = useState(6);
  const isDotMatrix = visualStyle === 'dotmatrix';

  const days = useMemo(() => {
    const infos = getLastNDaysInfo(7);
    return infos.map((info) => {
      const bucket = daily[info.dateKey];
      const count = info.isToday ? todayCount : getBucketCount(bucket);
      const activeMs = info.isToday ? todayActiveMs : bucket?.activeMs ?? 0;
      const speed = count > 0 && activeMs >= 10_000 ? count / (activeMs / 3_600_000) : null;
      return { ...info, count, activeMs, speed };
    });
  }, [daily, todayCount, todayActiveMs]);

  const totalAllTime = useMemo(() => {
    return Object.values(daily).reduce((sum, b) => sum + getBucketCount(b), 0);
  }, [daily]);

  const avgDurationMs = todayCount > 0 && todayActiveMs > 0 ? todayActiveMs / todayCount : null;
  const speedPerHour =
    todayCount > 0 && todayActiveMs >= 10_000 ? todayCount / (todayActiveMs / 3_600_000) : null;
  const targetSpeed = 3_600_000 / periodMs;

  const maxCount = Math.max(4, ...days.map((d) => d.count));
  const chartInnerW = CHART_W - PAD_LEFT - PAD_RIGHT;
  const chartInnerH = CHART_H - PAD_TOP - PAD_BOTTOM;
  const slotW = chartInnerW / days.length;
  const barW = Math.min(44, slotW * 0.56);
  const dotCols = 4;
  const dotRows = 14;
  const dotStepX = 10;
  const dotStepY = 9.5;
  const dotR = 2.75;
  const dotYBottom = PAD_TOP + chartInnerH - 5;
  const dotYTop = dotYBottom - (dotRows - 1) * dotStepY;

  const barGeometry = days.map((d, idx) => {
    const cx = PAD_LEFT + slotW * idx + slotW / 2;
    const ratio = d.count / maxCount;
    const h = d.count > 0 ? Math.max(8, ratio * chartInnerH) : 3;
    const y = PAD_TOP + chartInnerH - h;
    const litRows = d.count === 0 ? 0 : Math.max(1, Math.round(ratio * dotRows));
    const lineY = isDotMatrix
      ? litRows === 0
        ? dotYBottom
        : dotYBottom - (litRows - 1) * dotStepY - 7
      : PAD_TOP + chartInnerH - ratio * chartInnerH;
    return { ...d, cx, x: cx - barW / 2, y, h, lineY, litRows };
  });

  const trendPath = buildSmoothLinePath(barGeometry.map((b) => ({ x: b.cx, y: b.lineY })));
  const gridSteps = [0, 0.5, 1];
  const selectedDay = days[Math.min(days.length - 1, Math.max(0, selectedDayIdx))];

  const filteredRecords = useMemo(() => {
    const todayKey = getLocalDateKey(Date.now());
    const last7Keys = new Set(days.map((d) => d.dateKey));
    if (filter === 'today') return records.filter((r) => r.dateKey === todayKey);
    if (filter === '7d') return records.filter((r) => last7Keys.has(r.dateKey));
    return records;
  }, [records, filter, days]);

  return (
    <section className="pm-view" aria-label="工作统计">
      <div className="pm-page-header">
        <div>
          <h1 className="pm-page-title">工作统计</h1>
          <p className="pm-page-sub">数据仅保存在本机浏览器中</p>
        </div>
      </div>

      <div className="pm-stats-kpis">
        <div className="pm-kpi-card pm-kpi-primary">
          <div className="pm-kpi-row">
            <span className="pm-tile-label">今日工作量</span>
            <div className="pm-kpi-adjust">
              <button
                type="button"
                disabled={todayCount <= 0}
                onClick={onManualSub}
                aria-label="减少 1 份"
              >
                -1
              </button>
              <button type="button" onClick={onManualAdd} aria-label="增加 1 份">
                +1
              </button>
            </div>
          </div>
          <div className="pm-kpi-row">
            <span className="pm-kpi-number tabular-nums pm-kpi-figure-inline">
              {isDotMatrix ? (
                <>
                  <DotMatrixDigits
                    value={String(todayCount)}
                    dotRadius={2.4}
                    pitch={6.4}
                    gap={4.8}
                    className="pm-dot-kpi-svg"
                  />
                  <span className="pm-sr-only">{todayCount}</span>
                </>
              ) : (
                todayCount
              )}{' '}
              <span style={{ fontSize: '1.1rem' }}>份</span>
            </span>
            <span className="pm-mini-hint tabular-nums">工时 {formatDurationCompact(todayActiveMs)}</span>
          </div>
        </div>

        <div className="pm-kpi-card pm-kpi-secondary">
          <span className="pm-tile-label">每小时效率</span>
          <span className="pm-kpi-number tabular-nums pm-kpi-figure-inline">
            {isDotMatrix ? (
              <>
                <DotMatrixDigits
                  value={speedPerHour !== null ? speedPerHour.toFixed(1) : '—'}
                  dotRadius={2.2}
                  pitch={5.8}
                  gap={4.4}
                  className="pm-dot-kpi-svg pm-dot-kpi-svg-sm"
                />
                <span className="pm-sr-only">
                  {speedPerHour !== null ? speedPerHour.toFixed(1) : '—'}
                </span>
              </>
            ) : speedPerHour !== null ? (
              speedPerHour.toFixed(1)
            ) : (
              '—'
            )}
            {speedPerHour !== null ? <span style={{ fontSize: '0.95rem' }}> 份/时</span> : null}
          </span>
          <span className="pm-mini-hint tabular-nums">节拍目标 {targetSpeed.toFixed(1)} 份/小时</span>
        </div>

        <div className="pm-kpi-card pm-kpi-tertiary">
          <span className="pm-tile-label">平均完成耗时</span>
          <span className="pm-kpi-number tabular-nums" style={{ fontSize: 'clamp(1.7rem, 3.6vw, 2.3rem)' }}>
            {formatAvgDuration(avgDurationMs)}
          </span>
          <span className="pm-mini-hint tabular-nums">历史累计 {totalAllTime} 份</span>
        </div>
      </div>

      <div className="pm-card-surface">
        <div className="pm-card-head">
          <h2 className="pm-card-title">最近 7 天趋势</h2>
          <span className="pm-chart-detail tabular-nums">
            {selectedDay.fullLabel} · {selectedDay.count} 份 · {formatDurationCompact(selectedDay.activeMs)}
            {selectedDay.speed !== null ? ` · ${selectedDay.speed.toFixed(1)} 份/时` : ''}
          </span>
        </div>

        <svg className="pm-chart-svg" viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label="最近 7 天完成数量趋势图">
          {gridSteps.map((step) => {
            const y = isDotMatrix
              ? dotYBottom - (dotYBottom - dotYTop) * step
              : PAD_TOP + chartInnerH * (1 - step);
            const labelVal = Math.round(maxCount * step);
            return (
              <g key={step}>
                <line
                  x1={PAD_LEFT}
                  x2={CHART_W - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="var(--m3-outline-variant)"
                  strokeWidth="1"
                  strokeDasharray={step === 0 ? undefined : '4 5'}
                  opacity="0.6"
                />
                <text
                  x={PAD_LEFT - 10}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--m3-on-surface-variant)"
                >
                  {labelVal}
                </text>
              </g>
            );
          })}

          {barGeometry.map((bar, idx) => {
            const isSelected = idx === selectedDayIdx;
            const fill = bar.isToday
              ? 'var(--m3-primary)'
              : isSelected
                ? isDotMatrix
                  ? 'var(--m3-on-surface)'
                  : 'var(--m3-secondary)'
                : isDotMatrix
                  ? 'var(--m3-on-surface-variant)'
                  : 'var(--m3-primary-container)';

            const startX = bar.cx - ((dotCols - 1) * dotStepX) / 2;
            const labelY = isDotMatrix ? dotYTop - 25 : bar.y - 8;

            return (
              <g
                key={bar.dateKey}
                className="pm-chart-col-btn"
                tabIndex={0}
                role="button"
                aria-label={`${bar.fullLabel}，完成 ${bar.count} 份`}
                onClick={() => setSelectedDayIdx(idx)}
                onMouseEnter={() => setSelectedDayIdx(idx)}
                onFocus={() => setSelectedDayIdx(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedDayIdx(idx);
                  }
                }}
              >
                <rect
                  x={bar.cx - slotW / 2}
                  y={PAD_TOP - 8}
                  width={slotW}
                  height={chartInnerH + 48}
                  fill="transparent"
                />
                {isDotMatrix ? (
                  <g>
                    {Array.from({ length: dotRows }, (_, r) =>
                      Array.from({ length: dotCols }, (_, c) => {
                        const lit = r < bar.litRows;
                        return (
                          <circle
                            key={`${r}_${c}`}
                            cx={startX + c * dotStepX}
                            cy={dotYBottom - r * dotStepY}
                            r={dotR}
                            fill={lit ? fill : 'var(--m3-outline-variant)'}
                            opacity={lit ? 1 : 0.32}
                          />
                        );
                      })
                    )}
                  </g>
                ) : (
                  <rect
                    x={bar.x}
                    y={bar.y}
                    width={barW}
                    height={bar.h}
                    rx={Math.min(12, bar.h / 2)}
                    fill={fill}
                    style={{ transition: 'fill 180ms ease, height 280ms ease, y 280ms ease' }}
                  />
                )}
                <text
                  x={bar.cx}
                  y={labelY}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight={isSelected || bar.isToday ? '800' : '600'}
                  fill="var(--m3-on-surface)"
                >
                  {bar.count}
                </text>
                <text
                  x={bar.cx}
                  y={CHART_H - 22}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight={bar.isToday || isSelected ? '800' : '500'}
                  fill={bar.isToday ? 'var(--m3-primary)' : 'var(--m3-on-surface-variant)'}
                >
                  {bar.weekdayLabel}
                </text>
                <text
                  x={bar.cx}
                  y={CHART_H - 6}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="var(--m3-on-surface-variant)"
                  opacity="0.82"
                >
                  {bar.shortDate}
                </text>
              </g>
            );
          })}

          <path
            d={trendPath}
            fill="none"
            stroke={isDotMatrix ? 'var(--m3-primary)' : 'var(--m3-tertiary)'}
            strokeWidth={isDotMatrix ? '2' : '2.5'}
            strokeDasharray={isDotMatrix ? '3 5' : undefined}
            strokeLinecap="round"
            opacity="0.88"
            pointerEvents="none"
          />
          {barGeometry.map((bar, idx) => (
            <circle
              key={`dot_${bar.dateKey}`}
              cx={bar.cx}
              cy={bar.lineY}
              r={idx === selectedDayIdx ? 4.5 : 3}
              fill={isDotMatrix ? 'var(--m3-primary)' : 'var(--m3-tertiary)'}
              stroke="var(--m3-surface-low)"
              strokeWidth="2"
              pointerEvents="none"
            />
          ))}
        </svg>
      </div>

      <div className="pm-card-surface">
        <div className="pm-card-head">
          <h2 className="pm-card-title">历史完成记录</h2>
          <div className="pm-connected-group" role="group" aria-label="记录时间范围筛选">
            {(
              [
                ['today', '今日'],
                ['7d', '最近7天'],
                ['all', '全部'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="pm-connected-btn"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="pm-empty-state">暂无记录，完成一轮节拍或点击“+1 完成”后将在这里显示。</div>
        ) : (
          <div className="pm-record-list">
            {filteredRecords.slice(0, 120).map((rec) => {
              const badgeClass =
                rec.type === 'auto'
                  ? 'pm-badge-auto'
                  : rec.type === 'manual_add'
                    ? 'pm-badge-add'
                    : 'pm-badge-sub';
              const badgeText =
                rec.type === 'auto'
                  ? '自动计轮'
                  : rec.type === 'manual_add'
                    ? '手动 +1'
                    : '手动 -1';
              return (
                <div key={rec.id} className="pm-record-item">
                  <div className="pm-record-meta">
                    <span className={`pm-badge ${badgeClass}`}>{badgeText}</span>
                    <strong className="tabular-nums">{formatClockTime(rec.timestamp)}</strong>
                    <span className="pm-mini-hint tabular-nums">
                      {rec.dateKey} · 周期 {formatPeriodLabel(rec.periodMs)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="pm-icon-btn"
                    onClick={() => onDeleteRecord(rec.id)}
                    aria-label="删除此条记录"
                    title="删除此条记录"
                  >
                    <IconTrash />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
