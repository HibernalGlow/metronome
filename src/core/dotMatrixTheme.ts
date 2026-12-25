export type VisualStyle = 'expressive' | 'dotmatrix';
export type DotAccentId = 'red' | 'mono';

/**
 * Nothing OS 灵感点阵主题色板（独立模块，避免单测引入 material-color-utilities ESM 路径问题）。
 */
export function generateDotMatrixTokens(
  isDark: boolean,
  dotAccent: DotAccentId = 'red'
): Record<string, string> {
  const isRed = dotAccent === 'red';
  if (isDark) {
    const accent = isRed ? '#d71921' : '#f4f4f2';
    const onAccent = isRed ? '#ffffff' : '#09090b';
    return {
      '--m3-primary': accent,
      '--m3-on-primary': onAccent,
      '--m3-primary-container': '#161619',
      '--m3-on-primary-container': '#f4f4f2',
      '--m3-secondary': '#e4e4e7',
      '--m3-on-secondary': '#09090b',
      '--m3-secondary-container': '#141417',
      '--m3-on-secondary-container': '#f4f4f2',
      '--m3-tertiary': accent,
      '--m3-on-tertiary': onAccent,
      '--m3-tertiary-container': isRed ? '#2a1114' : '#242428',
      '--m3-on-tertiary-container': isRed ? '#ff9ca0' : '#e4e4e7',
      '--m3-surface': '#000000',
      '--m3-surface-lowest': '#000000',
      '--m3-surface-low': '#111113',
      '--m3-surface-container': '#17171a',
      '--m3-surface-high': '#222226',
      '--m3-surface-highest': '#2c2c31',
      '--m3-on-surface': '#f4f4f2',
      '--m3-on-surface-variant': '#9a9aa0',
      '--m3-outline': '#52525b',
      '--m3-outline-variant': '#2b2b30',
      '--m3-inverse-surface': '#f4f4f2',
      '--m3-inverse-on-surface': '#09090b',
      '--m3-error': '#ff3b30',
      '--m3-on-error': '#ffffff',
      '--m3-error-container': '#331012',
      '--m3-on-error-container': '#ffb4b0',
    };
  }

  const accent = isRed ? '#d71921' : '#111111';
  const onAccent = '#ffffff';
  return {
    '--m3-primary': accent,
    '--m3-on-primary': onAccent,
    '--m3-primary-container': '#141416',
    '--m3-on-primary-container': '#f4f4f2',
    '--m3-secondary': '#18181b',
    '--m3-on-secondary': '#ffffff',
    '--m3-secondary-container': '#ffffff',
    '--m3-on-secondary-container': '#111111',
    '--m3-tertiary': accent,
    '--m3-on-tertiary': onAccent,
    '--m3-tertiary-container': isRed ? '#fce4e5' : '#e4e4e0',
    '--m3-on-tertiary-container': isRed ? '#8f0d13' : '#111111',
    '--m3-surface': '#f2f2ef',
    '--m3-surface-lowest': '#ffffff',
    '--m3-surface-low': '#ffffff',
    '--m3-surface-container': '#eaeae5',
    '--m3-surface-high': '#e0e0da',
    '--m3-surface-highest': '#d4d4cd',
    '--m3-on-surface': '#111111',
    '--m3-on-surface-variant': '#5c5c60',
    '--m3-outline': '#8c8c90',
    '--m3-outline-variant': '#d6d6d0',
    '--m3-inverse-surface': '#111111',
    '--m3-inverse-on-surface': '#f4f4f2',
    '--m3-error': '#d71921',
    '--m3-on-error': '#ffffff',
    '--m3-error-container': '#fce4e5',
    '--m3-on-error-container': '#8f0d13',
  };
}
