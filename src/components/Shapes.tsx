/**
 * 生成数学上平滑的 Material 3 Expressive 花瓣/扇贝 SVG 路径。
 */
export function buildScallopPath(
  cx: number,
  cy: number,
  baseRadius: number,
  amplitude: number,
  lobes: number,
  steps: number = 144
): string {
  const pts: string[] = [];
  for (let i = 0; i < steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const r = baseRadius + Math.cos(theta * lobes) * amplitude;
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

const SCALLOP_12_PATH = buildScallopPath(180, 180, 162, 10, 12, 180);
const CLOVER_4_PATH = buildScallopPath(80, 80, 56, 13, 4, 96);

export function ExpressiveHalo({ running, urgent }: { running: boolean; urgent: boolean }) {
  return (
    <svg
      className="pm-dial-halo"
      viewBox="0 0 360 360"
      aria-hidden="true"
      data-running={running ? 'true' : 'false'}
      data-urgent={urgent ? 'true' : 'false'}
    >
      <path className="pm-dial-halo-spin" d={SCALLOP_12_PATH} fill="currentColor" />
    </svg>
  );
}

export function ExpressiveClover() {
  return (
    <svg className="pm-count-clover" viewBox="0 0 160 160" aria-hidden="true">
      <path d={CLOVER_4_PATH} fill="currentColor" />
    </svg>
  );
}
