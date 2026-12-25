import type { VisualStyle } from '../core/theme';
import { DotMatrixBrandMark } from './DotMatrix';
import {
  IconBrandMark,
  IconMoon,
  IconSettings,
  IconStats,
  IconSun,
  IconTimer,
} from './Icons';

export type NavTab = 'timer' | 'stats' | 'settings';

interface NavShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  isRunning: boolean;
  visualStyle: VisualStyle;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; Icon: typeof IconTimer }> = [
  { id: 'timer', label: '节拍', Icon: IconTimer },
  { id: 'stats', label: '统计', Icon: IconStats },
  { id: 'settings', label: '设置', Icon: IconSettings },
];

export function NavShell({
  activeTab,
  onSelectTab,
  isDark,
  onToggleTheme,
  isRunning,
  visualStyle,
  children,
}: NavShellProps) {
  return (
    <div className="pm-shell">
      <aside className="pm-rail" aria-label="主导航">
        <div className="pm-rail-brand" data-running={isRunning ? 'true' : 'false'} title="工作节拍器">
          {visualStyle === 'dotmatrix' ? <DotMatrixBrandMark /> : <IconBrandMark />}
        </div>

        <nav className="pm-rail-nav" aria-label="页面切换">
          {NAV_ITEMS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="pm-rail-btn"
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
            >
              <span className="pm-rail-pill">
                <Icon />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <button
          type="button"
          className="pm-rail-theme-btn"
          onClick={onToggleTheme}
          aria-label={isDark ? '切换到浅色主题' : '切换到深色主题'}
          title={isDark ? '切换到浅色主题' : '切换到深色主题'}
        >
          {isDark ? <IconSun /> : <IconMoon />}
        </button>
      </aside>

      <main className="pm-main">{children}</main>

      <nav className="pm-bottom-nav" aria-label="底部页面切换">
        {NAV_ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className="pm-bottom-nav-btn"
            aria-current={activeTab === id ? 'page' : undefined}
            onClick={() => onSelectTab(id)}
          >
            <Icon width={20} height={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
