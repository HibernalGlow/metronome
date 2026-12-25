import {
  DynamicScheme,
  Hct,
  MaterialDynamicColors,
  Variant,
  argbFromHex,
  hexFromArgb,
} from '@material/material-color-utilities';
import type { DynamicColor } from '@material/material-color-utilities';

import {
  type DotAccentId,
  type VisualStyle,
  generateDotMatrixTokens,
} from './dotMatrixTheme';

export type { DotAccentId, VisualStyle };
export { generateDotMatrixTokens };

export type ThemeMode = 'system' | 'light' | 'dark';
export type ColorPresetId = 'celadon' | 'jade' | 'cobalt' | 'amber' | 'berry' | 'system' | 'custom';

export interface ColorPreset {
  id: Exclude<ColorPresetId, 'system' | 'custom'>;
  name: string;
  seed: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { id: 'celadon', name: '浅葱青瓷', seed: '#78b99a' },
  { id: 'jade', name: '深林苔绿', seed: '#2d6a4f' },
  { id: 'cobalt', name: '靛海深蓝', seed: '#1b56a8' },
  { id: 'amber', name: '琥珀柑橘', seed: '#b46218' },
  { id: 'berry', name: '山茶莓红', seed: '#9c3665' },
];

export const DEFAULT_SEED = '#78b99a';
export const THEME_CACHE_KEY = 'pm_v1_theme_cache';

const ROLE_MAP = {
  '--m3-primary': 'primary',
  '--m3-on-primary': 'onPrimary',
  '--m3-primary-container': 'primaryContainer',
  '--m3-on-primary-container': 'onPrimaryContainer',
  '--m3-secondary': 'secondary',
  '--m3-on-secondary': 'onSecondary',
  '--m3-secondary-container': 'secondaryContainer',
  '--m3-on-secondary-container': 'onSecondaryContainer',
  '--m3-tertiary': 'tertiary',
  '--m3-on-tertiary': 'onTertiary',
  '--m3-tertiary-container': 'tertiaryContainer',
  '--m3-on-tertiary-container': 'onTertiaryContainer',
  '--m3-surface': 'surface',
  '--m3-surface-lowest': 'surfaceContainerLowest',
  '--m3-surface-low': 'surfaceContainerLow',
  '--m3-surface-container': 'surfaceContainer',
  '--m3-surface-high': 'surfaceContainerHigh',
  '--m3-surface-highest': 'surfaceContainerHighest',
  '--m3-on-surface': 'onSurface',
  '--m3-on-surface-variant': 'onSurfaceVariant',
  '--m3-outline': 'outline',
  '--m3-outline-variant': 'outlineVariant',
  '--m3-inverse-surface': 'inverseSurface',
  '--m3-inverse-on-surface': 'inverseOnSurface',
  '--m3-error': 'error',
  '--m3-on-error': 'onError',
  '--m3-error-container': 'errorContainer',
  '--m3-on-error-container': 'onErrorContainer',
} as const;

const mdc = new MaterialDynamicColors() as unknown as Record<
  string,
  (() => DynamicColor | undefined) | undefined
>;

export function generateSchemeTokens(seedHex: string, isDark: boolean): Record<string, string> {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(seedHex) ? seedHex : DEFAULT_SEED;
  const scheme = new DynamicScheme({
    sourceColorHct: Hct.fromInt(argbFromHex(safeHex)),
    variant: Variant.EXPRESSIVE,
    contrastLevel: 0,
    isDark,
    specVersion: '2025',
  });

  const tokens: Record<string, string> = {};
  for (const [cssVar, roleName] of Object.entries(ROLE_MAP)) {
    const dynColor = mdc[roleName]?.();
    if (dynColor) {
      tokens[cssVar] = hexFromArgb(dynColor.getArgb(scheme));
    }
  }
  return tokens;
}

/**
 * 探测操作系统/浏览器提供的 CSS AccentColor 系统动态强调色。
 * 若浏览器不支持或返回无彩度灰阶，返回 null 并平滑回退到默认色板。
 */
export function probeSystemAccentColor(): string | null {
  if (typeof document === 'undefined' || !document.body) return null;
  try {
    const probe = document.createElement('span');
    probe.style.position = 'fixed';
    probe.style.left = '-9999px';
    probe.style.width = '1px';
    probe.style.height = '1px';
    probe.style.pointerEvents = 'none';
    probe.style.backgroundColor = 'AccentColor';
    document.body.appendChild(probe);
    const computed = getComputedStyle(probe).backgroundColor;
    document.body.removeChild(probe);

    const match = computed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!match) return null;
    const r = Number.parseInt(match[1], 10);
    const g = Number.parseInt(match[2], 10);
    const b = Number.parseInt(match[3], 10);
    // 排除纯透明或纯灰阶，避免产生沉闷无彩度色板
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread < 18) return null;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  } catch {
    return null;
  }
}

export function resolveSeedColor(
  preset: ColorPresetId,
  customSeed: string
): { seed: string; systemAvailable: boolean } {
  if (preset === 'custom') {
    return {
      seed: /^#[0-9a-fA-F]{6}$/.test(customSeed) ? customSeed.toLowerCase() : DEFAULT_SEED,
      systemAvailable: false,
    };
  }
  if (preset === 'system') {
    const sys = probeSystemAccentColor();
    if (sys) return { seed: sys, systemAvailable: true };
    return { seed: DEFAULT_SEED, systemAvailable: false };
  }
  const found = COLOR_PRESETS.find((p) => p.id === preset);
  return { seed: found ? found.seed : DEFAULT_SEED, systemAvailable: false };
}

export function getResolvedIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function applyDynamicTheme(
  mode: ThemeMode,
  preset: ColorPresetId,
  customSeed: string,
  visualStyle: VisualStyle = 'expressive',
  dotAccent: DotAccentId = 'red'
): { isDark: boolean; seed: string; systemAvailable: boolean } {
  const isDark = getResolvedIsDark(mode);
  const { seed, systemAvailable } =
    visualStyle === 'dotmatrix'
      ? {
          seed: dotAccent === 'red' ? '#d71921' : isDark ? '#f4f4f2' : '#111111',
          systemAvailable: false,
        }
      : resolveSeedColor(preset, customSeed);
  const light =
    visualStyle === 'dotmatrix'
      ? generateDotMatrixTokens(false, dotAccent)
      : generateSchemeTokens(seed, false);
  const dark =
    visualStyle === 'dotmatrix'
      ? generateDotMatrixTokens(true, dotAccent)
      : generateSchemeTokens(seed, true);
  const active = isDark ? dark : light;

  const root = document.documentElement;
  root.dataset.theme = isDark ? 'dark' : 'light';
  root.dataset.style = visualStyle;
  root.dataset.dotAccent = dotAccent;
  for (const [cssVar, value] of Object.entries(active)) {
    root.style.setProperty(cssVar, value);
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme && active['--m3-surface']) {
    metaTheme.setAttribute('content', active['--m3-surface']);
  }

  try {
    localStorage.setItem(
      THEME_CACHE_KEY,
      JSON.stringify({ mode, style: visualStyle, dotAccent, preset, seed, light, dark })
    );
  } catch {
    // 忽略受限存储
  }

  return { isDark, seed, systemAvailable };
}
