import { useEffect, useRef } from 'react';
import type { AlertMode } from '../core/alerts';
import { type TimerState, getTimerSnapshot } from '../core/engine';
import { type SoundPresetId, getSoundPreset } from '../core/soundSynth';
import type { VisualStyle } from '../core/theme';
import { formatAvgDuration, formatCountdown, formatDurationCompact, formatPeriodLabel } from '../core/time';
import {
  DotMatrixCornerPattern,
  DotMatrixCountdown,
  DotMatrixDial,
  DotMatrixDigits,
  updateDotMatrixCountdown,
  updateDotMatrixDial,
} from './DotMatrix';
import {
  IconChevronRight,
  IconMinus,
  IconMoon,
  IconPause,
  IconPlay,
  IconPlus,
  IconReset,
  IconStop,
  IconSun,
} from './Icons';
import { ExpressiveClover, ExpressiveHalo } from './Shapes';

const RING_RADIUS = 138;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const ALERT_MODE_LABELS: Record<AlertMode, string> = {
  silent: '静默模式',
  notify: '通知模式',
  sound: '声音模式',
};

interface TimerViewProps {
  timerRef: React.MutableRefObject<TimerState>;
  timerState: TimerState;
  alertMode: AlertMode;
  notifySilent: boolean;
  soundPreset: SoundPresetId;
  visualStyle: VisualStyle;
  todayCount: number;
  todayBaseActiveMs: number;
  pulseSeq: number;
  isDark: boolean;
  onToggleTheme: () => void;
  onStartOrToggle: () => void;
  onResetCycle: () => void;
  onFinishSession: () => void;
  onManualAdd: () => void;
  onManualSub: () => void;
  onOpenSettings: () => void;
}

export function TimerView({
  timerRef,
  timerState,
  alertMode,
  notifySilent,
  soundPreset,
  visualStyle,
  todayCount,
  todayBaseActiveMs,
  pulseSeq,
  isDark,
  onToggleTheme,
  onStartOrToggle,
  onResetCycle,
  onFinishSession,
  onManualAdd,
  onManualSub,
  onOpenSettings,
}: TimerViewProps) {
  const progressCircleRef = useRef<SVGCircleElement | null>(null);
  const dotGroupRef = useRef<SVGGElement | null>(null);
  const dotDialRef = useRef<SVGSVGElement | null>(null);
  const dotCountdownRef = useRef<SVGSVGElement | null>(null);
  const lastDotTextRef = useRef<string>('');
  const lastDotUrgentRef = useRef<boolean>(false);
  const countdownTextRef = useRef<HTMLParagraphElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const activeTimeRef = useRef<HTMLParagraphElement | null>(null);
  const speedRef = useRef<HTMLParagraphElement | null>(null);
  const avgHintRef = useRef<HTMLParagraphElement | null>(null);

  const isDotMatrix = visualStyle === 'dotmatrix';
  const isLongFormat = timerState.periodMs >= 3_600_000;

  const todayCountRef = useRef(todayCount);
  const todayBaseActiveRef = useRef(todayBaseActiveMs);
  todayCountRef.current = todayCount;
  todayBaseActiveRef.current = todayBaseActiveMs;

  // 在 60fps 下直接操作 SVG 与数字节点 DOM，避免 React 每帧重渲染
  useEffect(() => {
    lastDotTextRef.current = '';
    const paint = () => {
      const state = timerRef.current;
      const now = Date.now();
      const snap = getTimerSnapshot(state, now);
      const urgent = state.status === 'running' && snap.remainingMs <= 10_000;
      const formatted = formatCountdown(snap.remainingMs, snap.periodMs);

      if (isDotMatrix) {
        updateDotMatrixDial(
          dotDialRef.current,
          snap.progressRemaining,
          urgent,
          state.status === 'running'
        );
        if (formatted !== lastDotTextRef.current || urgent !== lastDotUrgentRef.current) {
          updateDotMatrixCountdown(dotCountdownRef.current, formatted, urgent);
          lastDotTextRef.current = formatted;
          lastDotUrgentRef.current = urgent;
        }
      } else {
        if (progressCircleRef.current) {
          const dashOffset = RING_CIRCUMFERENCE * (1 - snap.progressRemaining);
          progressCircleRef.current.style.strokeDashoffset = dashOffset.toFixed(2);
          progressCircleRef.current.dataset.urgent = urgent ? 'true' : 'false';
        }

        if (dotGroupRef.current) {
          const angleDeg = snap.progressRemaining * 360 - 90;
          dotGroupRef.current.setAttribute('transform', `rotate(${angleDeg.toFixed(2)} 160 160)`);
          dotGroupRef.current.style.opacity = snap.progressRemaining > 0.015 ? '1' : '0';
        }
      }

      if (haloRef.current) {
        haloRef.current.dataset.urgent = urgent ? 'true' : 'false';
      }

      if (countdownTextRef.current) {
        countdownTextRef.current.textContent = formatted;
      }

      // 动态更新今日累计工时与效率指标，使页面始终鲜活
      const liveDelta =
        state.status === 'running' && state.lastAccountedEpochMs !== null
          ? Math.max(0, now - state.lastAccountedEpochMs)
          : 0;
      const totalTodayActive = todayBaseActiveRef.current + liveDelta;
      const count = todayCountRef.current;

      if (activeTimeRef.current) {
        activeTimeRef.current.textContent = formatDurationCompact(totalTodayActive);
      }
      if (speedRef.current) {
        if (count > 0 && totalTodayActive >= 10_000) {
          const perHour = count / (totalTodayActive / 3_600_000);
          speedRef.current.innerHTML = `${perHour.toFixed(1)}<span class="pm-mini-unit"> 份/时</span>`;
        } else {
          speedRef.current.textContent = '—';
        }
      }
      if (avgHintRef.current) {
        const avgMs = count > 0 && totalTodayActive > 0 ? totalTodayActive / count : null;
        avgHintRef.current.textContent =
          avgMs !== null ? `均 ${formatAvgDuration(avgMs)}/份` : `目标 ${(3_600_000 / snap.periodMs).toFixed(0)} 份/小时`;
      }
    };

    paint();
    if (timerState.status !== 'running') return;

    let rafId = 0;
    const loop = () => {
      paint();
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [timerRef, timerState, todayCount, todayBaseActiveMs, isDotMatrix, isLongFormat]);

  const snap = getTimerSnapshot(timerState, Date.now());
  const isRunning = timerState.status === 'running';
  const isPaused = timerState.status === 'paused';
  const isIdle = timerState.status === 'idle';
  const urgentNow = isRunning && snap.remainingMs <= 10_000;

  const statusText = isRunning
    ? `运行中 · 第 ${snap.currentRound} 轮`
    : isPaused
      ? `已暂停 · 第 ${snap.currentRound} 轮`
      : '准备就绪';

  const ctaLabel = isRunning ? '暂停' : isPaused ? '继续节拍' : '开始节拍';

  return (
    <section className="pm-view" aria-label="节拍计时">
      <div className="pm-home-header">
        <h1 className="pm-home-brand">工作节拍器</h1>
        <button
          type="button"
          className="pm-tonal-pill pm-mobile-theme-btn"
          style={{ padding: '0 12px', minHeight: '40px' }}
          onClick={onToggleTheme}
          aria-label={isDark ? '切换到浅色主题' : '切换到深色主题'}
        >
          {isDark ? <IconSun width={18} height={18} /> : <IconMoon width={18} height={18} />}
        </button>
      </div>

      <div className="pm-home-grid">
        <div className="pm-hero-stage">
          <div
            ref={haloRef}
            className="pm-dial-wrap"
            key={pulseSeq}
            data-pulse={pulseSeq > 0 ? 'true' : 'false'}
          >
            {isDotMatrix ? (
              <DotMatrixDial
                svgRef={dotDialRef}
                initialProgress={snap.progressRemaining}
                urgent={urgentNow}
                running={isRunning}
              />
            ) : (
              <>
                <ExpressiveHalo running={isRunning} urgent={urgentNow} />
                <svg className="pm-dial-svg" viewBox="0 0 320 320" role="img" aria-label="当前周期环形倒计时">
                  <circle className="pm-dial-track" cx="160" cy="160" r={RING_RADIUS} />
                  <circle
                    ref={progressCircleRef}
                    className="pm-dial-progress"
                    cx="160"
                    cy="160"
                    r={RING_RADIUS}
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={RING_CIRCUMFERENCE * (1 - snap.progressRemaining)}
                    transform="rotate(-90 160 160)"
                    data-urgent={urgentNow ? 'true' : 'false'}
                  />
                  <g ref={dotGroupRef} transform={`rotate(${(snap.progressRemaining * 360 - 90).toFixed(2)} 160 160)`}>
                    <circle
                      className="pm-dial-dot"
                      cx={160 + RING_RADIUS}
                      cy="160"
                      r="4"
                      data-urgent={urgentNow ? 'true' : 'false'}
                    />
                  </g>
                </svg>
              </>
            )}

            <div className="pm-dial-center">
              <div className="pm-status-chip" data-status={timerState.status}>
                <span className="pm-status-dot" />
                <span>{statusText}</span>
              </div>
              {isDotMatrix ? (
                <>
                  <DotMatrixCountdown
                    slotCount={isLongFormat ? 7 : 5}
                    initialText={formatCountdown(snap.remainingMs, snap.periodMs)}
                    urgent={urgentNow}
                    svgRef={dotCountdownRef}
                  />
                  <p ref={countdownTextRef} className="pm-countdown-text pm-sr-only tabular-nums">
                    {formatCountdown(snap.remainingMs, snap.periodMs)}
                  </p>
                </>
              ) : (
                <p ref={countdownTextRef} className="pm-countdown-text tabular-nums">
                  {formatCountdown(snap.remainingMs, snap.periodMs)}
                </p>
              )}
              <p className="pm-dial-meta tabular-nums">
                每轮 {formatPeriodLabel(snap.periodMs)} · 本次 {snap.sessionCompletedRounds} 轮
              </p>
            </div>
          </div>

          <div className="pm-controls">
            <button
              type="button"
              className="pm-primary-cta"
              data-running={isRunning ? 'true' : 'false'}
              onClick={onStartOrToggle}
            >
              {isRunning ? <IconPause /> : <IconPlay />}
              <span>{ctaLabel}</span>
            </button>

            <div className="pm-secondary-actions">
              <button
                type="button"
                className="pm-tonal-pill"
                disabled={isIdle}
                onClick={onResetCycle}
              >
                <IconReset />
                <span>重置本轮</span>
              </button>
              <button
                type="button"
                className="pm-tonal-pill"
                disabled={isIdle}
                onClick={onFinishSession}
              >
                <IconStop />
                <span>结束本次</span>
              </button>
            </div>
          </div>
        </div>

        <div className="pm-side-col">
          <div className="pm-count-tile">
            {isDotMatrix ? <DotMatrixCornerPattern /> : <ExpressiveClover />}
            <p className="pm-tile-label">今日完成数量</p>
            <div className="pm-count-figure">
              {isDotMatrix ? (
                <>
                  <DotMatrixDigits
                    value={String(todayCount)}
                    dotRadius={2.6}
                    pitch={7}
                    gap={5.2}
                    className="pm-dot-count-svg"
                  />
                  <span className="pm-count-value pm-sr-only tabular-nums">{todayCount}</span>
                </>
              ) : (
                <span className="pm-count-value tabular-nums">{todayCount}</span>
              )}
              <span className="pm-count-unit">份</span>
            </div>
            <div className="pm-count-actions">
              <button
                type="button"
                className="pm-count-sub-btn"
                disabled={todayCount <= 0}
                onClick={onManualSub}
                aria-label="手动减 1 修正"
              >
                <IconMinus />
                <span>-1</span>
              </button>
              <button type="button" className="pm-count-add-btn" onClick={onManualAdd}>
                <IconPlus />
                <span>+1 完成</span>
              </button>
            </div>
          </div>

          <div className="pm-mini-bento">
            <div className="pm-mini-tile pm-mini-tile-secondary">
              <p className="pm-tile-label">今日累计工时</p>
              <p ref={activeTimeRef} className="pm-mini-value tabular-nums">
                {formatDurationCompact(todayBaseActiveMs)}
              </p>
              <p className="pm-mini-hint">持续循环，自动记时</p>
            </div>
            <div className="pm-mini-tile pm-mini-tile-surface">
              <p className="pm-tile-label">当前工作速度</p>
              <p ref={speedRef} className="pm-mini-value tabular-nums">
                —
              </p>
              <p ref={avgHintRef} className="pm-mini-hint tabular-nums">
                目标 {(3_600_000 / snap.periodMs).toFixed(0)} 份/小时
              </p>
            </div>
          </div>

          <button type="button" className="pm-summary-pill" onClick={onOpenSettings}>
            <span>
              当前：
              {alertMode === 'sound'
                ? `声音（${getSoundPreset(soundPreset).name}）`
                : alertMode === 'notify'
                  ? `通知（${notifySilent ? '静音' : '带铃声'}）`
                  : ALERT_MODE_LABELS[alertMode]}{' '}
              · 每轮 {formatPeriodLabel(snap.periodMs)}
            </span>
            <IconChevronRight />
          </button>
        </div>
      </div>
    </section>
  );
}
