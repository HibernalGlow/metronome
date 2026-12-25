# 工作节拍器（Productivity Metronome）

面向高频重复性工作（如文书上网处理）的轻量级循环节拍计时器，采用 **React 19 + TypeScript + Vite + Tailwind CSS v4 + `@material/material-color-utilities`**（Material 3 Expressive，2025 规范）构建，使用 **pnpm** 管理依赖。

在线访问：https://hibernalglow.github.io/metronome/

## 核心特性

- **零漂移循环计时**：基于绝对时间戳（`Date.now()`）与 `performance.now()` 时钟回拨校正计算剩余时间，连续运行 100+ 轮不累计误差；每轮结束自动记录并立即进入下一轮，不中断、不弹确认框、不切休息阶段。
- **三种提醒模式与测试区**：默认静默模式（绝不发声）；通知模式（优先通过 Service Worker 发送静音系统通知，失败时回退页面通知接口）；声音模式（可选短促柔和提示音）；设置页内置独立提醒测试区。
- **休眠与后台保护**：内联 Web Worker 心跳配合 `visibilitychange` / `focus` / `pageshow` 实时校准；页面刷新后自动恢复未完成计时；长时间休眠或页面关闭后重开时给出非阻断补记提示，不制造虚假轮次。
- **本地统计与修正**：实时统计今日完成量、累计工时、平均耗时与每小时效率；支持手动 `+1` / `-1` 修正、原生 SVG 最近 7 天趋势图（含点阵 LED 柱图模式）、历史记录筛选删除、JSON 导出导入。
- **双视觉主题**：支持 **Material 柔和（Expressive）** 动态色彩主题与 **Nothing 点阵主题**（黑白灰硬件质感、60 点环形表盘、5×7 LED 点阵数字、可选经典红点或纯黑白矩阵），均完整支持浅色 / 深色 / 跟随系统。
- **PWA 离线安装**：提供真实 PNG / maskable / Apple Touch 图标、完整 Web App Manifest、设置页安装入口与离线优先 Service Worker；无运行时 CDN 请求，数据仅保存于浏览器本地（`localStorage` + `IndexedDB`）。

## 本地开发

```bash
pnpm install
pnpm dev
pnpm test
pnpm build
pnpm preview
```

## 浏览器限制说明

本应用无后端服务，所有数据仅保存在当前浏览器本地。浏览器标签页或窗口完全关闭后，网页无法在后台持续运行计时；重新打开页面时会保留先前进度并提示中断时长。
