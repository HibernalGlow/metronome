import { useEffect, useRef, useState } from 'react';
import {
  type AlertMode,
  type NotificationStatus,
  getNotificationStatus,
  requestNotificationPermission,
  sendTestSystemNotification,
} from '../core/alerts';
import { MAX_PERIOD_MS, MIN_PERIOD_MS } from '../core/engine';
import type { PwaInstallState } from '../core/pwa';
import {
  SOUND_LIMITS,
  SOUND_PRESETS,
  SOUND_WAVEFORMS,
  type SoundParams,
  type SoundPresetId,
  formatPitchNote,
  getEffectiveSoundParams,
  getSoundPreset,
  isSoundCustomized,
  playSoundPreset,
} from '../core/soundSynth';
import type { Settings } from '../core/storage';
import {
  COLOR_PRESETS,
  type ColorPresetId,
  type DotAccentId,
  type ThemeMode,
  type VisualStyle,
} from '../core/theme';
import { formatClockTime, formatPeriodLabel } from '../core/time';
import { IconDownload, IconReset, IconTrash, IconUpload, IconVolume } from './Icons';

interface SettingsViewProps {
  settings: Settings;
  systemAccentAvailable: boolean;
  resolvedSeed: string;
  storageAvailable: boolean;
  hasUnsavedChanges: boolean;
  lastSavedAt: number | null;
  pwa: PwaInstallState;
  onChangePeriodMs: (ms: number) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onSaveNow: () => void;
  onExportBackup: () => void;
  onImportBackup: (rawText: string, mode: 'merge' | 'replace') => void;
  onClearAllData: () => void;
  onNotifyToast: (title: string, detail?: string) => void;
}

const PRESET_SECONDS = [
  { label: '30秒', ms: 30_000 },
  { label: '1分', ms: 60_000 },
  { label: '2分', ms: 120_000 },
  { label: '3分', ms: 180_000 },
  { label: '5分', ms: 300_000 },
];

const NOTIF_LABEL: Record<NotificationStatus, string> = {
  granted: '已授权系统通知',
  denied: '通知权限已被浏览器阻止',
  default: '尚未授权',
  unsupported: '当前环境不支持系统通知，自动使用应用内提示',
};

export function SettingsView({
  settings,
  systemAccentAvailable,
  resolvedSeed,
  storageAvailable,
  hasUnsavedChanges,
  lastSavedAt,
  pwa,
  onChangePeriodMs,
  onUpdateSettings,
  onSaveNow,
  onExportBackup,
  onImportBackup,
  onClearAllData,
  onNotifyToast,
}: SettingsViewProps) {
  const totalSec = Math.round(settings.periodMs / 1000);
  const [customMin, setCustomMin] = useState(String(Math.floor(totalSec / 60)));
  const [customSec, setCustomSec] = useState(String(totalSec % 60));
  const [durationError, setDurationError] = useState<string | null>(null);

  const [notifStatus, setNotifStatus] = useState<NotificationStatus>(() => getNotificationStatus());
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [clearArmed, setClearArmed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const s = Math.round(settings.periodMs / 1000);
    setCustomMin(String(Math.floor(s / 60)));
    setCustomSec(String(s % 60));
    setDurationError(null);
  }, [settings.periodMs]);

  useEffect(() => {
    if (!clearArmed) return;
    const t = window.setTimeout(() => setClearArmed(false), 5000);
    return () => window.clearTimeout(t);
  }, [clearArmed]);

  const handleApplyCustomDuration = () => {
    const m = Number.parseInt(customMin || '0', 10);
    const s = Number.parseInt(customSec || '0', 10);
    if (!Number.isFinite(m) || !Number.isFinite(s) || m < 0 || s < 0) {
      setDurationError('请输入非负整数分钟或秒数。');
      return;
    }
    const ms = (m * 60 + s) * 1000;
    if (ms < MIN_PERIOD_MS || ms > MAX_PERIOD_MS) {
      setDurationError('周期时长须在 1 秒至 180 分钟之间。');
      return;
    }
    setDurationError(null);
    onChangePeriodMs(ms);
    onNotifyToast('已更新默认周期', formatPeriodLabel(ms));
  };

  const handleRequestNotif = async () => {
    const res = await requestNotificationPermission();
    setNotifStatus(res);
    if (res === 'granted') {
      onNotifyToast('已开启系统通知权限');
    } else if (res === 'denied') {
      onNotifyToast('通知权限被阻止', '请在浏览器地址栏站点设置中手动允许');
    }
  };

  const handleTestNotif = async () => {
    const bodyText = settings.notifySilent
      ? '测试成功。每轮结束时将发送静音系统通知，不会播放铃声。'
      : '测试成功。每轮结束时将发送带系统默认提示铃声的普通通知。';
    const res = await sendTestSystemNotification(
      '工作节拍器测试通知',
      bodyText,
      settings.notifySilent
    );
    const currentStatus = getNotificationStatus();
    setNotifStatus(currentStatus);
    if (res.ok) {
      const modeTag = settings.notifySilent ? '静音' : '带系统铃声';
      onNotifyToast(
        `测试通知已发送（${modeTag}）`,
        res.via === 'sw'
          ? '已通过 Service Worker 投递到系统通知中心'
          : '已通过页面通知接口发送；若未弹窗请检查系统免打扰或浏览器通知开关'
      );
      return;
    }
    if (currentStatus === 'default') {
      onNotifyToast('尚未授予通知权限', '请先点击「开启系统通知权限」后再测试');
    } else if (currentStatus === 'denied') {
      onNotifyToast('通知权限已被阻止', '请在浏览器地址栏站点设置中允许通知后重试');
    } else if (currentStatus === 'unsupported') {
      onNotifyToast('当前浏览器不支持系统通知', '仍可使用应用内提示或声音模式');
    } else {
      onNotifyToast('测试通知发送失败', res.reason || '请检查系统通知权限与浏览器站点设置');
    }
  };

  const activeSoundPreset = getSoundPreset(settings.soundPreset);
  const activeSoundParams = getEffectiveSoundParams(settings.soundPreset, settings.soundConfigs);
  const activeSoundCustomized = isSoundCustomized(settings.soundPreset, settings.soundConfigs);

  const previewSound = (
    presetId: SoundPresetId = settings.soundPreset,
    params: SoundParams = getEffectiveSoundParams(presetId, settings.soundConfigs),
    volume: number = settings.soundVolume
  ) => {
    const ok = playSoundPreset(presetId, params, volume);
    if (!ok) {
      onNotifyToast('当前环境无法播放音频');
    }
    return ok;
  };

  const updateActiveSoundParam = (patch: Partial<SoundParams>, auditionNow: boolean = false) => {
    const id = settings.soundPreset;
    const prevOverride = settings.soundConfigs[id] ?? {};
    const nextMerged = getEffectiveSoundParams(id, {
      ...settings.soundConfigs,
      [id]: { ...prevOverride, ...patch },
    });
    const nextConfigs = {
      ...settings.soundConfigs,
      [id]: { ...prevOverride, ...patch },
    };
    onUpdateSettings({ soundConfigs: nextConfigs });
    if (auditionNow) {
      previewSound(id, nextMerged, settings.soundVolume);
    }
  };

  const resetActiveSoundParams = () => {
    const id = settings.soundPreset;
    const nextConfigs = { ...settings.soundConfigs };
    delete nextConfigs[id];
    onUpdateSettings({ soundConfigs: nextConfigs });
    previewSound(id, activeSoundPreset.defaults, settings.soundVolume);
    onNotifyToast(`已恢复「${activeSoundPreset.name}」默认参数`);
  };

  const handleTestCurrentAlert = () => {
    if (settings.alertMode === 'notify') {
      void handleTestNotif();
      return;
    }
    if (settings.alertMode === 'sound') {
      if (previewSound(settings.soundPreset, activeSoundParams, settings.soundVolume)) {
        onNotifyToast(`已试听「${activeSoundPreset.name}」`);
      }
      return;
    }
    onNotifyToast('当前是静默模式', '切换到通知或声音模式后可测试提醒');
  };

  const handlePickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result, importMode);
      }
    };
    reader.onerror = () => {
      onNotifyToast('读取文件失败', '请重新选择有效的 JSON 备份文件');
    };
    reader.readAsText(file, 'utf-8');
  };

  const targetPace = (3_600_000 / settings.periodMs).toFixed(1);

  return (
    <section className="pm-view" aria-label="设置">
      <div className="pm-page-header">
        <div>
          <h1 className="pm-page-title">设置</h1>
          <p className="pm-page-sub">调整周期时长、提醒方式、外观与本地数据</p>
        </div>
      </div>

      <div className="pm-settings-stack">
        {/* 默认周期时长 */}
        <div className="pm-setting-card">
          <div>
            <h2 className="pm-card-title">默认周期时长</h2>
            <p className="pm-setting-desc tabular-nums">
              当前每轮 {formatPeriodLabel(settings.periodMs)}（理论节奏约 {targetPace} 份/小时）。修改后会平滑切换至新周期，不产生虚假完成轮次。
            </p>
          </div>

          <div className="pm-connected-group" role="group" aria-label="快捷周期预设">
            {PRESET_SECONDS.map((preset) => (
              <button
                key={preset.ms}
                type="button"
                className="pm-connected-btn"
                aria-pressed={settings.periodMs === preset.ms}
                onClick={() => {
                  onChangePeriodMs(preset.ms);
                  onNotifyToast('已更新默认周期', preset.label);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="pm-custom-duration">
            <label className="pm-field">
              <span>分钟</span>
              <input
                className="pm-input tabular-nums"
                type="number"
                min={0}
                max={180}
                inputMode="numeric"
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
              />
            </label>
            <label className="pm-field">
              <span>秒</span>
              <input
                className="pm-input tabular-nums"
                type="number"
                min={0}
                max={59}
                inputMode="numeric"
                value={customSec}
                onChange={(e) => setCustomSec(e.target.value)}
              />
            </label>
            <button type="button" className="pm-tonal-pill" onClick={handleApplyCustomDuration}>
              应用自定义时长
            </button>
          </div>
          {durationError ? (
            <p className="pm-setting-desc" style={{ color: 'var(--m3-error)' }}>
              {durationError}
            </p>
          ) : null}
        </div>

        {/* 自动提醒模式 */}
        <div className="pm-setting-card">
          <div>
            <h2 className="pm-card-title">自动提醒模式</h2>
            <p className="pm-setting-desc">
              任何模式下均不弹出阻断确认框、不播放持续闹铃、不震动，也不自动停止或进入休息阶段。
            </p>
          </div>

          <div className="pm-alert-cards" role="radiogroup" aria-label="提醒模式选择">
            {(
              [
                {
                  id: 'silent' as AlertMode,
                  title: '静默模式（默认）',
                  body: '仅更新界面与完成数量，并显示一条轻量应用内提示，绝不发声。',
                },
                {
                  id: 'notify' as AlertMode,
                  title: '通知模式',
                  body: '每轮结束发送系统通知，可在下方切换静音通知或带系统默认提示铃声的普通通知（需授权权限）。',
                },
                {
                  id: 'sound' as AlertMode,
                  title: '声音模式',
                  body: '每轮结束播放一次可定制短促提示音（支持 8 种音效与音高/时长/波形微调），非持续闹铃。',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={settings.alertMode === opt.id}
                className="pm-alert-card"
                onClick={() => onUpdateSettings({ alertMode: opt.id })}
              >
                <span className="pm-alert-card-title">
                  <span>{opt.title}</span>
                </span>
                <span className="pm-alert-card-body">{opt.body}</span>
              </button>
            ))}
          </div>

          <div className="pm-alert-test">
            <div>
              <h3 className="pm-alert-test-title">提醒测试区</h3>
              <p className="pm-setting-desc">立即验证当前提醒模式。系统通知需要浏览器允许此站点发送通知。</p>
            </div>
            <div className="pm-switch-row pm-notif-sound-row">
              <div>
                <div className="pm-notif-switch-label">通知附带系统提示铃声</div>
                <p className="pm-setting-desc">
                  {settings.notifySilent
                    ? '当前：静音通知（仅显示横幅，不播放系统提示音）'
                    : '当前：普通通知（使用操作系统默认通知提示铃声）'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!settings.notifySilent}
                aria-label="通知附带系统提示铃声开关"
                className="pm-switch"
                onClick={() => onUpdateSettings({ notifySilent: !settings.notifySilent })}
              >
                <span className="pm-switch-thumb" />
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <button type="button" className="pm-tonal-pill" onClick={handleTestCurrentAlert}>测试当前模式</button>
              <span className="pm-status-chip" data-status={notifStatus === 'granted' ? 'running' : 'idle'}>
                系统通知：{NOTIF_LABEL[notifStatus]}
              </span>
              {notifStatus === 'default' ? (
                <button type="button" className="pm-tonal-pill" onClick={handleRequestNotif}>
                  开启系统通知权限
                </button>
              ) : null}
              <button type="button" className="pm-tonal-pill" onClick={handleTestNotif}>测试系统通知</button>
              <button
                type="button"
                className="pm-tonal-pill"
                onClick={() => {
                  if (previewSound(settings.soundPreset, activeSoundParams, settings.soundVolume)) {
                    onNotifyToast(`已试听「${activeSoundPreset.name}」`);
                  }
                }}
              >
                <IconVolume />
                <span>试听音效（{activeSoundPreset.name}）</span>
              </button>
            </div>
            {notifStatus === 'denied' ? <p className="pm-setting-desc">权限已被浏览器拒绝。请在地址栏的站点设置中将通知改为允许。</p> : null}
            {notifStatus === 'unsupported' ? <p className="pm-setting-desc">此浏览器不提供网页系统通知，应用内提示仍可使用。</p> : null}
          </div>
        </div>

        {/* 自定义音效与试听 */}
        <div className="pm-setting-card">
          <div className="pm-sound-header">
            <div>
              <h2 className="pm-card-title">自定义音效与试听</h2>
              <p className="pm-setting-desc">
                内置 8 种本地合成音效（零外部音频文件）。点选即可试听，每种音效的音高、时长、连击、波形等参数独立保存。
              </p>
            </div>
            {settings.alertMode !== 'sound' ? (
              <button
                type="button"
                className="pm-tonal-pill pm-sound-enable-btn"
                onClick={() => {
                  onUpdateSettings({ alertMode: 'sound' });
                  previewSound(settings.soundPreset, activeSoundParams, settings.soundVolume);
                  onNotifyToast('已切换为声音模式', `当前音效：${activeSoundPreset.name}`);
                }}
              >
                <IconVolume />
                <span>切换为声音模式</span>
              </button>
            ) : (
              <span className="pm-status-chip" data-status="running">
                <span className="pm-status-dot" />
                <span>声音模式已启用</span>
              </span>
            )}
          </div>

          <div className="pm-sound-grid" role="radiogroup" aria-label="提示音预设选择">
            {SOUND_PRESETS.map((preset) => {
              const selected = settings.soundPreset === preset.id;
              const customized = isSoundCustomized(preset.id, settings.soundConfigs);
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className="pm-sound-card"
                  onClick={() => {
                    onUpdateSettings({ soundPreset: preset.id });
                    const params = getEffectiveSoundParams(preset.id, settings.soundConfigs);
                    previewSound(preset.id, params, settings.soundVolume);
                  }}
                >
                  <span className="pm-sound-card-head">
                    <span className="pm-sound-card-name">{preset.name}</span>
                    <span className="pm-sound-tag">{preset.tag}</span>
                  </span>
                  <span className="pm-sound-card-desc">{preset.description}</span>
                  <span className="pm-sound-card-foot">
                    <span className="pm-sound-meta tabular-nums">
                      {getEffectiveSoundParams(preset.id, settings.soundConfigs).frequencyHz} Hz
                      {customized ? ' · 已调校' : ''}
                    </span>
                    <IconVolume width={15} height={15} />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pm-sound-studio">
            <div className="pm-sound-studio-head">
              <div>
                <h3 className="pm-alert-test-title">参数微调 · {activeSoundPreset.name}</h3>
                <p className="pm-setting-desc tabular-nums">
                  {activeSoundParams.frequencyHz} Hz（{formatPitchNote(activeSoundParams.frequencyHz)}） ·{' '}
                  {activeSoundParams.durationMs} ms · {activeSoundParams.repeat} 次
                  {activeSoundParams.repeat > 1 ? ` · 间隔 ${activeSoundParams.intervalMs} ms` : ''}
                </p>
              </div>
              <div className="pm-sound-studio-actions">
                <button
                  type="button"
                  className="pm-tonal-pill pm-sound-preview-btn"
                  onClick={() => {
                    previewSound(settings.soundPreset, activeSoundParams, settings.soundVolume);
                  }}
                >
                  <IconVolume />
                  <span>试听当前配置</span>
                </button>
                <button
                  type="button"
                  className="pm-tonal-pill"
                  disabled={!activeSoundCustomized}
                  onClick={resetActiveSoundParams}
                >
                  <IconReset width={16} height={16} />
                  <span>恢复默认</span>
                </button>
              </div>
            </div>

            <div className="pm-param-grid">
              <div className="pm-param-item">
                <div className="pm-param-head">
                  <label htmlFor="pm-sound-volume">全局音量</label>
                  <span className="pm-param-val tabular-nums">{Math.round(settings.soundVolume * 100)}%</span>
                </div>
                <input
                  id="pm-sound-volume"
                  className="pm-slider pm-slider-full"
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={settings.soundVolume}
                  onChange={(e) => onUpdateSettings({ soundVolume: Number(e.target.value) })}
                  onPointerUp={() => previewSound()}
                  onKeyUp={() => previewSound()}
                />
              </div>

              <div className="pm-param-item">
                <div className="pm-param-head">
                  <label htmlFor="pm-sound-freq">音高频率</label>
                  <span className="pm-param-val tabular-nums">
                    {activeSoundParams.frequencyHz} Hz · {formatPitchNote(activeSoundParams.frequencyHz)}
                  </span>
                </div>
                <input
                  id="pm-sound-freq"
                  className="pm-slider pm-slider-full"
                  type="range"
                  min={SOUND_LIMITS.frequencyHz.min}
                  max={SOUND_LIMITS.frequencyHz.max}
                  step={SOUND_LIMITS.frequencyHz.step}
                  value={activeSoundParams.frequencyHz}
                  onChange={(e) => updateActiveSoundParam({ frequencyHz: Number(e.target.value) })}
                  onPointerUp={() => previewSound()}
                  onKeyUp={() => previewSound()}
                />
              </div>

              <div className="pm-param-item">
                <div className="pm-param-head">
                  <label htmlFor="pm-sound-duration">提示时长</label>
                  <span className="pm-param-val tabular-nums">{activeSoundParams.durationMs} ms</span>
                </div>
                <input
                  id="pm-sound-duration"
                  className="pm-slider pm-slider-full"
                  type="range"
                  min={SOUND_LIMITS.durationMs.min}
                  max={SOUND_LIMITS.durationMs.max}
                  step={SOUND_LIMITS.durationMs.step}
                  value={activeSoundParams.durationMs}
                  onChange={(e) => updateActiveSoundParam({ durationMs: Number(e.target.value) })}
                  onPointerUp={() => previewSound()}
                  onKeyUp={() => previewSound()}
                />
              </div>

              <div className="pm-param-item">
                <div className="pm-param-head">
                  <span>连击次数</span>
                  <span className="pm-param-val tabular-nums">{activeSoundParams.repeat} 次</span>
                </div>
                <div className="pm-connected-group pm-connected-compact" role="group" aria-label="连击次数">
                  {([1, 2, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      className="pm-connected-btn"
                      aria-pressed={activeSoundParams.repeat === cnt}
                      onClick={() => updateActiveSoundParam({ repeat: cnt }, true)}
                    >
                      {cnt} 次
                    </button>
                  ))}
                </div>
              </div>

              <div className="pm-param-item" data-disabled={activeSoundParams.repeat === 1 ? 'true' : 'false'}>
                <div className="pm-param-head">
                  <label htmlFor="pm-sound-interval">连击间隔</label>
                  <span className="pm-param-val tabular-nums">
                    {activeSoundParams.repeat === 1 ? '单次无需间隔' : `${activeSoundParams.intervalMs} ms`}
                  </span>
                </div>
                <input
                  id="pm-sound-interval"
                  className="pm-slider pm-slider-full"
                  type="range"
                  min={SOUND_LIMITS.intervalMs.min}
                  max={SOUND_LIMITS.intervalMs.max}
                  step={SOUND_LIMITS.intervalMs.step}
                  disabled={activeSoundParams.repeat === 1}
                  value={activeSoundParams.intervalMs}
                  onChange={(e) => updateActiveSoundParam({ intervalMs: Number(e.target.value) })}
                  onPointerUp={() => previewSound()}
                  onKeyUp={() => previewSound()}
                />
              </div>

              <div className="pm-param-item">
                <div className="pm-param-head">
                  <span>波形音色</span>
                  <span className="pm-param-val">
                    {SOUND_WAVEFORMS.find((w) => w.id === activeSoundParams.waveform)?.label}
                  </span>
                </div>
                <div className="pm-connected-group pm-connected-compact" role="group" aria-label="波形音色">
                  {SOUND_WAVEFORMS.map((wf) => (
                    <button
                      key={wf.id}
                      type="button"
                      className="pm-connected-btn"
                      aria-pressed={activeSoundParams.waveform === wf.id}
                      onClick={() => updateActiveSoundParam({ waveform: wf.id }, true)}
                    >
                      {wf.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pm-param-item">
                <div className="pm-param-head">
                  <label htmlFor="pm-sound-brightness">泛音亮度</label>
                  <span className="pm-param-val tabular-nums">
                    {Math.round(activeSoundParams.brightness * 100)}%
                  </span>
                </div>
                <input
                  id="pm-sound-brightness"
                  className="pm-slider pm-slider-full"
                  type="range"
                  min={SOUND_LIMITS.brightness.min}
                  max={SOUND_LIMITS.brightness.max}
                  step={SOUND_LIMITS.brightness.step}
                  value={activeSoundParams.brightness}
                  onChange={(e) => updateActiveSoundParam({ brightness: Number(e.target.value) })}
                  onPointerUp={() => previewSound()}
                  onKeyUp={() => previewSound()}
                />
              </div>

              <div className="pm-param-item">
                <div className="pm-param-head">
                  <label htmlFor="pm-sound-glide">滑音弯音</label>
                  <span className="pm-param-val tabular-nums">
                    {activeSoundParams.pitchGlide > 0 ? '+' : ''}
                    {Math.round(activeSoundParams.pitchGlide * 100)}%
                  </span>
                </div>
                <input
                  id="pm-sound-glide"
                  className="pm-slider pm-slider-full"
                  type="range"
                  min={SOUND_LIMITS.pitchGlide.min}
                  max={SOUND_LIMITS.pitchGlide.max}
                  step={SOUND_LIMITS.pitchGlide.step}
                  value={activeSoundParams.pitchGlide}
                  onChange={(e) => updateActiveSoundParam({ pitchGlide: Number(e.target.value) })}
                  onPointerUp={() => previewSound()}
                  onKeyUp={() => previewSound()}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 主题与外观 */}
        <div className="pm-setting-card">
          <div>
            <h2 className="pm-card-title">主题与外观</h2>
            <p className="pm-setting-desc">
              {settings.visualStyle === 'dotmatrix'
                ? 'Nothing 点阵风格：极简黑白灰硬件质感、60 点环形表盘与 5×7 LED 点阵数字，可选经典红点或纯黑白矩阵。'
                : '使用 Material 3 Expressive（2025 规范）色彩算法实时生成整套浅色与深色语义色板。'}
            </p>
          </div>

          <div className="pm-style-group">
            <span className="pm-field" style={{ gap: '8px' }}>
              <span>界面风格</span>
              <div className="pm-connected-group" role="group" aria-label="界面风格">
                {(
                  [
                    ['expressive', 'Material 柔和'],
                    ['dotmatrix', 'Nothing 点阵'],
                  ] as Array<[VisualStyle, string]>
                ).map(([style, label]) => (
                  <button
                    key={style}
                    type="button"
                    className="pm-connected-btn"
                    aria-pressed={settings.visualStyle === style}
                    onClick={() => onUpdateSettings({ visualStyle: style })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </span>

            <span className="pm-field" style={{ gap: '8px' }}>
              <span>明暗模式</span>
              <div className="pm-connected-group" role="group" aria-label="明暗模式">
                {(
                  [
                    ['system', '跟随系统'],
                    ['light', '浅色'],
                    ['dark', '深色'],
                  ] as Array<[ThemeMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className="pm-connected-btn"
                    aria-pressed={settings.themeMode === mode}
                    onClick={() => onUpdateSettings({ themeMode: mode })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </span>
          </div>

          {settings.visualStyle === 'dotmatrix' ? (
            <div className="pm-swatch-row" role="group" aria-label="点阵强调色">
              {(
                [
                  { id: 'red' as DotAccentId, label: '经典红点', bg: '#d71921' },
                  {
                    id: 'mono' as DotAccentId,
                    label: '纯黑白矩阵',
                    bg: 'linear-gradient(135deg, #111111 50%, #f4f4f2 50%)',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="pm-swatch-btn"
                  aria-pressed={settings.dotAccent === opt.id}
                  onClick={() => onUpdateSettings({ dotAccent: opt.id })}
                >
                  <span className="pm-swatch-dot" style={{ background: opt.bg }} />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="pm-swatch-row">
                <button
                  type="button"
                  className="pm-swatch-btn"
                  aria-pressed={settings.colorPreset === 'system'}
                  onClick={() => onUpdateSettings({ colorPreset: 'system' })}
                >
                  <span className="pm-swatch-dot" style={{ background: systemAccentAvailable ? resolvedSeed : '#78b99a' }} />
                  <span>系统强调色</span>
                </button>

                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="pm-swatch-btn"
                    aria-pressed={settings.colorPreset === preset.id}
                    onClick={() => onUpdateSettings({ colorPreset: preset.id as ColorPresetId })}
                  >
                    <span className="pm-swatch-dot" style={{ background: preset.seed }} />
                    <span>{preset.name}</span>
                  </button>
                ))}

                <label className="pm-swatch-btn" style={{ paddingRight: '14px' }}>
                  <input
                    type="color"
                    className="pm-color-picker"
                    value={settings.customSeed}
                    aria-label="选择自定义种子颜色"
                    onChange={(e) =>
                      onUpdateSettings({
                        colorPreset: 'custom',
                        customSeed: e.target.value,
                      })
                    }
                  />
                  <span>自定义</span>
                </label>
              </div>

              {settings.colorPreset === 'system' && !systemAccentAvailable ? (
                <p className="pm-setting-desc">
                  当前浏览器未暴露可彩度识别的系统强调色，已自动回退到“浅葱青瓷”默认色板。
                </p>
              ) : null}
            </>
          )}
        </div>

        {/* 自动保存与数据导入导出 */}
        <div className="pm-setting-card">
          <div className="pm-switch-row">
            <div>
              <h2 className="pm-card-title">自动保存</h2>
              <p className="pm-setting-desc tabular-nums">
                {!storageAvailable
                  ? '当前浏览器禁止本地存储，本次仅保存在内存中。'
                  : lastSavedAt
                    ? `最近保存于 ${formatClockTime(lastSavedAt)}${hasUnsavedChanges ? '（有未保存修改）' : ''}`
                    : '更改后自动写入 localStorage 与 IndexedDB。'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSave}
              aria-label="自动保存开关"
              className="pm-switch"
              onClick={() => onUpdateSettings({ autoSave: !settings.autoSave })}
            >
              <span className="pm-switch-thumb" />
            </button>
          </div>

          {!settings.autoSave ? (
            <div>
              <button type="button" className="pm-tonal-pill" onClick={onSaveNow}>
                立即保存当前数据
              </button>
            </div>
          ) : null}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <button type="button" className="pm-tonal-pill" onClick={onExportBackup}>
              <IconDownload />
              <span>导出备份（JSON）</span>
            </button>

            <div className="pm-connected-group" role="group" aria-label="导入方式">
              <button
                type="button"
                className="pm-connected-btn"
                style={{ minHeight: '42px', padding: '0 14px', fontSize: '0.86rem' }}
                aria-pressed={importMode === 'merge'}
                onClick={() => setImportMode('merge')}
              >
                合并导入
              </button>
              <button
                type="button"
                className="pm-connected-btn"
                style={{ minHeight: '42px', padding: '0 14px', fontSize: '0.86rem' }}
                aria-pressed={importMode === 'replace'}
                onClick={() => setImportMode('replace')}
              >
                覆盖导入
              </button>
            </div>

            <button
              type="button"
              className="pm-tonal-pill"
              onClick={() => fileInputRef.current?.click()}
            >
              <IconUpload />
              <span>选择备份文件导入</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handlePickFile}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <button
              type="button"
              className="pm-danger-pill"
              data-armed={clearArmed ? 'true' : 'false'}
              onClick={() => {
                if (!clearArmed) {
                  setClearArmed(true);
                  return;
                }
                setClearArmed(false);
                onClearAllData();
              }}
            >
              <IconTrash />
              <span>{clearArmed ? '再次点击确认清空全部记录' : '清空统计数据'}</span>
            </button>
            {clearArmed ? (
              <button type="button" className="pm-tonal-pill" onClick={() => setClearArmed(false)}>
                取消
              </button>
            ) : null}
          </div>
        </div>

        {/* 安装为桌面/手机应用（PWA） */}
        <div className="pm-setting-card">
          <div className="pm-switch-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 240px' }}>
              <h2 className="pm-card-title">安装为桌面/手机应用（PWA）</h2>
              <p className="pm-setting-desc">
                {pwa.isStandalone
                  ? '已作为独立应用运行，支持断网离线打开与原生全屏体验。'
                  : pwa.canInstall
                    ? '可一键安装到桌面或主屏幕，断网也可随时打开并使用完整计时功能。'
                    : pwa.isIosSafari
                      ? '在 Safari 底部点击「分享」→「添加到主屏幕」，即可像原生 App 一样全屏离线使用。'
                      : '可通过浏览器地址栏右侧安装图标或浏览器菜单将本页安装为独立离线应用。'}
              </p>
            </div>
            {pwa.isStandalone ? (
              <span className="pm-status-chip" data-status="running">
                <span className="pm-status-dot" />
                <span>已安装 · 离线可用</span>
              </span>
            ) : pwa.canInstall ? (
              <button
                type="button"
                className="pm-tonal-pill"
                style={{
                  background: 'var(--m3-primary)',
                  color: 'var(--m3-on-primary)',
                  borderColor: 'var(--m3-primary)',
                }}
                onClick={() => {
                  void pwa.promptInstall().then((outcome) => {
                    if (outcome === 'accepted') {
                      onNotifyToast('已添加到设备', '可从桌面或主屏幕直接离线打开');
                    } else if (outcome === 'dismissed') {
                      onNotifyToast('已取消安装');
                    } else {
                      onNotifyToast('当前浏览器暂不支持一键安装', '请通过浏览器菜单手动添加到主屏幕');
                    }
                  });
                }}
              >
                <IconDownload />
                <span>安装到设备</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* 本地隐私与浏览器限制说明 */}
        <div className="pm-note-card">
          <strong>本地存储与浏览器后台限制说明</strong>
          <br />
          1. 所有计时状态、统计数据与历史记录仅保存在当前浏览器本地（localStorage 与 IndexedDB），不会上传至任何服务器或云端。
          <br />
          2. 切换标签页或最小化浏览器时，计时基于绝对时间戳计算并辅以内联后台心跳，恢复后不会累计计时漂移；刷新页面可自动恢复未完成的计时状态。
          <br />
          3. 受浏览器安全策略限制，<strong>关闭标签页或彻底退出浏览器后无法持续后台计时</strong>。重新打开页面时会保留先前进度，并提示中断时长供您按需补记。
        </div>
      </div>
    </section>
  );
}
