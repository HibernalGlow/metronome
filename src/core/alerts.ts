export type AlertMode = 'silent' | 'notify' | 'sound';

export type NotificationStatus = 'unsupported' | 'granted' | 'denied' | 'default';

export interface RoundAlertPayload {
  mode: AlertMode;
  soundVolume: number;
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

type AudioContextCtor = typeof AudioContext;

let audioCtx: AudioContext | null = null;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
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

export function sendSystemNotification(title: string, body: string): boolean {
  if (getNotificationStatus() !== 'granted') return false;
  try {
    const notif = new Notification(title, {
      body,
      silent: true,
      tag: 'productivity-metronome-round',
      // Chromium 支持 renotify；通过类型安全方式传入
      ...({ renotify: true } as NotificationOptions),
    });
    window.setTimeout(() => {
      try {
        notif.close();
      } catch {
        // 忽略关闭异常
      }
    }, 4500);
    return true;
  } catch {
    return false;
  }
}

/**
 * 仅在声音模式或用户主动试听时惰性创建 AudioContext，
 * 静默模式和通知模式绝不会调用本函数。
 */
export function playSoftChime(volume: number = 0.45): boolean {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return false;
  try {
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => undefined);
    }

    const now = audioCtx.currentTime;
    const clampedVol = Math.max(0.05, Math.min(1, volume)) * 0.18;

    // 柔和短促的木琴/木鱼双音谐振，约 115ms 结束，绝不循环
    const osc1 = audioCtx.createOscillator();
    const osc2 = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(659.25, now); // E5
    osc2.frequency.setValueAtTime(1318.5, now); // E6

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(clampedVol, now + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);

    const harmGain = audioCtx.createGain();
    harmGain.gain.setValueAtTime(0.28, now);

    osc1.connect(gain);
    osc2.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(audioCtx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.14);
    osc2.stop(now + 0.14);
    return true;
  } catch {
    return false;
  }
}

export function dispatchRoundAlert(payload: RoundAlertPayload): AlertDispatchOutcome {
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
    sentSystemNotification = sendSystemNotification(toastTitle, toastDetail);
  } else if (payload.mode === 'sound') {
    playedSound = playSoftChime(payload.soundVolume);
  }
  // silent 模式：既不发系统通知，也不创建或触发任何音频

  return {
    toastTitle,
    toastDetail,
    sentSystemNotification,
    playedSound,
  };
}
