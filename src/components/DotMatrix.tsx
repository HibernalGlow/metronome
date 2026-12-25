import { memo, useMemo } from 'react';
import type { RefObject } from 'react';

const ROWS = 7;

/**
 * 5x7 圆形点阵字体定义（仿 Nothing OS NDot 像素矩阵风格，纯 SVG 零外部依赖）。
 * 冒号为 3x7，小数点为 2x7，其余字符为 5x7。
 */
const DOT_GLYPHS: Record<string, readonly string[]> = {
  '0': [
    '01110',
    '10001',
    '10011',
    '10101',
    '11001',
    '10001',
    '01110',
  ],
  '1': [
    '00100',
    '01100',
    '00100',
    '00100',
    '00100',
    '00100',
    '01110',
  ],
  '2': [
    '01110',
    '10001',
    '00001',
    '00110',
    '01000',
    '10000',
    '11111',
  ],
  '3': [
    '11110',
    '00001',
    '00001',
    '01110',
    '00001',
    '00001',
    '11110',
  ],
  '4': [
    '00010',
    '00110',
    '01010',
    '10010',
    '11111',
    '00010',
    '00010',
  ],
  '5': [
    '11111',
    '10000',
    '11110',
    '00001',
    '00001',
    '10001',
    '01110',
  ],
  '6': [
    '01110',
    '10000',
    '10000',
    '11110',
    '10001',
    '10001',
    '01110',
  ],
  '7': [
    '11111',
    '00001',
    '00010',
    '00100',
    '01000',
    '01000',
    '01000',
  ],
  '8': [
    '01110',
    '10001',
    '10001',
    '01110',
    '10001',
    '10001',
    '01110',
  ],
  '9': [
    '01110',
    '10001',
    '10001',
    '01111',
    '00001',
    '00001',
    '01110',
  ],
  ':': [
    '000',
    '010',
    '010',
    '000',
    '010',
    '010',
    '000',
  ],
  '.': [
    '00',
    '00',
    '00',
    '00',
    '00',
    '10',
    '10',
  ],
  '-': [
    '00000',
    '00000',
    '00000',
    '11111',
    '00000',
    '00000',
    '00000',
  ],
  '—': [
    '00000',
    '00000',
    '00000',
    '11111',
    '00000',
    '00000',
    '00000',
  ],
  '+': [
    '00000',
    '00100',
    '00100',
    '11111',
    '00100',
    '00100',
    '00000',
  ],
  ' ': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
  ],
};

function getGlyph(ch: string): readonly string[] {
  return DOT_GLYPHS[ch] ?? DOT_GLYPHS[' '];
}

function getCountdownSlotSpec(slotCount: number): Array<{ isColon: boolean; cols: number }> {
  const specs: Array<{ isColon: boolean; cols: number }> = [];
  for (let i = 0; i < slotCount; i += 1) {
    const isColon = i === slotCount - 3 || (slotCount === 7 && i === 1);
    specs.push({ isColon, cols: isColon ? 3 : 5 });
  }
  return specs;
}

function alignCountdownText(text: string, slotCount: number): string {
  if (text.length === slotCount) return text;
  if (text.length > slotCount) return text.slice(-slotCount);
  return text.padStart(slotCount, '0');
}

interface DotMatrixCountdownProps {
  slotCount: number;
  initialText: string;
  urgent: boolean;
  svgRef: RefObject<SVGSVGElement | null>;
}

/**
 * 预挂载所有点阵圆形节点，供 60fps 计时循环直接通过 data-on 原位更新，避免 React 重渲染。
 */
export const DotMatrixCountdown = memo(function DotMatrixCountdown({
  slotCount,
  initialText,
  urgent,
  svgRef,
}: DotMatrixCountdownProps) {
  const pitch = 7.4;
  const dotRadius = 2.75;
  const slotGap = 5.4;

  const { circles, width, height } = useMemo(() => {
    const specs = getCountdownSlotSpec(slotCount);
    const aligned = alignCountdownText(initialText, slotCount);
    const items: Array<{
      key: string;
      cx: number;
      cy: number;
      slot: number;
      r: number;
      c: number;
      isColon: boolean;
      on: '0' | '1';
    }> = [];

    let xCursor = dotRadius + 1;
    for (let s = 0; s < specs.length; s += 1) {
      const spec = specs[s];
      const glyph = getGlyph(aligned[s] ?? ' ');
      for (let r = 0; r < ROWS; r += 1) {
        const rowStr = glyph[r] ?? '';
        for (let c = 0; c < spec.cols; c += 1) {
          const on = rowStr[c] === '1' ? '1' : '0';
          items.push({
            key: `${s}_${r}_${c}`,
            cx: xCursor + c * pitch,
            cy: dotRadius + 1 + r * pitch,
            slot: s,
            r,
            c,
            isColon: spec.isColon,
            on,
          });
        }
      }
      xCursor += (spec.cols - 1) * pitch + dotRadius * 2 + (s < specs.length - 1 ? slotGap : 0);
    }

    return {
      circles: items,
      width: xCursor + 1,
      height: (ROWS - 1) * pitch + dotRadius * 2 + 2,
    };
    // 仅在 slotCount 变化时重建 SVG 节点，文本变化由 updateDotMatrixCountdown 原位更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotCount]);

  return (
    <svg
      ref={svgRef}
      className="pm-dot-countdown"
      viewBox={`0 0 ${width.toFixed(1)} ${height.toFixed(1)}`}
      data-slot-count={slotCount}
      data-urgent={urgent ? 'true' : 'false'}
      aria-hidden="true"
    >
      {circles.map((dot) => (
        <circle
          key={dot.key}
          className="pm-dot-cell"
          cx={dot.cx.toFixed(2)}
          cy={dot.cy.toFixed(2)}
          r={dotRadius}
          data-slot={dot.slot}
          data-r={dot.r}
          data-c={dot.c}
          data-colon={dot.isColon ? '1' : '0'}
          data-on={dot.on}
        />
      ))}
    </svg>
  );
});

export function updateDotMatrixCountdown(
  svg: SVGSVGElement | null,
  text: string,
  urgent: boolean
): void {
  if (!svg) return;
  const slotCount = Number.parseInt(svg.dataset.slotCount ?? '5', 10) || 5;
  const aligned = alignCountdownText(text, slotCount);
  svg.dataset.urgent = urgent ? 'true' : 'false';

  const dots = svg.querySelectorAll<SVGCircleElement>('circle.pm-dot-cell');
  for (let i = 0; i < dots.length; i += 1) {
    const el = dots[i];
    const s = Number.parseInt(el.dataset.slot ?? '0', 10);
    const r = Number.parseInt(el.dataset.r ?? '0', 10);
    const c = Number.parseInt(el.dataset.c ?? '0', 10);
    const ch = aligned[s] ?? ' ';
    const glyph = getGlyph(ch);
    const nextOn = glyph[r]?.[c] === '1' ? '1' : '0';
    if (el.dataset.on !== nextOn) {
      el.dataset.on = nextOn;
    }
  }
}

interface DotMatrixDigitsProps {
  value: string;
  dotRadius?: number;
  pitch?: number;
  gap?: number;
  className?: string;
  showGhost?: boolean;
}

/**
 * 静态/响应式点阵数字（用于今日完成数、KPI 指标）。
 */
export function DotMatrixDigits({
  value,
  dotRadius = 2.6,
  pitch = 7,
  gap = 5.2,
  className = '',
  showGhost = true,
}: DotMatrixDigitsProps) {
  const { circles, width, height } = useMemo(() => {
    const chars = Array.from(value);
    const items: Array<{ key: string; cx: number; cy: number; on: boolean }> = [];
    let xCursor = dotRadius + 1;

    chars.forEach((ch, s) => {
      const glyph = getGlyph(ch);
      const cols = glyph[0]?.length ?? 5;
      for (let r = 0; r < ROWS; r += 1) {
        const rowStr = glyph[r] ?? '';
        for (let c = 0; c < cols; c += 1) {
          const on = rowStr[c] === '1';
          if (!on && !showGhost) continue;
          items.push({
            key: `${s}_${r}_${c}`,
            cx: xCursor + c * pitch,
            cy: dotRadius + 1 + r * pitch,
            on,
          });
        }
      }
      xCursor += (cols - 1) * pitch + dotRadius * 2 + (s < chars.length - 1 ? gap : 0);
    });

    return {
      circles: items,
      width: Math.max(12, xCursor + 1),
      height: (ROWS - 1) * pitch + dotRadius * 2 + 2,
    };
  }, [value, dotRadius, pitch, gap, showGhost]);

  return (
    <svg
      className={className}
      viewBox={`0 0 ${width.toFixed(1)} ${height.toFixed(1)}`}
      aria-hidden="true"
    >
      {circles.map((dot) => (
        <circle
          key={dot.key}
          className="pm-dot-cell"
          cx={dot.cx.toFixed(2)}
          cy={dot.cy.toFixed(2)}
          r={dotRadius}
          data-on={dot.on ? '1' : '0'}
        />
      ))}
    </svg>
  );
}

const DIAL_TICKS = Array.from({ length: 60 }, (_, i) => {
  const angleRad = ((i * 6 - 90) * Math.PI) / 180;
  const radius = 142;
  return {
    index: i,
    cx: 160 + radius * Math.cos(angleRad),
    cy: 160 + radius * Math.sin(angleRad),
    r: i % 5 === 0 ? 4.3 : 3.1,
  };
});

interface DotMatrixDialProps {
  svgRef: RefObject<SVGSVGElement | null>;
  initialProgress: number;
  urgent: boolean;
  running: boolean;
}

/**
 * 60 点环形 Glyph 刻度表盘。
 */
export const DotMatrixDial = memo(function DotMatrixDial({
  svgRef,
  initialProgress,
  urgent,
  running,
}: DotMatrixDialProps) {
  const litCount = Math.max(0, Math.min(60, Math.round(initialProgress * 60)));

  return (
    <svg
      ref={svgRef}
      className="pm-dial-svg pm-dot-dial"
      viewBox="0 0 320 320"
      role="img"
      aria-label="当前周期点阵倒计时"
      data-running={running ? 'true' : 'false'}
    >
      <circle className="pm-dot-dial-guide" cx="160" cy="160" r="122" />
      {DIAL_TICKS.map((tick) => {
        let state: 'dim' | 'lit' | 'head' | 'urgent' = 'dim';
        if (tick.index < litCount) {
          if (tick.index === litCount - 1) state = 'head';
          else state = urgent ? 'urgent' : 'lit';
        }
        return (
          <circle
            key={tick.index}
            className="pm-dot-tick"
            cx={tick.cx.toFixed(2)}
            cy={tick.cy.toFixed(2)}
            r={tick.r}
            data-tick={tick.index}
            data-state={state}
          />
        );
      })}
    </svg>
  );
});

export function updateDotMatrixDial(
  svg: SVGSVGElement | null,
  progressRemaining: number,
  urgent: boolean,
  isRunning: boolean
): void {
  if (!svg) return;
  const litCount = Math.max(0, Math.min(60, Math.round(progressRemaining * 60)));
  const runningStr = isRunning ? 'true' : 'false';
  if (svg.dataset.running !== runningStr) {
    svg.dataset.running = runningStr;
  }

  const ticks = svg.querySelectorAll<SVGCircleElement>('circle.pm-dot-tick');
  for (let i = 0; i < ticks.length; i += 1) {
    const el = ticks[i];
    let nextState: 'dim' | 'lit' | 'head' | 'urgent' = 'dim';
    if (i < litCount) {
      if (i === litCount - 1) nextState = 'head';
      else nextState = urgent ? 'urgent' : 'lit';
    }
    if (el.dataset.state !== nextState) {
      el.dataset.state = nextState;
    }
  }
}

const CORNER_DOTS = Array.from({ length: 36 }, (_, idx) => {
  const row = Math.floor(idx / 6);
  const col = idx % 6;
  return {
    key: `${row}_${col}`,
    cx: 7 + col * 11,
    cy: 7 + row * 11,
    isAccent: row === 0 && col === 5,
    dim: row + col < 3 ? 0.08 : row + col > 7 ? 0.28 : 0.16,
  };
});

/**
 * 计数卡右上角的 6x6 点阵硬件纹理（带一枚标志性强调点）。
 */
export function DotMatrixCornerPattern() {
  return (
    <svg className="pm-dot-corner-pattern" viewBox="0 0 68 68" aria-hidden="true">
      {CORNER_DOTS.map((dot) => (
        <circle
          key={dot.key}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.isAccent ? 3.2 : 2.1}
          fill={dot.isAccent ? 'var(--m3-primary)' : 'currentColor'}
          opacity={dot.isAccent ? 1 : dot.dim}
        />
      ))}
    </svg>
  );
}

const BRAND_RING_DOTS = Array.from({ length: 12 }, (_, i) => {
  const rad = ((i * 30 - 90) * Math.PI) / 180;
  return {
    index: i,
    cx: 20 + 12.5 * Math.cos(rad),
    cy: 20 + 12.5 * Math.sin(rad),
    accent: i === 0,
  };
});

/**
 * 左侧栏品牌图标点阵版。
 */
export function DotMatrixBrandMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      {BRAND_RING_DOTS.map((dot) => (
        <circle
          key={dot.index}
          cx={dot.cx.toFixed(2)}
          cy={dot.cy.toFixed(2)}
          r={dot.accent ? 2.6 : 1.9}
          fill={dot.accent ? 'var(--m3-primary)' : 'currentColor'}
        />
      ))}
      <circle cx="20" cy="20" r="3" fill="var(--m3-primary)" />
    </svg>
  );
}
