# 工作节拍器（Productivity Metronome）

面向高频重复性工作（如文书上网处理）的轻量级循环节拍计时器，采用 **React 19 + TypeScript + Vite + Tailwind CSS v4 + `@material/material-color-utilities`**（Material 3 Expressive，2025 规范）构建。

在线访问：https://hibernalglow.github.io/metronome/

## 核心特性

- **零漂移循环计时**：基于绝对时间戳（`Date.now()`）与 `performance.now()` 时钟回拨校正计算剩余时间，连续运行 100+ 轮不累计误差；每轮结束自动记录并立即进入下一轮，不中断、不弹确认框、不切休息阶段。
- **三种提醒模式**：默认静默模式（绝不发声）；通知模式（用户主动授权后发送静音系统通知）；声音模式（可选短促柔和提示音，非持续闹铃）。
- **休眠与后台保护**：内联 Web Worker 心跳配合 `visibilitychange` / `focus` / `pageshow` 实时校准；页面刷新后自动恢复未完成计时；长时间休眠或页面关闭后重开时给出非阻断补记提示，不制造虚假轮次。
- **本地统计与修正**：实时统计今日完成量、累计工时、平均耗时与每小时效率；支持手动 `+1` / `-1` 修正、原生 SVG 最近 7 天趋势图、历史记录筛选删除、JSON 导出导入。
- **完全离线可用**：所有资源随构建本地打包，无运行时 CDN 请求，内置离线优先 Service Worker；数据仅保存于浏览器本地（`localStorage` + `IndexedDB`）。
- **Material 3 Expressive 视觉**：动态 OKLCH/HCT 色彩生成、浅色/深色/跟随系统主题、可选系统强调色、分层圆角与弹簧交互动效，完整简体中文界面。

## 本地开发

```bash
npm install
npm run dev
npm run test
npm run build
npm run preview
```

## 浏览器限制说明

本应用无后端服务，所有数据仅保存在当前浏览器本地。浏览器标签页或窗口完全关闭后，网页无法在后台持续运行计时；重新打开页面时会保留先前进度并提示中断时长。
