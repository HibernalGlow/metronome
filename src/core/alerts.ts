import {
  type SoundConfigMap,
  type SoundParams,
  type SoundPresetId,
  getEffectiveSoundParams,
  playSoundPreset,
} from './soundSynth';

export type AlertMode = 'silent' | 'notify' | 'sound';

export type NotificationStatus = 'unsupported' | 'granted' | 'denied' | 'default';

export interface RoundAlertPayload {
  mode: AlertMode;
  soundVolume: number;
  notifySilent?: boolean;
  soundPreset?: SoundPresetId;
  soundConfig?: SoundParams;
  roundNumber: number;
  todayCount: number;
  catchUpCount?: number;
}

export interface AlertDispatchOutcome {
  toastTitle: string;
  toastDetail?: string;
  sentSystemNotification: boolean;
  playedSound: boolean;
}

export function getNotificationStatus(): NotificationStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'default';
}

export async function requestNotificationPermission(): Promise<NotificationStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res === 'granted' || res === 'denied' ? res : 'default';
  } catch {
    return getNotificationStatus();
  }
}

export interface NotificationDeliveryResult {
  ok: boolean;
  via?: 'sw' | 'page';
  reason?: string;
}

export function sendSystemNotification(
  title: string,
  body: string,
  silent: boolean = true
): boolean {
  if (getNotificationStatus() !== 'granted') return false;
  const tag = `productivity-metronome-${Date.now()}`;
  const bindAutoClose = (notif: Notification) => {
    window.setTimeout(() => {
      try {
        notif.close();
      } catch {
        // 忽略关闭异常
      }
    }, 4500);
  };
  try {
    const notif = new Notification(title, {
      body,
      silent,
      tag,
    });
    bindAutoClose(notif);
    return true;
  } catch {
    try {
      const notif = new Notification(title, { body });
      bindAutoClose(notif);
      return true;
    } catch {
      return false;
    }
  }
}

async function deliverSystemNotification(
  title: string,
  body: string,
  tagPrefix: string,
  silent: boolean = true
): Promise<NotificationDeliveryResult> {
  const status = getNotificationStatus();
  if (status !== 'granted') {
    return { ok: false, reason: status };
  }

  let swError = '';
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration?.active) {
        await registration.showNotification(title, {
          body,
          silent,
          tag: `${tagPrefix}-${Date.now()}`,
        });
        return { ok: true, via: 'sw' };
      }
    }
  } catch (err) {
    swError = err instanceof Error ? err.message : String(err);
  }

  if (sendSystemNotification(title, body, silent)) {
    return { ok: true, via: 'page' };
  }
  return { ok: false, reason: swError || 'notification_api_failed' };
}

export async function sendRoundSystemNotification(
  title: string,
  body: string,
  silent: boolean = true
): Promise<boolean> {
  const res = await deliverSystemNotification(title, body, 'productivity-metronome', silent);
  return res.ok;
}

/** Test path uses the active service worker API when available, falling back to page Notification. */
export async function sendTestSystemNotification(
  title: string,
  body: string,
  silent: boolean = true
): Promise<NotificationDeliveryResult> {
  return deliverSystemNotification(title, body, 'productivity-metronome-test', silent);
}

/**
 * 仅在声音模式或用户主动试听时惰性创建 AudioContext，
 * 静默模式和通知模式绝不会调用本函数。
 */
export function playSoftChime(volume: number = 0.45): boolean {
  return playSoundPreset('chime', getEffectiveSoundParams('chime'), volume);
}

export function playConfiguredAlertSound(
  presetId: SoundPresetId,
  soundConfigs: SoundConfigMap | undefined,
  volume: number = 0.45
): boolean {
  return playSoundPreset(presetId, getEffectiveSoundParams(presetId, soundConfigs), volume);
}

export async function dispatchRoundAlert(payload: RoundAlertPayload): Promise<AlertDispatchOutcome> {
  const isCatchUp = (payload.catchUpCount ?? 0) > 1;
  const toastTitle = isCatchUp
    ? `已从后台补记 ${payload.catchUpCount} 轮`
    : `已完成第 ${payload.roundNumber} 轮`;
  const toastDetail = isCatchUp
    ? `当前第 ${payload.roundNumber + 1} 轮 · 今日累计 ${payload.todayCount} 份`
    : `今日累计 ${payload.todayCount} 份 · 已自动进入下一轮`;

  let sentSystemNotification = false;
  let playedSound = false;

  if (payload.mode === 'notify') {
    sentSystemNotification = await sendRoundSystemNotification(
      toastTitle,
      toastDetail,
      payload.notifySilent ?? true
    );
  } else if (payload.mode === 'sound') {
    const presetId = payload.soundPreset ?? 'chime';
    const params = payload.soundConfig ?? getEffectiveSoundParams(presetId);
    playedSound = playSoundPreset(presetId, params, payload.soundVolume);
  }
  // silent 模式：既不发系统通知，也不创建或触发任何音频

  return {
    toastTitle,
    toastDetail,
    sentSystemNotification,
    playedSound,
  };
}
